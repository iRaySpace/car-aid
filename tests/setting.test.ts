import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { REAR_WINDOW } from '../src/body.ts';
import type { GlassPoint } from '../src/mirror-shape.ts';
import { AIM_LIMIT, clampAim, placeMirror, seenAt } from '../src/optics.ts';
import {
  GLASS_MIDLINE, GLASS_SPAN, TARGET, blindStretch, correction, guideFor, meetsRegulation, read, recommend,
  type GlassLine,
} from '../src/setting.ts';
import { NEXT_CAR_OUT } from '../src/traffic.ts';
import { MIRRORS, SEAT_RANGE, SIDES, eyeAt, sign } from '../src/wigo.ts';

const seats = [-1, 0, 1].flatMap((back) =>
  [-1, 0, 1].map((up) => ({ back: back * SEAT_RANGE.back, up: up * SEAT_RANGE.up })),
);

describe.each(MIRRORS)('the recommended %s setting', (name) => {
  it.each(seats)('is right with the seat at $back back, $up up', (seat) => {
    const eye = eyeAt(seat);
    const aim = recommend(name, eye);
    const mirror = placeMirror(name, aim);
    const reading = read(mirror, eye);
    expect(reading.landmark).toBeCloseTo(TARGET[name].landmark, 3);
    expect(reading.horizon).toBeCloseTo(TARGET[name].horizon, 3);
    expect(meetsRegulation(mirror, eye)).toBe(true);
    // Within what the glass can physically do, with a little to spare.
    expect(Math.max(Math.abs(aim.pan), Math.abs(aim.tilt))).toBeLessThan(AIM_LIMIT - 0.5);
  });
});

describe.each(MIRRORS)('the advice for the %s mirror', (name) => {
  const eye = eyeAt({ back: 0, up: 0 });
  const best = recommend(name, eye);

  it('gets it right, wherever it starts', () => {
    const ends = [-AIM_LIMIT, 0, AIM_LIMIT];
    for (const start of ends.flatMap((pan) => ends.map((tilt) => ({ pan, tilt })))) {
      let aim = start;
      let presses = 0;
      for (; presses < 100; presses++) {
        const { pan, tilt } = correction(name, read(placeMirror(name, aim), eye));
        if (!pan && !tilt) break;
        aim = clampAim({ pan: aim.pan + pan * 0.4, tilt: aim.tilt + tilt * 0.4 });
      }
      expect(presses, `from pan ${start.pan}, tilt ${start.tilt}`).toBeLessThan(100);
      expect(Math.hypot(aim.pan - best.pan, aim.tilt - best.tilt)).toBeLessThan(1.5);
    }
  });

  it('draws lines through what they mark', () => {
    const mirror = placeMirror(name, best);
    const off = (line: GlassLine, [u, v]: GlassPoint) => Math.abs(line.x * u + line.y * v + line.z);
    const [horizon, ...uprights] = guideFor(mirror, eye);
    const far = new Vector3(sign(name) * 200, eye.y, 5000);
    expect(off(horizon!, seenAt(mirror, eye, far)!)).toBeLessThan(0.001);
    if (name === 'inside') {
      const [bottomLeft, bottomRight, topRight, topLeft] = REAR_WINDOW.map((corner) => seenAt(mirror, eye, corner)!);
      for (const corner of [bottomLeft!, topLeft!]) expect(off(uprights[0]!, corner)).toBeCloseTo(0, 9);
      for (const corner of [bottomRight!, topRight!]) expect(off(uprights[1]!, corner)).toBeCloseTo(0, 9);
    } else {
      const { inner, outer } = GLASS_SPAN[name];
      expect(uprights.length).toBe(1);
      expect(off(uprights[0]!, [inner + (outer - inner) * TARGET[name].landmark, 0.02])).toBeLessThan(0.0001);
    }
  });
});

it('shows the rear window with the same gap on both sides, and its top edge along the top of the glass', () => {
  for (const seat of seats) {
    const eye = eyeAt(seat);
    const mirror = placeMirror('inside', recommend('inside', eye));
    const [bottomLeft, bottomRight, topRight, topLeft] = REAR_WINDOW.map((corner) => seenAt(mirror, eye, corner)!);
    const halfway = ([u0, v0]: GlassPoint, [u1, v1]: GlassPoint) => u0 + ((u1 - u0) * -v0) / (v1 - v0);
    const [left, right] = [halfway(bottomLeft!, topLeft!), halfway(bottomRight!, topRight!)];
    expect(left).toBeCloseTo(-right, 6);
    expect(right).toBeLessThan(GLASS_SPAN.inside.outer);
    for (const [, v] of [topLeft!, topRight!]) expect(Math.abs(v - GLASS_MIDLINE.inside.top)).toBeLessThan(0.006);
  }
});

describe.each(SIDES)('turning the %s mirror', (side) => {
  const eye = eyeAt({ back: 0, up: 0 });
  const right = recommend(side, eye);
  const turned = (outward: number, up: number) =>
    placeMirror(side, { pan: right.pan + sign(side) * outward, tilt: right.tilt + up });
  const stretch = (outward: number) => blindStretch(turned(outward, 0), eye, NEXT_CAR_OUT);

  it('in towards the car shows more of it and hides more of the next lane', () => {
    expect(read(turned(-3, 0), eye).landmark).toBeGreaterThan(TARGET[side].landmark + 0.1);
    expect(stretch(-3)).toBeGreaterThan(stretch(0) + 1);
  });

  it('out until your own car is gone hides less of the next lane', () => {
    expect(read(turned(3, 0), eye).landmark).toBeLessThan(0);
    expect(stretch(3)).toBeLessThan(stretch(0));
  });

  it('up moves the horizon down the glass and loses the road beside you', () => {
    expect(read(turned(0, 4), eye).horizon).toBeGreaterThan(TARGET[side].horizon + 0.2);
    expect(meetsRegulation(turned(0, 4), eye)).toBe(false);
  });
});
