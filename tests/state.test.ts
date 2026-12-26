import { describe, expect, it } from 'vitest';
import { MOST_CARS, WAITING, addCar, makeRoom, start, work } from '../src/state.ts';
import { LANE_WIDTH, fits, type OtherCar } from '../src/traffic.ts';
import { MIRRORS, SEAT_RANGE, SIDES, allMirrors, sign } from '../src/wigo.ts';

const seats = [-1, 0, 1].flatMap((back) =>
  [-1, 0, 1].map((up) => ({ back: back * SEAT_RANGE.back, up: up * SEAT_RANGE.up })),
);

describe.each(seats)('the opening scene with the seat at $back back, $up up', (seat) => {
  const state = start(seat);
  const before = work(state);
  const after = work({ ...state, aim: before.best });

  it('starts with every mirror turned in towards you and tipped down', () => {
    expect(before.fixes).toEqual({ left: { pan: -1, tilt: 1 }, right: { pan: 1, tilt: 1 }, inside: { pan: 1, tilt: 1 } });
  });

  it('starts with room between the cars', () => {
    expect(state.cars.every((car) => fits(car, state.cars))).toBe(true);
  });

  it('starts with nothing open in front of the road', () => {
    expect(state.open).toBeNull();
  });

  it('hides a car on the left that the recommended setting shows', () => {
    expect(before.turns.left).toMatchObject({
      verdict: { answer: 'no', car: { name: 'Red car' } },
      sight: null,
      showsIfSet: true,
    });
    expect(after.turns.left).toMatchObject({ verdict: { answer: 'no' }, sight: 'left' });
    expect(before.turns.right.verdict.answer).toBe('yes');
  });

  it('needs no more changes at the recommended setting, which hides less', () => {
    for (const name of MIRRORS) expect(after.fixes[name]).toEqual({ pan: 0, tilt: 0 });
    for (const side of SIDES) expect(after.hidden[side]).toBeLessThan(before.hidden[side] - 3);
  });
});

describe('other cars', () => {
  const full = Array.from({ length: MOST_CARS }).reduce<OtherCar[]>((cars) => [...cars, addCar(cars)!], []);

  it('get a place and a colour of their own', () => {
    expect(new Set(full.map(({ name }) => name)).size).toBe(MOST_CARS);
    expect(full.every((car) => fits(car, full))).toBe(true);
    expect(addCar(full)).toBeNull();
  });

  it('get back the colour of one that was removed', () => {
    const removed = full[3]!;
    expect(addCar(full.filter((car) => car !== removed))).toMatchObject({ id: removed.id, name: removed.name });
  });

  it('move aside, away from you, when they turn across the lane', () => {
    for (const x of [-LANE_WIDTH, LANE_WIDTH]) {
      const across: OtherCar = { id: 0, name: 'Red car', colour: '#c00', x: x * 0.8, z: 0, heading: 90, speed: 0 };
      const placed = makeRoom(across, []);
      expect(fits(across, [])).toBe(false);
      expect(fits(placed, [])).toBe(true);
      expect(placed.x / across.x).toBeGreaterThan(1);
    }
  });

  it('are reported missing on their side, even with the way clear', () => {
    // Parked two lanes over: out of the way, but it could pull out.
    const state = start({ back: 0, up: 0 });
    const parked: OtherCar = { id: 0, name: 'Red car', colour: '#c00', x: LANE_WIDTH * 2, z: 4, heading: 0, speed: 0 };
    const { turns } = work({ ...state, cars: [parked] });
    expect(turns.right).toMatchObject({ verdict: { answer: 'yes' }, car: { name: 'Red car' }, sight: null });
    expect(turns.left).toMatchObject({ verdict: { answer: 'yes' }, car: null, sight: null });
  });

  it('straight behind you show in the inside mirror when the others point past them', () => {
    const state = start({ back: 0, up: 0 });
    const behind: OtherCar = { id: 0, name: 'Red car', colour: '#c00', x: 0, z: 5, heading: 0, speed: 30 };
    const { best } = work(state);
    const sights = (outward: number) => {
      const aim = allMirrors((name) => ({ ...best[name], pan: best[name].pan + sign(name) * outward }));
      return work({ ...state, aim, cars: [behind] }).sights.get(0);
    };
    expect(sights(0)).toEqual(['left', 'right', 'inside']);
    expect(sights(5)).toEqual(['inside']);
  });
});

describe('on the road', () => {
  const state = start({ back: 0, up: 0 });
  const car = (id: number, z: number, speed: number, x = -LANE_WIDTH): OtherCar => ({
    id, name: `Car ${id}`, colour: '#c00', x, z, heading: 0, speed,
  });
  const left = (cars: OtherCar[], seconds: number) =>
    work({ ...state, move: 'lane', cars, seconds, travelled: seconds * 8 }).turns.left.verdict;

  it('a car that is stuck behind another counts at the speed it really has', () => {
    const queue = [car(0, 19, 30), car(1, 26, 60)];
    expect(left(queue, 0).answer).not.toBe('yes'); // Waiting at the crossing, it is taken at its word.
    expect(left(queue, 20).answer).toBe('yes');
  });

  it('you need less road to change lane when you are held up yourself', () => {
    // Close behind a slow car: at 30 km/h you would run into it on the way.
    const slow = car(0, -10, 15, 0);
    expect(left([slow], 0)).toMatchObject({ answer: 'no', car: { id: 0 } });
    expect(left([slow], 20).answer).toBe('yes');
    expect(left([car(0, -5, 0, 0)], 20).answer).toBe('no'); // But there is no way round a car right in front.
  });

  it('nobody counts as slow just because everyone is still pulling away', () => {
    expect(left([car(0, 4, 45)], 0.1).answer).toBe('no');
  });

  it('goes back to waiting with the clock at zero', () => {
    expect(WAITING).toEqual({ move: 'corner', driving: false, travelled: 0, seconds: 0 });
  });
});
