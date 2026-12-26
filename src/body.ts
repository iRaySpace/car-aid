import { Vector3 } from 'three';
import { FRONT_AXLE_Z, REAR_AXLE_Z, WIGO } from './wigo.ts';

/** A level cut through a car body: where it starts and ends, and half its width. Metres. */
export interface Slice {
  y: number;
  front: number;
  rear: number;
  half: number;
}

export interface BodyShape {
  /** From sill to roof. */
  slices: Slice[];
  /** Height of the bottom and top of the side windows. */
  windows: readonly [number, number];
  /** z of the front door's leading edge, the pillar between the doors, and the rear door's trailing edge. */
  doors: readonly [number, number, number];
  axles: readonly [front: number, rear: number];
}

const HALF = WIGO.width / 2;

/** The Wigo. Overall size is the published one; the curves in between are by eye. */
export const HATCHBACK: BodyShape = {
  slices: [
    { y: 0.17, front: -1.74, rear: 1.72, half: 0.74 },
    { y: 0.24, front: -1.84, rear: 1.82, half: 0.79 },
    { y: 0.42, front: -1.88, rear: 1.88, half: 0.822 },
    { y: 0.56, front: -1.875, rear: 1.87, half: HALF },
    { y: 0.68, front: -1.845, rear: 1.85, half: HALF },
    { y: 0.75, front: -1.77, rear: 1.84, half: 0.828 },
    { y: 0.82, front: -1.58, rear: 1.82, half: 0.82 },
    { y: 0.88, front: -1.3, rear: 1.8, half: 0.808 },
    { y: 0.93, front: -1.02, rear: 1.78, half: 0.788 },
    { y: 0.96, front: -0.88, rear: 1.77, half: 0.765 },
    { y: 1.0, front: -0.815, rear: 1.755, half: 0.742 },
    { y: 1.15, front: -0.585, rear: 1.69, half: 0.682 },
    { y: 1.3, front: -0.355, rear: 1.62, half: 0.622 },
    { y: 1.41, front: -0.185, rear: 1.56, half: 0.574 },
    { y: 1.455, front: -0.07, rear: 1.48, half: 0.53 },
    { y: 1.487, front: 0.08, rear: 1.33, half: 0.44 },
    { y: 1.507, front: 0.25, rear: 1.1, half: 0.29 },
    { y: WIGO.height, front: 0.55, rear: 0.8, half: 0.05 },
  ],
  windows: [0.985, 1.395],
  doors: [-0.72, 0.4, 1.2],
  axles: [FRONT_AXLE_Z, REAR_AXLE_Z],
};

/**
 * The rear window from inside, between its trim: estimated from the outside of the glass. The corners go
 * round the way a mirror shows them: bottom left, bottom right, top right, top left.
 */
export const REAR_WINDOW = ([[-0.5, 1.02, 1.73], [0.5, 1.02, 1.73], [0.41, 1.37, 1.57], [-0.41, 1.37, 1.57]] as const)
  .map((corner) => new Vector3(...corner));

/** The other cars: a typical small sedan, 4.40 x 1.74 x 1.48 m. */
export const SEDAN: BodyShape = {
  slices: [
    { y: 0.16, front: -2.06, rear: 2.04, half: 0.78 },
    { y: 0.24, front: -2.16, rear: 2.15, half: 0.83 },
    { y: 0.42, front: -2.2, rear: 2.2, half: 0.86 },
    { y: 0.56, front: -2.195, rear: 2.19, half: 0.87 },
    { y: 0.68, front: -2.165, rear: 2.17, half: 0.87 },
    { y: 0.76, front: -2.08, rear: 2.16, half: 0.865 },
    { y: 0.83, front: -1.88, rear: 2.15, half: 0.855 },
    { y: 0.89, front: -1.56, rear: 2.13, half: 0.84 },
    { y: 0.935, front: -1.22, rear: 2.1, half: 0.82 },
    { y: 0.965, front: -1.04, rear: 2.04, half: 0.8 },
    { y: 0.99, front: -0.99, rear: 1.9, half: 0.785 },
    { y: 1.005, front: -0.965, rear: 1.5, half: 0.772 },
    { y: 1.15, front: -0.72, rear: 1.25, half: 0.71 },
    { y: 1.3, front: -0.46, rear: 0.99, half: 0.645 },
    { y: 1.385, front: -0.29, rear: 0.83, half: 0.6 },
    { y: 1.43, front: -0.16, rear: 0.71, half: 0.55 },
    { y: 1.457, front: 0, rear: 0.58, half: 0.46 },
    { y: 1.473, front: 0.12, rear: 0.45, half: 0.31 },
    { y: 1.48, front: 0.24, rear: 0.34, half: 0.06 },
  ],
  windows: [1.015, 1.375],
  doors: [-0.82, 0.24, 1.02],
  axles: [-1.4, 1.15],
};

/** Higher is boxier. */
const SQUARENESS = 5.5;

/** A point on the edge of a slice; 0 is the car's right, a quarter turn is the rear. */
export function sliceEdge({ y, front, rear, half }: Slice, turn: number): Vector3 {
  const bend = (value: number) => Math.sign(value) * Math.abs(value) ** (2 / SQUARENESS);
  return new Vector3(
    half * bend(Math.cos(turn)),
    y,
    (front + rear) / 2 + ((rear - front) / 2) * bend(Math.sin(turn)),
  );
}

/** How far the body reaches sideways at a height and a distance along the car. */
export function sideAt({ slices }: BodyShape, y: number, z: number): number {
  const next = Math.max(1, slices.findIndex((slice) => slice.y >= y));
  const [below, above] = [slices[next - 1]!, slices[next]!];
  const t = (y - below.y) / (above.y - below.y);
  const at = (key: 'front' | 'rear' | 'half') => below[key] + (above[key] - below[key]) * t;
  const along = Math.abs((z - (at('front') + at('rear')) / 2) / ((at('rear') - at('front')) / 2));
  return at('half') * (1 - Math.min(along, 1) ** SQUARENESS) ** (1 / SQUARENESS);
}
