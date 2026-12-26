import { CatmullRomCurve3, Vector3 } from 'three';
import { GLASS_WIDTH, INSIDE_GLASS, type MirrorName, type Side } from './wigo.ts';

/** A point on the mirror's face, in metres from the middle of the glass: u to the viewer's right, v up. */
export type GlassPoint = readonly [u: number, v: number];

/**
 * The left mirror seen square-on, clockwise from its outer tip. Measured from the middle of the glass
 * in widths of the glass, so GLASS_WIDTH alone sets the size. Traced from a photo of a real one, which
 * cut off the outer tip of the housing, so that bit is a guess.
 */
const GLASS_EDGE: [number, number][] = [
  [-0.5003, 0.0138], [-0.471, 0.0828], [-0.4033, 0.166], [-0.3022, 0.2531], [-0.1987, 0.3155], [-0.1278, 0.3344],
  [-0.0163, 0.3477], [0.1441, 0.3647], [0.32, 0.3803], [0.4145, 0.3864], [0.4675, 0.3668], [0.4975, 0.3118],
  [0.4907, 0.1862], [0.4678, 0.0172], [0.4324, -0.1759], [0.4001, -0.2948], [0.3403, -0.3475], [0.1627, -0.3702],
  [-0.0187, -0.3804], [-0.1843, -0.3846], [-0.2687, -0.369], [-0.3321, -0.3119], [-0.4265, -0.1683], [-0.4851, -0.0542],
];
const HOUSING_EDGE: [number, number][] = [
  [-0.718, -0.0518], [-0.6963, 0.0556], [-0.6346, 0.1578], [-0.5417, 0.2689], [-0.4563, 0.3382], [-0.3574, 0.3897],
  [-0.2278, 0.436], [-0.0894, 0.4619], [0.1411, 0.4867], [0.4057, 0.5062], [0.5965, 0.504], [0.6738, 0.4515],
  [0.6932, 0.3469], [0.6505, 0.1097], [0.5665, -0.183], [0.4727, -0.4057], [0.3996, -0.4592], [0.1657, -0.4896],
  [-0.0191, -0.502], [-0.1879, -0.508], [-0.3422, -0.5015], [-0.4805, -0.4534], [-0.6102, -0.3868], [-0.6974, -0.2621],
];

/** Where a line from the middle of the glass, at `angle`, crosses a closed curve around it. */
function crossing(curve: Vector3[], angle: number): GlassPoint {
  const [du, dv] = [Math.cos(angle), Math.sin(angle)];
  for (let i = 1; i < curve.length; i++) {
    const [a, b] = [curve[i - 1]!, curve[i]!];
    const [eu, ev] = [b.x - a.x, b.y - a.y];
    const det = du * ev - dv * eu;
    const reach = (a.x * ev - a.y * eu) / det;
    const along = (a.x * dv - a.y * du) / det;
    if (reach > 0 && along >= 0 && along < 1) return [du * reach, dv * reach];
  }
  throw new Error('The outline must surround the middle of the glass');
}

const STEPS = 120;

/**
 * An edge as a smooth curve, given as points at even angles so that glass and housing pair up. The
 * right mirror is the left one flipped.
 */
function outline(edge: [number, number][]): Record<Side, GlassPoint[]> {
  const corners = edge.map(([u, v]) => new Vector3(u, v).multiplyScalar(GLASS_WIDTH));
  const curve = new CatmullRomCurve3(corners, true).getSpacedPoints(200);
  const left = Array.from({ length: STEPS }, (_, i) => crossing(curve, (i / STEPS) * Math.PI * 2));
  return { left, right: left.map(([u, v]) => [-u, v]) };
}

/** The inside mirror: wide and low, with rounded ends. It has as many points, so its parts pair up too. */
const oblong = (width: number, height: number): GlassPoint[] =>
  Array.from({ length: STEPS }, (_, i) => {
    const angle = (i / STEPS) * Math.PI * 2;
    const swell = (value: number) => Math.sign(value) * Math.abs(value) ** 0.4;
    return [(swell(Math.cos(angle)) * width) / 2, (swell(Math.sin(angle)) * height) / 2];
  });

const { width, height } = INSIDE_GLASS;
export const GLASS_OUTLINE: Record<MirrorName, GlassPoint[]> = {
  ...outline(GLASS_EDGE), inside: oblong(width, height),
};
export const HOUSING_OUTLINE: Record<MirrorName, GlassPoint[]> = {
  ...outline(HOUSING_EDGE), inside: oblong(width + 0.012, height + 0.012),
};

const heights = GLASS_OUTLINE.left.map(([, v]) => v);
export const GLASS_HEIGHT = Math.max(...heights) - Math.min(...heights);
