import { MathUtils, Vector3 } from 'three';
import { HATCHBACK, REAR_WINDOW, sliceEdge } from './body.ts';
import { GLASS_HEIGHT, GLASS_OUTLINE, type GlassPoint } from './mirror-shape.ts';
import { clampAim, isInGlass, outlook, placeMirror, reflect, seenAt, type Aim, type Mirror } from './optics.ts';
import { WIGO, allMirrors, sign, type MirrorName } from './wigo.ts';

/** What the driver would report looking at the glass. */
export interface Reading {
  /**
   * How far across the glass its landmark is, as a share of the width at mid-height. On a side mirror this
   * is how far your own car reaches, from the inner edge. On the inside one it is the middle of the rear
   * window, from the left edge.
   */
  landmark: number;
  /** How far down the glass the horizon sits, measured at its middle: 0 is the top edge, 1 the bottom. */
  horizon: number;
}

/**
 * The setting to aim for. A sliver of your own car is the reference for where everything else is. The
 * horizon is as low in the glass as it can be while the road 4 m behind your eyes stays in view from
 * every seat position. The right mirror is further from your eyes and shows less, so it points lower.
 * The inside mirror has the rear window in the middle, with its top edge along the top of the glass.
 */
export const TARGET: Record<MirrorName, Reading> = {
  left: { landmark: 0.15, horizon: 0.3 },
  right: { landmark: 0.15, horizon: 0.15 },
  inside: { landmark: 0.5, horizon: 0.3 },
};

/** How far a reading can be off and still count as set. */
const TOLERANCE = 0.06;

/** Which way the glass still has to go: `pan` 1 is to the driver's right, `tilt` 1 is up, 0 is close enough. */
export interface Correction {
  pan: -1 | 0 | 1;
  tilt: -1 | 0 | 1;
}

export function correction(name: MirrorName, { landmark, horizon }: Reading): Correction {
  const step = (miss: number) => (Math.abs(miss) <= TOLERANCE ? 0 : miss > 0 ? 1 : -1);
  const target = TARGET[name];
  return {
    // Only the left mirror measures from its right edge.
    pan: name === 'left' ? step(target.landmark - landmark) : step(landmark - target.landmark),
    tilt: step(target.horizon - horizon),
  };
}

/** Where the glass begins and ends across its middle, starting at the edge its landmark is measured from. */
export const GLASS_SPAN = allMirrors((name) => {
  const across = GLASS_OUTLINE[name].filter(([, v]) => Math.abs(v) < 0.004).map(([u]) => u);
  const [low, high] = [Math.min(...across), Math.max(...across)];
  return name === 'left' ? { inner: high, outer: low } : { inner: low, outer: high };
});

/** Top and bottom edge of the glass, down its middle. */
export const GLASS_MIDLINE = allMirrors((name) => {
  const down = GLASS_OUTLINE[name].filter(([u]) => Math.abs(u) < 0.004).map(([, v]) => v);
  return { top: Math.max(...down), bottom: Math.min(...down) };
});

/** Your own car's side, one row of points per slice, from beside the mirror back round the rear corner. */
const FLANK = HATCHBACK.slices.filter(({ y }) => y > 0.2 && y < 1.45).map((slice) =>
  Array.from({ length: 61 }, (_, i) => sliceEdge(slice, (i / 60) * 1.45)).filter(({ z }) => z > 0.2),
);

/** How far out across the glass, at mid-height, your own car reaches. */
function ownCarReach(mirror: Mirror, eye: Vector3): number {
  const outward = sign(mirror.name);
  // For each level of the car, the point that shows furthest out. Joined up, these are its outline.
  const outline = FLANK.map((row) => {
    let furthest = [-Infinity * outward, 0] as readonly [number, number];
    for (const { x, y, z } of row) {
      const seen = seenAt(mirror, eye, new Vector3(x * outward, y, z));
      if (seen && seen[0] * outward > furthest[0] * outward) furthest = seen;
    }
    return furthest;
  });
  let next = outline.findIndex(([, v]) => v > 0);
  if (next === -1) next = outline.length - 1;
  const [above, below] = [outline[Math.max(next, 1)]!, outline[Math.max(next, 1) - 1]!];
  return MathUtils.mapLinear(0, below[1], above[1], below[0], above[0]);
}

/** The corners of the rear window as they show in the inside mirror. */
const windowCorners = (mirror: Mirror, eye: Vector3) => REAR_WINDOW.map((corner) => seenAt(mirror, eye, corner)!);

/** How far across the glass the rear window is centred at mid-height, so with the same gap on both sides. */
function windowMiddle(mirror: Mirror, eye: Vector3): number {
  const [bottomLeft, bottomRight, topRight, topLeft] = windowCorners(mirror, eye);
  const side = (low: GlassPoint, high: GlassPoint) => MathUtils.mapLinear(0, low[1], high[1], low[0], high[0]);
  return (side(bottomLeft!, topLeft!) + side(bottomRight!, topRight!)) / 2;
}

/** Height on the glass, `u` across from its middle, where the line of sight is level. */
function horizonHeight(mirror: Mirror, eye: Vector3, u = 0): number {
  let [low, high] = [-GLASS_HEIGHT * 2, GLASS_HEIGHT * 2];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (reflect(mirror, eye, [u, middle]).direction.y < 0) low = middle;
    else high = middle;
  }
  return low;
}

