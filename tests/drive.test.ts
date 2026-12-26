import { describe, expect, it } from 'vitest';
import { AREA, LOOP, LOOP_START, drive, sizeOf, speedsNow, type Trip } from '../src/drive.ts';
import { CROSSING, LANE_WIDTH, OTHER_SIZE, fits, type OtherCar } from '../src/traffic.ts';
import { WIGO } from '../src/wigo.ts';

let id = 0;
const car = (place: Partial<OtherCar>): OtherCar => ({
  id: id++, name: 'Red car', colour: '#c00', x: 0, z: 0, heading: 0, speed: 30, ...place,
});

interface Road extends Trip {
  cars: OtherCar[];
}
const waiting: Trip = { travelled: 0, seconds: 0 };

/** Drives on for a while, the way the page does: one picture at a time. */
function after(seconds: number, cars: OtherCar[], from: Trip = waiting, held: number | null = null): Road {
  let road: Road = { ...from, cars };
  for (let i = 0; i < seconds * 60; i++) road = drive(road.cars, road, 1 / 60, held);
  return road;
}

describe('driving straight on', () => {
  it('pulls away and settles at 30 km/h', () => {
    const start = after(2, []);
    expect(start.travelled).toBeCloseTo((2.5 * 2 ** 2) / 2, 0);
    const cruising = after(10, []);
    expect(after(1, [], cruising).travelled - cruising.travelled).toBeCloseTo(30 / 3.6, 6);
  });

  it('leaves a car of your own speed beside you, and lets a faster one gain', () => {
    const [same, faster, slower] = [
      car({ x: -LANE_WIDTH, z: 4 }), car({ x: LANE_WIDTH, z: 4, speed: 40 }), car({ x: LANE_WIDTH, z: 20, speed: 20 }),
    ];
    const before = after(5, [same, faster, slower]);
    const [a, b, c] = after(3, before.cars, before).cars;
    expect(a!.z).toBeCloseTo(4, 6);
    expect(before.cars[1]!.z - b!.z).toBeCloseTo((10 / 3.6) * 3, 6);
    expect(c!.z - before.cars[2]!.z).toBeCloseTo((10 / 3.6) * 3, 6);
  });

  it('passes a car that comes towards you at both speeds together', () => {
    const cruising = after(5, []);
    const [oncoming] = after(2, [car({ x: -LANE_WIDTH, z: -40, heading: 180, speed: 30 })], cruising).cars;
    expect(oncoming!.z).toBeCloseTo(-40 + (60 / 3.6) * 2, 6);
  });

  it('brings cars round again, within the stretch where they can be seen', () => {
    let road: Road = { ...waiting, cars: [car({ x: -LANE_WIDTH, z: 4, speed: 45 }), car({ x: LANE_WIDTH, z: 4, speed: 15 })] };
    const jumps = [0, 0];
    for (let second = 0; second < 90; second++) {
      const next = after(1, road.cars, road);
      next.cars.forEach(({ z }, i) => {
        expect(z).toBeGreaterThanOrEqual(LOOP_START);
        expect(z).toBeLessThan(LOOP_START + LOOP);
        if (Math.abs(z - road.cars[i]!.z) > LOOP / 2) jumps[i]!++;
      });
      road = next;
    }
    expect(jumps).toEqual([2, 2]);
  });

  it('lets a car shrink away before it comes back from the other end', () => {
    const size = (x: number, z: number) => sizeOf(car({ x, z }));
    for (const [x, z] of [[0, 0], [0, AREA.front], [0, AREA.back], [AREA.x, 0], [-AREA.x, 0]] as const) expect(size(x, z)).toBe(1);
    expect(size(0, LOOP_START + 3)).toBeCloseTo(0.5, 6);
    for (const z of [LOOP_START, LOOP_START + LOOP]) expect(size(0, z)).toBeCloseTo(0, 6);
    let road: Road = { ...waiting, cars: [car({ x: -LANE_WIDTH, z: AREA.front, speed: 45 })] };
    for (let i = 0; i < 600; i++) {
      const next = drive(road.cars, road, 1 / 60, null);
      if (Math.abs(next.cars[0]!.z - road.cars[0]!.z) > LOOP / 2) expect(sizeOf(next.cars[0]!)).toBeLessThan(0.05);
      road = { ...next };
    }
    expect(road.cars[0]!.z).toBeGreaterThan(0);
  });

  it('leaves a parked car at its place on the street', () => {
    const parked = car({ x: LANE_WIDTH, z: -20, speed: 0 });
    const road = after(40, [parked]);
    const place = (z: number, travelled: number) => (((z - travelled) % LOOP) + LOOP) % LOOP;
    expect(place(road.cars[0]!.z, road.travelled)).toBeCloseTo(place(-20, 0), 6);
  });

  it('leaves a car under your finger where you hold it', () => {
    const held = car({ x: -LANE_WIDTH, z: 10, speed: 60 });
    expect(after(3, [held], waiting, held.id).cars[0]).toEqual(held);
  });
});

