import type { Vector3 } from 'three';
import { speedsNow, type Trip } from './drive.ts';
import { placeMirror, type Aim, type Mirror } from './optics.ts';
import { remember } from './remember.ts';
import type { View } from './scene/stage.ts';
import {
  blindStretch, correction, guideFor, read, recommend, type Correction, type GlassLine,
} from './setting.ts';
import {
  MOVE_SPEED, NEXT_CAR_OUT, canTurn, fits, sightsOf, type Move, type OtherCar, type Sight, type Verdict,
} from './traffic.ts';
import { MIRRORS, SIDES, allMirrors, bothSides, eyeAt, sign, type MirrorName, type Seat, type Side } from './wigo.ts';

/** What the driver can open: the controls of a mirror, the reasons behind the answer about turning, or the other cars. */
export const PANELS = [...MIRRORS, 'turn', 'traffic'] as const;
export type Panel = (typeof PANELS)[number];

/** Everything the driver can change. */
export interface State extends Trip {
  view: View;
  /** The one panel that is open. The rest stay closed, to keep the road in sight. */
  open: Panel | null;
  seat: Seat;
  aim: Record<MirrorName, Aim>;
  cars: OtherCar[];
  /** The car whose controls are open. */
  picked: number | null;
  /** The car being dragged, which stays under the finger while the rest drives on. */
  held: number | null;
  move: Move;
  /** Whether time is running. */
  driving: boolean;
  look: { yaw: number; pitch: number };
  map: { x: number; z: number; span: number };
}

/** Waiting at the crossing, which is where you can turn a corner. */
export const WAITING = { move: 'corner', driving: false, travelled: 0, seconds: 0 } as const satisfies Partial<State>;

/** What the driver sees and should know, worked out from the state. */
export interface Findings {
  eye: Vector3;
  mirrors: Record<MirrorName, Mirror>;
  /** The recommended aim from this seat, and the lines that mark it on the glass. */
  best: Record<MirrorName, Aim>;
  guides: Record<MirrorName, GlassLine[]>;
  /** Which way each mirror still has to turn. */
  fixes: Record<MirrorName, Correction>;
  /** How many metres beside you each side mirror leaves unseen. */
  hidden: Record<Side, number>;
  /** How fast you would turn or change lane, in km/h. */
  speed: number;
  turns: Record<Side, Turn>;
  /** Everywhere the driver can see each car, by id. */
  sights: Map<number, Sight[]>;
}

export interface Turn {
  verdict: Verdict;
  /** The car in the way, or else one on that side that no mirror shows. */
  car: OtherCar | null;
  /** The best place to see that car, if there is one. */
  sight: Sight | null;
  /** Whether it would show with every mirror set as recommended. */
  showsIfSet: boolean;
}

const PAINTS = [
  ['Red car', '#b3151d'], ['Blue car', '#1f4fa8'], ['White car', '#d9dad8'], ['Green car', '#2c6e49'],
  ['Yellow car', '#d8a511'], ['Black car', '#17181a'], ['Orange car', '#c8591a'], ['Brown car', '#6b4a36'],
] as const;

export const MOST_CARS = PAINTS.length;

/** Places to put a new car, best first. */
const SPOTS = [[3.3, 5], [-3.3, 5], [3.3, 12], [-3.3, 12], [0, 8], [0, -9], [-3.3, 19], [3.3, 19], [0, 16]] as const;

/** Adds a car in a colour that is not on the road yet. */
export function addCar(cars: OtherCar[]): OtherCar | null {
  const paint = PAINTS.findIndex(([name]) => !cars.some((car) => car.name === name));
  if (paint === -1) return null;
  const [name, colour] = PAINTS[paint]!;
  const options = SPOTS.map(([x, z]): OtherCar => ({ id: paint, name, colour, x, z, heading: 0, speed: 30 }));
  return options.find((car) => fits(car, cars)) ?? makeRoom(options[0]!, cars);
}

