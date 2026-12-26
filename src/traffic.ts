import { MathUtils, Vector3 } from 'three';
import { HATCHBACK } from './body.ts';
import { isInGlass, outlook, type Mirror } from './optics.ts';
import { REAR_AXLE_Z, WIGO, sign, type MirrorName, type Side } from './wigo.ts';

/** You are in the middle of three one-way lanes. */
export const LANE_WIDTH = 3.3;
/** Where the side street crosses, from `near` to `far`, while you wait at its stop line. */
export const CROSSING = { near: -2.6, far: -10.6 } as const;

export interface OtherCar {
  /** Stands for its colour, so a car that comes back looks the same. */
  id: number;
  name: string;
  colour: string;
  /** Middle of the car. */
  x: number;
  z: number;
  /** Degrees clockwise from your own direction. */
  heading: number;
  /** km/h */
  speed: number;
}

/** A typical small sedan. */
export const OTHER_SIZE = { length: 4.4, width: 1.74, height: 1.48 } as const;

/** Gap between your side and a car in the middle of the next lane. */
export const NEXT_CAR_OUT = LANE_WIDTH - OTHER_SIZE.width / 2 - WIGO.width / 2;

/** A rectangle on the road. */
export interface Footprint {
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
}

export const forward = (heading: number) => {
  const angle = MathUtils.degToRad(heading);
  return { x: Math.sin(angle), z: -Math.cos(angle) };
};

/** Position relative to a footprint: how far ahead of its middle, and how far to its right. */
export function relative({ x, z, heading }: Footprint, point: { x: number; z: number }) {
  const ahead = forward(heading);
  const [dx, dz] = [point.x - x, point.z - z];
  return { ahead: dx * ahead.x + dz * ahead.z, right: -dx * ahead.z + dz * ahead.x };
}

function corners({ x, z, heading, length, width }: Footprint) {
  const { x: fx, z: fz } = forward(heading);
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => ({
    x: x + (fx * length * a!) / 2 - (fz * width * b!) / 2,
    z: z + (fz * length * a!) / 2 + (fx * width * b!) / 2,
  }));
}

/** Two rectangles overlap unless one lies wholly past a side of the other. */
function overlap(a: Footprint, b: Footprint): boolean {
  return [[a, b], [b, a]].every(([box, other]) => {
    const placed = corners(other!).map((corner) => relative(box!, corner));
    return (
      Math.min(...placed.map((p) => p.ahead)) < box!.length / 2 &&
      Math.max(...placed.map((p) => p.ahead)) > -box!.length / 2 &&
      Math.min(...placed.map((p) => p.right)) < box!.width / 2 &&
      Math.max(...placed.map((p) => p.right)) > -box!.width / 2
    );
  });
}

export const asFootprint = ({ x, z, heading }: OtherCar): Footprint => ({
  x, z, heading, length: OTHER_SIZE.length, width: OTHER_SIZE.width,
});
export const YOU: Footprint = { x: 0, z: 0, heading: 0, length: WIGO.length, width: WIGO.width };

/** Whether a car can stand where it is without touching you or another car. */
export function fits(car: OtherCar, others: OtherCar[]): boolean {
  const taken = others.filter(({ id }) => id !== car.id).map(asFootprint);
  return [YOU, ...taken].every((spot) => !overlap(spot, asFootprint(car)));
}

/** Metres from a point on the road to the nearest edge of a car; 0 is on it. */
export function gapTo(car: OtherCar, point: { x: number; z: number }): number {
  const { ahead, right } = relative(asFootprint(car), point);
  return Math.hypot(
    Math.max(0, Math.abs(ahead) - OTHER_SIZE.length / 2),
    Math.max(0, Math.abs(right) - OTHER_SIZE.width / 2),
  );
}

/* What the driver can see */

/** Something that hides what is behind it. */
interface Block extends Footprint {
  top: number;
}

