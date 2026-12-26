import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { REAR_WINDOW } from '../src/body.ts';
import { GLASS_HEIGHT, GLASS_OUTLINE } from '../src/mirror-shape.ts';
import { footprint, isInGlass, onGlass, outlook, placeMirror, reflect, seenAt } from '../src/optics.ts';
import { recommend } from '../src/setting.ts';
import { GLASS_RADIUS, GLASS_WIDTH, INSIDE_GLASS, MIRRORS, SIDES, eyeAt } from '../src/wigo.ts';

const eye = eyeAt({ back: 0, up: 0 });
const straight = { pan: 0, tilt: 0 };
const degrees = (radians: number) => (radians * 180) / Math.PI;

describe.each(MIRRORS)('the %s mirror', (name) => {
  const mirror = placeMirror(name, straight);
  const samples = mirror.outline.filter((_, i) => i % 10 === 0);

  it('sends light off at the angle it came in', () => {
    for (const point of samples) {
      const { origin, direction } = reflect(mirror, eye, point);
      const outward = mirror.bulge
        ? mirror.centre.clone().addScaledVector(mirror.normal, -GLASS_RADIUS).sub(origin).negate()
        : mirror.normal.clone();
      const incoming = eye.clone().sub(origin);
      expect(outward.angleTo(direction)).toBeCloseTo(outward.angleTo(incoming), 9);
      // The two rays and the direction the glass faces lie in one plane.
      expect(incoming.cross(direction).normalize().dot(outward)).toBeCloseTo(0, 9);
    }
  });

  it('finds the spot where something is seen', () => {
    for (const [u, v] of samples) {
      for (const distance of [0.5, 5, 100]) {
        const { origin, direction } = reflect(mirror, eye, [u, v]);
        const seen = seenAt(mirror, eye, origin.addScaledVector(direction, distance))!;
        expect(seen[0]).toBeCloseTo(u, 8);
        expect(seen[1]).toBeCloseTo(v, 8);
      }
    }
  });

  it('picks the shortest route from eye to glass to object, as light does', () => {
    const target = new Vector3({ left: -3, right: 3, inside: 0 }[name], 0.7, 9);
    const [u, v] = seenAt(mirror, eye, target)!;
    const route = (du: number, dv: number) => {
      const { origin } = reflect(mirror, eye, [u + du, v + dv]);
      return eye.distanceTo(origin) + origin.distanceTo(target);
    };
    for (const [du, dv] of [[0.004, 0], [-0.004, 0], [0, 0.004], [0, -0.004]] as const) {
      expect(route(du, dv)).toBeGreaterThan(route(0, 0));
    }
  });

  it('does not show what is in front of the car', () => {
    expect(isInGlass(mirror, eye, new Vector3(mirror.centre.x, 1, -10))).toBe(false);
    const behindGlass = mirror.centre.clone().sub(eye).multiplyScalar(5).add(eye);
    expect(seenAt(mirror, eye, behindGlass)).toBeNull();
    expect(isInGlass(mirror, eye, behindGlass)).toBe(false);
  });

  it('pans the view to the driver’s right and tilts it up', () => {
    const view = (pan: number, tilt: number) => reflect(placeMirror(name, { pan, tilt }), eye, [0, 0]).direction;
    expect(view(3, 0).x).toBeGreaterThan(view(0, 0).x);
    expect(view(0, 3).y).toBeGreaterThan(view(0, 0).y);
  });
});

it('sees as wide as the convex-mirror formula says', () => {
  // Looking straight into the glass, a ray at the edge turns by atan(a/d) + 2 asin(a/R).
  const mirror = placeMirror('left', straight);
  const distance = 0.8;
  const onAxis = mirror.centre.clone().addScaledVector(mirror.normal, distance);
  const edge = 0.08;
  const { direction } = reflect(mirror, onAxis, [edge, 0]);
  const expected = Math.atan(edge / distance) + 2 * Math.asin(edge / GLASS_RADIUS);
  expect(degrees(direction.angleTo(mirror.normal))).toBeCloseTo(degrees(expected), 1);
});

