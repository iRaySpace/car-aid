import { describe, expect, it } from 'vitest';
import { placeMirror } from '../src/optics.ts';
import { blindStretch, recommend } from '../src/setting.ts';
import {
  LANE_WIDTH, NEXT_CAR_OUT, OTHER_SIZE, canTurn, drivePath, fits, gapTo, sightsOf, type OtherCar,
} from '../src/traffic.ts';
import { MIRRORS, REAR_AXLE_Z, WIGO, eyeAt, sign } from '../src/wigo.ts';

let id = 0;
const car = (place: Partial<OtherCar>): OtherCar => ({
  id: id++, name: 'Red car', colour: '#c00', x: 0, z: 0, heading: 0, speed: 30, ...place,
});

describe('placing a car', () => {
  it('works anywhere that is not taken', () => {
    const parked = car({ x: LANE_WIDTH, z: 8 });
    const behind = (gap: number) => car({ x: LANE_WIDTH, z: 8 + OTHER_SIZE.length + gap });
    expect(fits(behind(0.1), [parked])).toBe(true);
    expect(fits(behind(-0.1), [parked])).toBe(false);
    expect(fits(parked, [parked])).toBe(true); // It is not in its own way.
    expect(fits(car({ x: 1.5 }), [])).toBe(false); // On top of you.
  });

  it('works right up to your car on every side, even at an angle', () => {
    // How far a car turned by 45 degrees reaches from its middle. In front and behind it stands a little
    // to one side, so that its corner points at the middle of your bumper.
    const reach = ((OTHER_SIZE.length + OTHER_SIZE.width) * Math.SQRT1_2) / 2;
    for (const [x, z, aside] of [[1, 0, 0], [-1, 0, 0], [0, 1, -0.94], [0, -1, 0.94]] as const) {
      const at = (gap: number) =>
        car({ x: x * (WIGO.width / 2 + reach + gap) + aside, z: z * (WIGO.length / 2 + reach + gap), heading: 45 });
      expect(fits(at(0.05), [])).toBe(true);
      expect(fits(at(-0.05), [])).toBe(false);
    }
  });

  it('takes the way it faces into account', () => {
    const across = car({ x: 2.8, heading: 90 });
    expect(fits(across, [])).toBe(false);
    expect(fits({ ...across, heading: 180 }, [])).toBe(true);
    expect(gapTo(across, { x: 2.8 + 2, z: 0 })).toBe(0);
    expect(gapTo(across, { x: 2.8, z: OTHER_SIZE.width / 2 + 2 })).toBeCloseTo(2, 9);
    expect(gapTo(across, { x: 2.8 + OTHER_SIZE.length / 2 + 3, z: OTHER_SIZE.width / 2 + 4 })).toBeCloseTo(5, 9);
  });
});

describe.each(['left', 'right'] as const)('moving %s', (side) => {
  const lane = sign(side) * LANE_WIDTH;

  it('is clear on an empty road', () => {
    expect(canTurn(side, 'corner', []).answer).toBe('yes');
    expect(canTurn(side, 'lane', []).answer).toBe('yes');
  });

  it('is not clear with a car beside you', () => {
    const beside = car({ x: lane, z: 0.5 });
    expect(canTurn(side, 'lane', [beside])).toMatchObject({ answer: 'no', car: beside });
    expect(canTurn(side, 'corner', [{ ...beside, speed: 12 }]).answer).toBe('no');
  });

  it('ignores a car on the other side', () => {
    expect(canTurn(side, 'lane', [car({ x: -lane, z: 0.5 })]).answer).toBe('yes');
    expect(canTurn(side, 'corner', [car({ x: -lane, z: 0.5, speed: 0 })]).answer).toBe('yes');
  });

  it('ignores a car following in your own lane', () => {
    expect(canTurn(side, 'corner', [car({ z: 7 })]).answer).toBe('yes');
    expect(canTurn(side, 'lane', [car({ z: 7 })]).answer).toBe('yes');
  });

  it('depends on how fast a car behind is coming', () => {
    const behind = (z: number, speed: number) => canTurn(side, 'lane', [car({ x: lane, z, speed })]).answer;
    expect(behind(18, 30)).toBe('yes');
    expect(behind(9, 30)).toBe('wait');
    expect(behind(18, 60)).toBe('no');
    expect(behind(60, 60)).toBe('yes');
  });

  it('is not clear when a parked car stands where the turn goes', () => {
    const parked = car({ x: lane, z: -4, speed: 0 });
    expect(canTurn(side, 'corner', [parked])).toMatchObject({ answer: 'no', car: parked });
  });
});