/** Your own car, narrower towards the roof. A little smaller than it is, because its corners are round. */
const OWN_BLOCKS: Block[] = HATCHBACK.slices
  .filter(({ y }) => y > 0.6 && y < 1.45)
  .map(({ y, front, rear, half }) => ({
    x: 0, z: (front + rear) / 2, heading: 0, length: (rear - front) * 0.97, width: half * 2 * 0.97, top: y,
  }));

/** Whether a block stands in the straight line between two points. */
function blocks(block: Block, from: Vector3, to: Vector3): boolean {
  const [a, b] = [relative(block, from), relative(block, to)];
  let [enter, leave] = [0, 1];
  for (const [start, end, half] of [
    [a.ahead, b.ahead, block.length / 2],
    [a.right, b.right, block.width / 2],
  ] as const) {
    const [t1, t2] = [(-half - start) / (end - start), (half - start) / (end - start)];
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
  }
  if (enter >= leave) return false;
  return Math.min(MathUtils.lerp(from.y, to.y, enter), MathUtils.lerp(from.y, to.y, leave)) < block.top;
}

const asBlock = (car: OtherCar): Block => ({ ...asFootprint(car), top: OTHER_SIZE.height });

/** Points all round a car's bodywork, each with the direction it faces. */
function bodywork(car: OtherCar) {
  const ahead = forward(car.heading);
  const right = { x: -ahead.z, z: ahead.x };
  const { length, width } = OTHER_SIZE;
  const steps = Array.from({ length: 11 }, (_, i) => (i - 5) * 0.19);
  const ring = steps.flatMap((t) => [
    { a: (t * length) / 2, r: width / 2, facing: right },
    { a: (t * length) / 2, r: -width / 2, facing: { x: -right.x, z: -right.z } },
    { a: length / 2, r: (t * width) / 2, facing: ahead },
    { a: -length / 2, r: (t * width) / 2, facing: { x: -ahead.x, z: -ahead.z } },
  ]);
  return [0.4, 0.75, 1.1].flatMap((y) =>
    ring.map(({ a, r, facing }) => ({
      facing,
      at: new Vector3(car.x + ahead.x * a + right.x * r, y, car.z + ahead.z * a + right.z * r),
    })),
  );
}

/** Where the driver can see a car. */
export type Sight = 'window' | MirrorName;

/** Showing less than this share of its near faces (about a metre of its side), a car is easy to miss. */
const NOTICEABLE = 0.1;

/** Everywhere the driver can see a car: through the window, or else in any of these mirrors. None means hidden. */
export function sightsOf(car: OtherCar, others: OtherCar[], mirrors: Mirror[], eye: Vector3): Sight[] {
  const hiding = others.filter((other) => other.id !== car.id).map(asBlock);
  const share = (from: Vector3, visible: (point: Vector3) => boolean, obstacles: Block[]) => {
    const facing = bodywork(car).filter(
      ({ at, facing }) => facing.x * (from.x - at.x) + facing.z * (from.z - at.z) > 0,
    );
    // What stands in the way is quicker to work out than a reflection.
    const seen = facing.filter(({ at }) => !obstacles.some((block) => blocks(block, from, at)) && visible(at));
    return seen.length / facing.length;
  };
  // Looking ahead, the corner of your eye reaches about as far as your shoulder.
  if (share(eye, (point) => point.z <= eye.z, hiding) >= NOTICEABLE) return ['window'];
  const showing = mirrors.filter((mirror) => {
    const glass = outlook(mirror, eye);
    // The inside mirror is in the car, not beside it, and its outlook already stops at the rear window.
    const inTheWay = mirror.name === 'inside' ? hiding : [...hiding, ...OWN_BLOCKS];
    return share(mirror.centre, (point) => isInGlass(glass, eye, point), inTheWay) >= NOTICEABLE;
  });
  return showing.map(({ name }) => name);
}

/* Whether a turn is clear */

export type Move = 'corner' | 'lane';