describe('the inside mirror', () => {
  const mirror = placeMirror('inside', recommend('inside', eye));

  it('shows things at their true size, unlike the side mirrors', () => {
    // Two posts 2 m apart, 20 m back: how wide apart they look, against how far away they are in the mirror.
    const apparent = (name: (typeof MIRRORS)[number]) => {
      const glass = placeMirror(name, recommend(name, eye));
      const { origin, direction } = reflect(glass, eye, [0, 0]);
      const aside = new Vector3(0, 1, 0).cross(direction).normalize();
      const [a, b] = [-1, 1].map((x) => {
        const spot = seenAt(glass, eye, origin.clone().addScaledVector(direction, 20).addScaledVector(aside, x))!;
        return reflect(glass, eye, spot).origin.sub(eye);
      });
      const true_ = 2 * Math.atan(1 / (20 + eye.distanceTo(origin)));
      return a!.angleTo(b!) / true_;
    };
    expect(apparent('inside')).toBeCloseTo(1, 2);
    for (const side of SIDES) expect(apparent(side)).toBeLessThan(0.6);
  });

  it('sees the road only through the rear window', () => {
    const glass = outlook(mirror, eye);
    const shows = (x: number, y: number, z: number) => isInGlass(glass, eye, new Vector3(x, y, z));
    expect(shows(0, 0.7, 15)).toBe(true);
    expect(shows(0, 0, 4)).toBe(false); // Below the back door.
    // Just inside and just outside the frame, seen past the frame from the glass.
    const [, bottomRight, topRight] = REAR_WINDOW;
    const beside = bottomRight!.clone().lerp(topRight!, 0.5);
    for (const [out, visible] of [[-0.03, true], [0.03, false]] as const) {
      const spot = seenAt(mirror, eye, beside.clone().add(new Vector3(out, 0, 0)))!;
      expect(onGlass(mirror, spot)).toBe(true); // The glass itself shows both.
      expect(onGlass(glass, spot)).toBe(visible);
    }
  });

  it('sees nothing of the road when it only shows the seats', () => {
    const down = placeMirror('inside', { pan: 0, tilt: -12 });
    expect(outlook(down, eye).outline).toEqual([]);
    expect(isInGlass(outlook(down, eye), eye, new Vector3(0, 0.7, 15))).toBe(false);
  });

  it('leaves the side mirrors as they are', () => {
    for (const side of SIDES) {
      const other = placeMirror(side, straight);
      expect(outlook(other, eye)).toBe(other);
    }
  });
});

describe('the shape of the glass', () => {
  it('is as big as INSIDE_GLASS says inside the car', () => {
    const [across, up] = [0, 1].map((i) => GLASS_OUTLINE.inside.map((point) => point[i]!));
    expect(Math.max(...across!) - Math.min(...across!)).toBeCloseTo(INSIDE_GLASS.width, 9);
    expect(Math.max(...up!) - Math.min(...up!)).toBeCloseTo(INSIDE_GLASS.height, 9);
  });

  it('is wider than tall, with its pointed end away from the car', () => {
    const tip = GLASS_OUTLINE.left.reduce((a, b) => (b[0] < a[0] ? b : a));
    expect(GLASS_WIDTH / GLASS_HEIGHT).toBeGreaterThan(1.2);
    expect(Math.abs(tip[1])).toBeLessThan(GLASS_HEIGHT * 0.15);
  });

  it('is as wide as GLASS_WIDTH says', () => {
    const across = GLASS_OUTLINE.left.map(([u]) => u);
    expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(GLASS_WIDTH, 3);
  });

  it('knows its own edge', () => {
    const mirror = placeMirror('right', straight);
    expect(onGlass(mirror, [0, 0])).toBe(true);
    for (const [u, v] of mirror.outline) {
      expect(onGlass(mirror, [u * 0.97, v * 0.97])).toBe(true);
      expect(onGlass(mirror, [u * 1.03, v * 1.03])).toBe(false);
    }
  });
});

it.each([
  ['left', { pan: -6, tilt: 1 }, [-7, -1]],
  ['inside', recommend('inside', eye), [-6, 6]],
] as const)('draws a footprint that contains exactly what the %s glass shows', (name, aim, [from, to]) => {
  const mirror = outlook(placeMirror(name, aim), eye);
  const area = footprint(mirror, eye, 0.7, 60);
  const inside = (x: number, z: number) =>
    area.reduce((within, [xa, za], i) => {
      const [xb, zb] = area[(i + 1) % area.length]!;
      return za > z !== zb > z && x < ((xb - xa) * (z - za)) / (zb - za) + xa ? !within : within;
    }, false);
  for (let x = from; x <= to; x += 0.5) {
    for (let z = 1.05; z < 30; z += 1) {
      expect(inside(x, z), `x ${x}, z ${z}`).toBe(isInGlass(mirror, eye, new Vector3(x, 0.7, z)));
    }
  }
});
