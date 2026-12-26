import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { REAR_WINDOW } from './body.ts';
import { GLASS_OUTLINE, type GlassPoint } from './mirror-shape.ts';
import { GLASS_RADIUS, mirrorCentre, type MirrorName } from './wigo.ts';

/** How far the glass is turned inside its housing, in degrees. */
export interface Aim {
  /** Positive moves the view to the driver's right. */
  pan: number;
  /** Positive moves the view up. */
  tilt: number;
}

/** How far the glass can pivot either way, in degrees. */
export const AIM_LIMIT = 12;

export const clampAim = ({ pan, tilt }: Aim): Aim => ({
  pan: MathUtils.clamp(pan, -AIM_LIMIT, AIM_LIMIT),
  tilt: MathUtils.clamp(tilt, -AIM_LIMIT, AIM_LIMIT),
});

/** Which way each mirror faces when its aim is zero: turned in towards the driver. */
const FACING: Record<MirrorName, Aim> = {
  left: { pan: 22.5, tilt: 5 },
  right: { pan: -22.5, tilt: 5 },
  inside: { pan: -20, tilt: -7 },
};

export interface Mirror {
  name: MirrorName;
  /** Middle of the glass. */
  centre: Vector3;
  /** The glass's own axes: the viewer's right, up, and out of the glass. */
  right: Vector3;
  up: Vector3;
  normal: Vector3;
  /** How strongly the glass bulges: 1 over the radius of the sphere it is cut from, so 0 is flat. */
  bulge: number;
  outline: GlassPoint[];
}

export function mirrorRotation(name: MirrorName, aim: Aim): Quaternion {
  const { pan, tilt } = FACING[name];
  return new Quaternion().setFromEuler(
    new Euler(-MathUtils.degToRad(tilt + aim.tilt), MathUtils.degToRad(pan + aim.pan), 0, 'YXZ'),
  );
}

export function placeMirror(name: MirrorName, aim: Aim): Mirror {
  const rotation = mirrorRotation(name, aim);
  return {
    name,
    centre: mirrorCentre(name),
    right: new Vector3(1, 0, 0).applyQuaternion(rotation),
    up: new Vector3(0, 1, 0).applyQuaternion(rotation),
    normal: new Vector3(0, 0, 1).applyQuaternion(rotation),
    bulge: name === 'inside' ? 0 : 1 / GLASS_RADIUS,
    outline: GLASS_OUTLINE[name],
  };
}

/** The line of sight after it bounces off the glass at (u, v). */
export function reflect(mirror: Mirror, eye: Vector3, [u, v]: GlassPoint): { origin: Vector3; direction: Vector3 } {
  const { centre, right, up, normal, bulge } = mirror;
  const out = Math.sqrt(1 - bulge ** 2 * (u * u + v * v));
  const outward = right.clone().multiplyScalar(u * bulge).addScaledVector(up, v * bulge).addScaledVector(normal, out);
  // Away from its middle, a bulging glass falls back a little.
  const origin = centre
    .clone()
    .addScaledVector(right, u)
    .addScaledVector(up, v)
    .addScaledVector(normal, (-bulge * (u * u + v * v)) / (1 + out));
  const direction = origin.clone().sub(eye).normalize().reflect(outward);
  return { origin, direction };
}

/** Where the eye would see `target` if the glass went on for ever, or null if it is round the back. */
export const seenAt = (mirror: Mirror, eye: Vector3, target: Vector3): GlassPoint | null =>
  mirror.bulge ? seenOnSphere(mirror, eye, target) : seenOnPlane(mirror, eye, target);

/** On flat glass the spot divides the way across from eye to target in the ratio of their distances. */
function seenOnPlane({ centre, right, up, normal }: Mirror, eye: Vector3, target: Vector3): GlassPoint | null {
  const [a, b] = [eye.clone().sub(centre), target.clone().sub(centre)];
  const [eyeRange, targetRange] = [a.dot(normal), b.dot(normal)];
  if (targetRange <= 0) return null;
  const spot = a.lerp(b, eyeRange / (eyeRange + targetRange));
  return [spot.dot(right), spot.dot(up)];
}