/** Your speed while making the move, in km/h. */
export const MOVE_SPEED: Record<Move, number> = { corner: 12, lane: 30 };

/** Radius of the turn at the rear axle. Keeping to the right, a left turn is the wider one. */
const CORNER_RADIUS: Record<Side, number> = { left: 10, right: 6 };
const LANE_CHANGE_SECONDS = 3;
const TIME_STEP = 0.1;

/** Room to leave around your car, in metres. */
const CLEARANCE = 0.3;
/** A driver coming up behind needs this many seconds of clear road to react. */
const REACTION_SECONDS = 1;

export const metresPerSecond = (kmh: number) => kmh / 3.6;

/** Your car's footprint at every time step of the move, at `kmh`. */
export function drivePath(side: Side, move: Move, kmh = MOVE_SPEED[move]): Footprint[] {
  const out = sign(side);
  const speed = metresPerSecond(kmh);
  const size = { length: WIGO.length, width: WIGO.width };
  const path: Footprint[] = [];
  if (move === 'lane') {
    for (let t = 0; t <= LANE_CHANGE_SECONDS + 1e-9; t += TIME_STEP) {
      const drift = (time: number) => out * LANE_WIDTH * MathUtils.smootherstep(time, 0, LANE_CHANGE_SECONDS);
      const sideways = (drift(t + 0.01) - drift(t - 0.01)) / 0.02;
      const heading = MathUtils.radToDeg(Math.atan2(sideways, speed));
      path.push({ x: drift(t), z: -speed * t, heading, ...size });
    }
    return path;
  }
  // The rear axle follows the circle; the rest of the car hangs off it, so the nose swings wide.
  const radius = CORNER_RADIUS[side];
  for (let angle = 0; angle < Math.PI / 2; angle += (speed / radius) * TIME_STEP) {
    const heading = out * MathUtils.radToDeg(angle);
    const ahead = forward(heading);
    path.push({
      x: out * radius * (1 - Math.cos(angle)) + ahead.x * REAR_AXLE_Z,
      z: REAR_AXLE_Z - radius * Math.sin(angle) + ahead.z * REAR_AXLE_Z,
      heading,
      ...size,
    });
  }
  return path;
}

export interface Verdict {
  /** yes: clear. wait: someone would have to brake for you. no: you would hit them. */
  answer: 'yes' | 'wait' | 'no';
  /** The first car in the way. */
  car: OtherCar | null;
  /** Seconds until it is in the way. */
  after: number;
}

/** A car straight behind you slows down with you whichever way you turn. */
export const follows = (car: OtherCar) =>
  car.z > 0 && Math.abs(car.x) < (WIGO.width + OTHER_SIZE.width) / 2 && Math.abs(car.heading) < 30;

export function canTurn(side: Side, move: Move, cars: OtherCar[], kmh?: number): Verdict {
  const path = drivePath(side, move, kmh);
  const inTheWay = (reaction: number): Verdict | null => {
    for (const [step, you] of path.entries()) {
      const after = step * TIME_STEP;
      const roomy = { ...you, length: you.length + CLEARANCE * 2, width: you.width + CLEARANCE * 2 };
      const car = cars.find((other) => {
        if (follows(other)) return false;
        const speed = metresPerSecond(other.speed);
        const ahead = forward(other.heading);
        // Needs the road it stands on, plus the road it will cover before it can react.
        const reach = speed * after + (speed * reaction) / 2;
        return overlap(roomy, {
          ...other,
          x: other.x + ahead.x * reach,
          z: other.z + ahead.z * reach,
          length: OTHER_SIZE.length + speed * reaction,
          width: OTHER_SIZE.width,
        });
      });
      if (car) return { answer: reaction ? 'wait' : 'no', car, after };
    }
    return null;
  };
  return inTheWay(0) ?? inTheWay(REACTION_SECONDS) ?? { answer: 'yes', car: null, after: Infinity };
}