describe('keeping a distance', () => {
  const bumpers = (behind: number, ahead: number, lengths: number) => behind - ahead - lengths / 2;

  it('makes a faster car behind you follow at your speed', () => {
    const road = after(20, [car({ z: 12, speed: 60 })]);
    expect(speedsNow(road.cars, road).cars[0]!.speed).toBeCloseTo(30, 1);
    expect(bumpers(road.cars[0]!.z, 0, WIGO.length + OTHER_SIZE.length)).toBeCloseTo(2 + 30 / 3.6, 1);
  });

  it('makes you follow a slower car, and stop behind one that is parked', () => {
    const slow = after(30, [car({ z: -30, speed: 10 })]);
    expect(speedsNow(slow.cars, slow).yours).toBeCloseTo(10, 1);
    const parked = after(30, [car({ z: -30, speed: 0 })]);
    expect(speedsNow(parked.cars, parked).yours).toBeCloseTo(0, 1);
    expect(-parked.cars[0]!.z - (WIGO.length + OTHER_SIZE.length) / 2).toBeCloseTo(2, 1);
  });

  it('holds for any traffic, all the way round the loop', () => {
    let seed = 7;
    const random = (low: number, high: number) => {
      seed = (seed * 16807) % 2147483647;
      return low + (seed / 2147483647) * (high - low);
    };
    const pick = <T>(from: readonly T[]) => from[Math.floor(random(0, from.length))]!;
    for (let street = 0; street < 40; street++) {
      const cars: OtherCar[] = [];
      while (cars.length < 8) {
        const across = cars.length === 7 && street % 2 === 0;
        const next = car({
          x: across ? random(-30, 30) : pick([-LANE_WIDTH, 0, LANE_WIDTH]) + random(-0.4, 0.4),
          z: across ? random(CROSSING.far + 1, CROSSING.near - 1) : random(-55, 85),
          heading: across ? pick([90, 270]) : pick([0, 0, 0, 180]),
          speed: pick([0, 10, 20, 30, 45, 60]),
        });
        if (fits(next, cars)) cars.push(next);
      }
      let road: Road = { ...waiting, cars };
      for (let i = 0; i < 90 * 20; i++) {
        road = drive(road.cars, road, 1 / 20, null);
        const touching = road.cars.filter((one) => !fits(one, road.cars));
        expect(touching, `street ${street}, after ${(i / 20).toFixed(1)} s`).toEqual([]);
      }
    }
  });
});

describe('the side street', () => {
  const crossing = (place: Partial<OtherCar>) => car({ heading: 90, z: (CROSSING.near + CROSSING.far) / 2, ...place });

  it('is the only place where a car drives across', () => {
    const cruising = after(5, []);
    const elsewhere = after(3, [crossing({ x: -20, z: 40 })], cruising).cars[0]!;
    expect(elsewhere.x).toBe(-20);
    const z = (CROSSING.near + CROSSING.far) / 2 + cruising.travelled;
    const [there] = after(1, [crossing({ x: 10, z })], cruising).cars;
    expect(there!.x).toBeCloseTo(10 + 30 / 3.6, 6);
  });

  it('makes a car wait for you, and cross behind you', () => {
    const waitingThere = crossing({ x: -12 });
    const near = after(1.5, [waitingThere]);
    expect(near.cars[0]!.x + OTHER_SIZE.length / 2).toBeLessThan(-WIGO.width / 2 - 1.9);
    const gone = after(4, near.cars, near);
    expect(gone.cars[0]!.x).toBeGreaterThan(0);
  });
});