export function read(mirror: Mirror, eye: Vector3): Reading {
  const { inner, outer } = GLASS_SPAN[mirror.name];
  const { top, bottom } = GLASS_MIDLINE[mirror.name];
  return {
    landmark: ((mirror.name === 'inside' ? windowMiddle : ownCarReach)(mirror, eye) - inner) / (outer - inner),
    horizon: (top - horizonHeight(mirror, eye)) / (top - bottom),
  };
}

/** A line on the glass, as the a, b and c for which au + bv + c is how far (u, v) is from it. */
export type GlassLine = Vector3;

function lineThrough([u0, v0]: GlassPoint, [u1, v1]: GlassPoint): GlassLine {
  const length = Math.hypot(u1 - u0, v1 - v0);
  const [a, b] = [(v0 - v1) / length, (u1 - u0) / length];
  return new Vector3(a, b, -a * u0 - b * v0);
}

/**
 * The lines a driver should match up, given a mirror that is set as recommended: the horizon, and your
 * own car's edge or both sides of the rear window.
 */
export function guideFor(mirror: Mirror, eye: Vector3): GlassLine[] {
  const [middle, reach] = [horizonHeight(mirror, eye), 0.05];
  const climb = (horizonHeight(mirror, eye, reach) - horizonHeight(mirror, eye, -reach)) / (reach * 2);
  const horizon = lineThrough([0, middle], [1, middle + climb]);
  if (mirror.name === 'inside') {
    const [bottomLeft, bottomRight, topRight, topLeft] = windowCorners(mirror, eye);
    return [horizon, lineThrough(bottomLeft!, topLeft!), lineThrough(bottomRight!, topRight!)];
  }
  const edge = ownCarReach(mirror, eye);
  return [horizon, lineThrough([edge, 0], [edge, 1])];
}

/** The aim that gives the target reading from this eye position. */
export function recommend(name: MirrorName, eye: Vector3): Aim {
  const target = TARGET[name];
  const miss = (aim: Aim) => {
    const reading = read(placeMirror(name, aim), eye);
    return [target.landmark - reading.landmark, target.horizon - reading.horizon] as const;
  };
  const nudge = 0.1;
  let aim: Aim = { pan: -6, tilt: 0 };
  for (let i = 0; i < 8; i++) {
    const [landmark, horizon] = miss(aim);
    const [landmarkPan, horizonPan] = miss({ ...aim, pan: aim.pan + nudge });
    const [landmarkTilt, horizonTilt] = miss({ ...aim, tilt: aim.tilt + nudge });
    // Newton's method on two unknowns; each slope is how much a one-degree turn changes the miss.
    const [a, b] = [(landmarkPan - landmark) / nudge, (landmarkTilt - landmark) / nudge];
    const [c, d] = [(horizonPan - horizon) / nudge, (horizonTilt - horizon) / nudge];
    const det = a * d - b * c;
    const [pan, tilt] = [(landmark * d - b * horizon) / det, (a * horizon - c * landmark) / det];
    aim = { pan: aim.pan - pan, tilt: aim.tilt - tilt };
    if (Math.abs(pan) + Math.abs(tilt) < 0.001) break;
  }
  return clampAim(aim);
}

/** A point beside the car: `out` metres from its side, `back` metres behind the driver's eyes. */
const beside = ({ name }: Mirror, eye: Vector3, out: number, height: number, back: number) =>
  new Vector3(sign(name) * (WIGO.width / 2 + out), height, eye.z + back);

/**
 * The road that a mirror has to show, measured back from the driver's eyes. UN Regulation 46, 15.2.4.3,
 * for the side mirrors: a strip 1 m wide beside the car from 4 m, and 4 m wide from 20 m to the horizon.
 * 15.2.4.1, for the inside one: a strip 20 m wide, centred on the car, from 60 m to the horizon.
 */
export function meetsRegulation(mirror: Mirror, eye: Vector3): boolean {
  const glass = outlook(mirror, eye);
  const shows = (backs: number[], place: (t: number, back: number) => Vector3) =>
    backs.every((back) => [0, 0.25, 0.5, 0.75, 1].every((t) => isInGlass(glass, eye, place(t, back))));
  if (mirror.name === 'inside') {
    return shows([60, 80, 150, 400], (t, back) => new Vector3((t - 0.5) * 20, 0, eye.z + back));
  }
  return (
    shows([4, 5, 7, 10, 14], (t, back) => beside(mirror, eye, t, 0, back)) &&
    shows([20, 30, 60, 150], (t, back) => beside(mirror, eye, t * 4, 0, back))
  );
}

/**
 * Length of the stretch beside you, in metres back from your eyes, that neither the mirror nor the
 * corner of your eye covers. Measured along the near side of a car in the next lane, at door height.
 */
export function blindStretch(mirror: Mirror, eye: Vector3, out: number): number {
  for (let back = 0; back < 40; back += 0.1) {
    if (isInGlass(mirror, eye, beside(mirror, eye, out, 0.7, back))) return back;
  }
  return Infinity;
}
