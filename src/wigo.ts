import { Vector3 } from 'three';

/**
 * The car, in metres. Origin on the road under the middle of the car:
 * +x is the car's right, +y is up, -z is forward (so behind you is +z).
 */
export const WIGO = {
  length: 3.76,
  width: 1.665,
  height: 1.515,
  wheelbase: 2.525,
  /** Estimated: front bumper to front axle. */
  frontOverhang: 0.735,
} as const;

export const FRONT_AXLE_Z = -WIGO.length / 2 + WIGO.frontOverhang;
export const REAR_AXLE_Z = FRONT_AXLE_Z + WIGO.wheelbase;

export const SIDES = ['left', 'right'] as const;
export type Side = (typeof SIDES)[number];

export const bothSides = <T>(make: (side: Side) => T): Record<Side, T> => ({ left: make('left'), right: make('right') });

/** One mirror on each side of the car, and one inside, over the dashboard. */
export const MIRRORS = [...SIDES, 'inside'] as const;
export type MirrorName = (typeof MIRRORS)[number];

export const allMirrors = <T>(make: (name: MirrorName) => T): Record<MirrorName, T> => ({
  left: make('left'), right: make('right'), inside: make('inside'),
});

/** -1 on the left of the car, +1 on the right, 0 in the middle. */
export const sign = (place: MirrorName): -1 | 0 | 1 => (place === 'left' ? -1 : place === 'right' ? 1 : 0);

/** How far the driver has moved from the standard seat position, in metres. */
export interface Seat {
  /** Positive is further back. */
  back: number;
  /** Positive is higher. */
  up: number;
}

export const SEAT_RANGE = { back: 0.12, up: 0.07 } as const;

/** Estimated for an average adult: 1.19 m above the road, 0.35 m left of centre. */
export const eyeAt = (seat: Seat): Vector3 => new Vector3(-0.345, 1.19 + seat.up, 0.17 + seat.back);

/**
 * Estimated: centre of each glass. It is about 2 m from the tip of one side mirror to the tip of the
 * other. The inside one hangs from the windscreen, 10 cm above the driver's eyes.
 */
export const mirrorCentre = (name: MirrorName): Vector3 =>
  name === 'inside' ? new Vector3(0, 1.29, -0.24) : new Vector3(sign(name) * 0.87, 0.98, -0.45);

/** Estimated from similar small cars: the glass of a side mirror. */
export const GLASS_WIDTH = 0.165;

/** Estimated: glass for inside mirrors is sold from 22 to 25 cm wide and 5 to 6 cm high. */
export const INSIDE_GLASS = { width: 0.245, height: 0.06 } as const;

/**
 * How strongly the side mirrors bulge (radius of the sphere they are cut from). UN Regulation 46 allows
 * 1.2 m at the least, and with this eye and mirror position only that value lets both mirrors show the
 * road the regulation asks for, so 1.2 m it is. The inside mirror is a manual day/night one, whose glass
 * is flat.
 */
export const GLASS_RADIUS = 1.2;