/** Moves a car sideways, away from you, until it touches nothing. */
export function makeRoom(car: OtherCar, others: OtherCar[]): OtherCar {
  const away = car.x < 0 ? -0.25 : 0.25;
  let placed = car;
  while (!fits(placed, others)) placed = { ...placed, x: placed.x + away };
  return placed;
}

const placeAll = (aim: Record<MirrorName, Aim>) => allMirrors((name) => placeMirror(name, aim[name]));

/** What only depends on where the seat is. */
const solve = remember((back: number, up: number) => {
  const eye = eyeAt({ back, up });
  const best = allMirrors((name) => recommend(name, eye));
  const set = placeAll(best);
  return { eye, best, set, guides: allMirrors((name) => guideFor(set[name], eye)) };
});

/** What also depends on how the mirrors are turned. */
const inspect = remember((aim: Record<MirrorName, Aim>, eye: Vector3) => {
  const mirrors = placeAll(aim);
  return {
    mirrors,
    fixes: allMirrors((name) => correction(name, read(mirrors[name], eye))),
    hidden: bothSides((side) => blindStretch(mirrors[side], eye, NEXT_CAR_OUT)),
  };
});

/** Mirrors the way they are often found: turned in towards you and tipped down. */
export function start(seat: Seat): State {
  const { best } = solve(seat.back, seat.up);
  const off: Record<MirrorName, Aim> = {
    left: { pan: 4, tilt: -2 }, right: { pan: -3, tilt: -1 }, inside: { pan: -2, tilt: -0.8 },
  };
  const car = (id: number, x: number, z: number, speed: number): OtherCar => {
    const [name, colour] = PAINTS[id]!;
    return { id, name, colour, x, z, heading: 0, speed };
  };
  return {
    ...WAITING,
    view: 'seat',
    open: null,
    seat,
    aim: allMirrors((name) => ({ pan: best[name].pan + off[name].pan, tilt: best[name].tilt + off[name].tilt })),
    // On the road, one of these passes you about every 20 seconds.
    cars: [car(0, -3.3, 5, 45), car(1, 3.3, 16, 15), car(2, 0, 11, 35), car(3, -3.3, 86, 45)],
    picked: null,
    held: null,
    look: { yaw: 0, pitch: -7 },
    // The cars start above what can open at the bottom.
    map: { x: 0, z: 14, span: 52 },
  };
}

/** Slower than this, in km/h, a car cannot get a whole lane over before it is past the gap. */
const SLOWEST_LANE_CHANGE = 10;

export function work({ seat, aim, cars, move, ...trip }: State): Findings {
  const { eye, best, set, guides } = solve(seat.back, seat.up);
  const { mirrors, fixes, hidden } = inspect(aim, eye);
  const sights = new Map(cars.map((car) => [car.id, sightsOf(car, cars, Object.values(mirrors), eye)]));
  // On the road, a car may be stuck behind a slower one. That counts, but not that everyone is still pulling away.
  const now = trip.seconds > 0 ? speedsNow(cars, { ...trip, seconds: Infinity }) : null;
  const speed = now && move === 'lane' ? Math.max(now.yours, SLOWEST_LANE_CHANGE) : MOVE_SPEED[move];
  return {
    eye,
    mirrors,
    best,
    guides,
    fixes,
    hidden,
    speed,
    sights,
    turns: bothSides((side) => {
      const verdict = canTurn(side, move, now?.cars ?? cars, speed);
      const missed = cars.find((car) => car.x * sign(side) > 0 && !sights.get(car.id)!.length);
      const car = verdict.car ?? missed ?? null;
      const places = ['window', side, 'inside', ...SIDES] as const;
      const sight = (car && places.find((place) => sights.get(car.id)!.includes(place))) ?? null;
      const showsIfSet = Boolean(car && (sight || sightsOf(car, cars, Object.values(set), eye).length));
      return { verdict, car, sight, showsIfSet };
    }),
  };
}