describe('the path of the car', () => {
  it('covers less road when you change lane more slowly', () => {
    expect(drivePath('left', 'lane').at(-1)!.z).toBeCloseTo(-25, 6);
    expect(drivePath('left', 'lane', 15).at(-1)!.z).toBeCloseTo(-12.5, 6);
  });

  it('ends a lane over after a lane change, pointing straight ahead', () => {
    const end = drivePath('left', 'lane').at(-1)!;
    expect(end.x).toBeCloseTo(-LANE_WIDTH, 2);
    expect(end.heading).toBeCloseTo(0, 1);
  });

  it('pivots a corner about the rear axle', () => {
    const [start, ...rest] = drivePath('right', 'corner');
    expect(start).toMatchObject({ x: 0, z: 0, heading: 0 });
    for (const { x, z, heading } of rest) {
      const angle = (heading * Math.PI) / 180;
      const axle = { x: x - Math.sin(angle) * REAR_AXLE_Z, z: z + Math.cos(angle) * REAR_AXLE_Z };
      expect(Math.hypot(axle.x - 6, axle.z - REAR_AXLE_Z)).toBeCloseTo(6, 6);
    }
  });
});

describe.each(['left', 'right'] as const)('seeing a car on the %s', (side) => {
  const eye = eyeAt({ back: 0, up: 0 });
  const right = recommend(side, eye);
  const good = placeMirror(side, right);
  const turnedIn = placeMirror(side, { ...right, pan: right.pan - sign(side) * 5 });
  const x = sign(side) * LANE_WIDTH;

  /** A car in the next lane whose tail is this far behind your eyes. */
  const withTailAt = (back: number) => car({ x, z: eye.z + back - OTHER_SIZE.length / 2 });

  it('works through the window when it is ahead of your shoulder', () => {
    expect(sightsOf(car({ x, z: -3 }), [], [turnedIn], eye)).toEqual(['window']);
  });

  it('works in the mirror when it is well behind', () => {
    expect(sightsOf(car({ x, z: 14 }), [], [good], eye)).toEqual([side]);
  });

  it('depends on the setting when only its tail is clear of the blind spot', () => {
    const lurking = withTailAt(blindStretch(good, eye, NEXT_CAR_OUT) + 1.3);
    expect(sightsOf(lurking, [], [good], eye)).toEqual([side]);
    expect(sightsOf(lurking, [], [turnedIn], eye)).toEqual([]);
  });

  it('fails when a closer car stands in the way', () => {
    const behind = car({ x, z: 16 });
    const closer = car({ x: x * 0.85, z: 10 });
    expect(sightsOf(behind, [behind], [good], eye)).toEqual([side]);
    expect(sightsOf(behind, [behind, closer], [good], eye)).toEqual([]);
  });

  it('never works in the mirror on the far side', () => {
    expect(sightsOf(car({ x: -x, z: 8 }), [], [good], eye)).toEqual([]);
  });
});

it('can miss a whole car on the right even when the mirror is set right', () => {
  const eye = eyeAt({ back: 0, up: 0 });
  const mirror = placeMirror('right', recommend('right', eye));
  expect(blindStretch(mirror, eye, NEXT_CAR_OUT)).toBeGreaterThan(OTHER_SIZE.length);
  const beside = car({ x: LANE_WIDTH, z: eye.z + 0.1 + OTHER_SIZE.length / 2 });
  expect(sightsOf(beside, [], [mirror], eye)).toEqual([]);
});

describe('seeing a car behind you', () => {
  const eye = eyeAt({ back: 0, up: 0 });
  const inside = placeMirror('inside', recommend('inside', eye));
  const all = MIRRORS.map((name) => placeMirror(name, recommend(name, eye)));

  it('works in the inside mirror, close by or far away', () => {
    for (const z of [5, 10, 40, 90]) expect(sightsOf(car({ z }), [], [inside], eye)).toEqual(['inside']);
  });

  it('fails when the inside mirror shows the roof', () => {
    const up = placeMirror('inside', { ...recommend('inside', eye), tilt: 12 });
    expect(sightsOf(car({ z: 10 }), [], [up], eye)).toEqual([]);
  });

  it('fails when another car fills the rear window', () => {
    const [close, far] = [car({ z: 5 }), car({ z: 30 })];
    expect(sightsOf(far, [far], [inside], eye)).toEqual(['inside']);
    expect(sightsOf(far, [far, close], [inside], eye)).toEqual([]);
  });

  it('hands a car that passes you on from mirror to mirror', () => {
    for (const x of [-LANE_WIDTH, LANE_WIDTH]) {
      const steps = Array.from({ length: 110 }, (_, i) => sightsOf(car({ x, z: 40 - i * 0.4 }), [], all, eye).join('+') || 'hidden');
      const story = steps.filter((step, i) => step !== steps[i - 1]);
      const side = x < 0 ? 'left' : 'right';
      expect(story).toEqual([`${side}+inside`, side, 'hidden', 'window']);
    }
  });
});