/** On a sphere: halves the arc between eye and target until the angle in equals the angle out. */
function seenOnSphere(mirror: Mirror, eye: Vector3, target: Vector3): GlassPoint | null {
  const middle = mirror.centre.clone().addScaledVector(mirror.normal, -GLASS_RADIUS);
  const toEye = eye.clone().sub(middle);
  const toTarget = target.clone().sub(middle);
  const [eyeRange, targetRange] = [toEye.length(), toTarget.length()];
  const arc = toEye.angleTo(toTarget);
  const a = toEye.divideScalar(eyeRange);
  const b = toTarget.divideScalar(targetRange).addScaledVector(a, -Math.cos(arc)).normalize();

  const incidence = (range: number, angle: number) =>
    Math.atan2(range * Math.sin(angle), range * Math.cos(angle) - GLASS_RADIUS);
  let [low, high] = [0, arc];
  // 30 halvings leave a few nanometres.
  for (let i = 0; i < 30; i++) {
    const guess = (low + high) / 2;
    if (incidence(eyeRange, guess) < incidence(targetRange, arc - guess)) low = guess;
    else high = guess;
  }
  if (incidence(targetRange, arc - low) >= Math.PI / 2) return null;

  const point = a.multiplyScalar(Math.cos(low)).addScaledVector(b, Math.sin(low)).multiplyScalar(GLASS_RADIUS);
  point.add(middle).sub(mirror.centre);
  return [point.dot(mirror.right), point.dot(mirror.up)];
}

export function onGlass({ outline }: Mirror, [u, v]: GlassPoint): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ui, vi] = outline[i]!;
    const [uj, vj] = outline[j]!;
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) inside = !inside;
  }
  return inside;
}

/** Whether the driver can see `target` in the glass, if nothing stands in the way. */
export function isInGlass(mirror: Mirror, eye: Vector3, target: Vector3): boolean {
  const seen = seenAt(mirror, eye, target);
  return seen !== null && onGlass(mirror, seen);
}

/**
 * The part of the glass that shows the road. For the side mirrors that is all of it. The inside mirror
 * also shows the inside of the car, and only sees out through the rear window.
 */
export function outlook(mirror: Mirror, eye: Vector3): Mirror {
  if (mirror.name !== 'inside') return mirror;
  const corners = REAR_WINDOW.map((corner) => seenAt(mirror, eye, corner)!);
  const outline = corners.reduce(
    (rest, corner, i) => cut(rest, corner, corners[(i + 1) % corners.length]!),
    mirror.outline,
  );
  return { ...mirror, outline };
}

/** The part of a shape on the left of the line from `a` to `b`. */
function cut(shape: GlassPoint[], a: GlassPoint, b: GlassPoint): GlassPoint[] {
  const left = ([u, v]: GlassPoint) => (b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]);
  return shape.flatMap((from, i) => {
    const to = shape[(i + 1) % shape.length]!;
    const [start, end] = [left(from), left(to)];
    const kept = start >= 0 ? [from] : [];
    if (start >= 0 === end >= 0) return kept;
    const t = start / (start - end);
    return [...kept, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as const];
  });
}

/** Plan-view outline (x, z) of what the mirror shows at `height` above the road, out to `reach` metres. */
export function footprint(mirror: Mirror, eye: Vector3, height: number, reach: number): [x: number, z: number][] {
  const hit = (point: GlassPoint) => {
    const { origin, direction } = reflect(mirror, eye, point);
    const distance = (height - origin.y) / direction.y;
    const inReach = distance > 0 && distance <= reach;
    const end = origin.addScaledVector(direction, inReach ? distance : reach);
    return { inReach, at: [end.x, end.z] as [number, number] };
  };
  const { outline } = mirror;
  const points: [number, number][] = [];
  outline.forEach((from, i) => {
    const to = outline[(i + 1) % outline.length]!;
    const start = hit(from);
    if (start.inReach) points.push(start.at);
    if (start.inReach === hit(to).inReach) return;
    // The edge of the glass crosses the horizon between these two points: find where.
    let [low, high] = [0, 1];
    const between = (t: number): GlassPoint => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    for (let step = 0; step < 24; step++) {
      const middle = (low + high) / 2;
      if (hit(between(middle)).inReach === start.inReach) low = middle;
      else high = middle;
    }
    points.push(hit(between(start.inReach ? low : high)).at);
  });
  return points;
}
