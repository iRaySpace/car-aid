import { MathUtils } from 'three';
import {
  CROSSING, MOVE_SPEED, YOU, asFootprint, forward, metresPerSecond, relative, type Footprint, type OtherCar,
} from './traffic.ts';

/*
 * Driving straight on. Your car stays at the origin and the street comes past it. The street is a loop: a
 * crossing and a block of houses, over and over, and the other cars go round with it.
 */

/** Metres until the street repeats: a whole number of the 9 m between two lane dashes. */
export const LOOP = 162;
/** A car that gets this far ahead of you comes back from behind, and the other way round. */
export const LOOP_START = -66;
/** The side street is a loop too, this long and with you in the middle. */
const SIDE_STREET = 92;
/** Over this many metres at the ends of a loop a car shrinks into the distance, so that it does not blink out. */
const FADE = 6;
/** Where cars have their full size: this far to each side, ahead of you and behind you. */
export const AREA = { x: SIDE_STREET / 2 - FADE, front: LOOP_START + FADE, back: LOOP_START + LOOP - FADE } as const;

/** Everyone pulls away together, gaining this many metres per second every second. */
const PULL_AWAY = 2.5;
/** Room that drivers leave in front of them: this many metres when standing, plus one second of driving. */
const STANDING_ROOM = 2;
/** From the side street, drivers wait for whoever would get to them within this many seconds. */
const GIVE_WAY = 2.5;

/** How far a drive has got. */
export interface Trip {
  /** Metres from the crossing where you waited. */
  travelled: number;
  /** Seconds since you pulled away; 0 while you wait. */
  seconds: number;
}

/** Keeps a position on a loop that begins at `start`. */
const around = (position: number, start: number, loop: number) =>
  MathUtils.euclideanModulo(position - start, loop) + start;

/** How large to draw a car: 1 is its real size, 0 is gone. */
export const sizeOf = ({ x, z }: OtherCar): number =>
  MathUtils.clamp(1 + Math.min(z - AREA.front, AREA.back - z, AREA.x - Math.abs(x)) / FADE, 0, 1);

/** Metres of clear road in front of a car before it gets to another one; Infinity if it never does. */
function roomBefore(other: Footprint, car: Footprint): number {
  const [loop, beside] = car.heading % 180 ? [SIDE_STREET, LOOP] : [LOOP, SIDE_STREET];
  const { ahead, right } = relative(car, other);
  const [long, wide] = (other.heading - car.heading) % 180 ? [other.width, other.length] : [other.length, other.width];
  const inTheWay = Math.abs(around(right, -beside / 2, beside)) < (car.width + wide) / 2;
  return inTheWay ? around(ahead, 0, loop) - (car.length + long) / 2 : Infinity;
}

/** A car together with the road it covers in the next moments. */
function withPath(car: Footprint, kmh: number): Footprint {
  const [reach, ahead] = [metresPerSecond(kmh) * GIVE_WAY, forward(car.heading)];
  return { ...car, x: car.x + (ahead.x * reach) / 2, z: car.z + (ahead.z * reach) / 2, length: car.length + reach };
}

/** Your speed and that of the others at this moment, in km/h: what they want, or what the cars around them allow. */
export function speedsNow(cars: OtherCar[], { travelled, seconds }: Trip): { yours: number; cars: OtherCar[] } {
  const everyone = [YOU, ...cars.map(asFootprint)];
  const wanted = [MOVE_SPEED.lane, ...cars.map(({ speed }) => speed)];
  const { near, far } = CROSSING;
  const [yours, ...theirs] = everyone.map((car, i) => {
    const others = everyone.filter((other) => other !== car);
    const rooms = others.map((other) => roomBefore(other, car));
    if (car.heading % 180) {
      // A car across the road can only drive on where there is a side street, and gives way there. Once it is
      // in a lane it has to clear it, so then it no longer waits for who is coming.
      if (around(car.z - travelled, far, LOOP) > near) return 0;
      const coming = everyone.map((other, j) => (other.heading % 180 ? Infinity : roomBefore(withPath(other, wanted[j]!), car)));
      rooms.push(...coming.filter((room) => room >= 0));
    }
    const room = Math.max(0, Math.min(...rooms) - STANDING_ROOM);
    return Math.min(wanted[i]!, PULL_AWAY * seconds * 3.6, room * 3.6);
  });
  return { yours: yours!, cars: cars.map((car, i) => ({ ...car, speed: theirs[i]! })) };
}

/** Where everyone is `time` seconds later. A car that is `held` stays where it is. */
export function drive(cars: OtherCar[], trip: Trip, time: number, held: number | null): Trip & { cars: OtherCar[] } {
  const seconds = trip.seconds + time;
  const now = speedsNow(cars, { ...trip, seconds });
  const yours = metresPerSecond(now.yours) * time;
  return {
    seconds,
    travelled: trip.travelled + yours,
    cars: cars.map((car, i) => {
      if (car.id === held) return car;
      const theirs = metresPerSecond(now.cars[i]!.speed) * time;
      const ahead = forward(car.heading);
      return {
        ...car,
        x: around(car.x + ahead.x * theirs, -SIDE_STREET / 2, SIDE_STREET),
        z: around(car.z + ahead.z * theirs + yours, LOOP_START, LOOP),
      };
    }),
  };
}
