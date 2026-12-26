import {
  BackSide, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, ShapeGeometry,
  TorusGeometry, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { HATCHBACK, REAR_WINDOW, sideAt } from '../body.ts';
import { eyeAt } from '../wigo.ts';
import { skin } from './car.ts';
import { paint } from './paint.ts';

/** The cabin is in the shade of the roof, so its colours carry a little light of their own. */
const material = (color: string, roughness = 0.9) =>
  new MeshStandardMaterial({ color, roughness, emissive: color, emissiveIntensity: 0.1 });
const soft = material('#3a3c40');
const plastic = material('#2b2d30');
const trim = material('#c4c3be');
const fabric = material('#4a4d53', 1);
const gloss = material('#0c0e11', 0.12);
const lining = Object.assign(material('#1b1d20'), { side: BackSide });

const dials = paint(material('#07090b', 0.3), {
  code: /* glsl */ `
    for (int i = 0; i < 2; i++) {
      vec2 p = at.xy - vec2(i == 0 ? -.062 : .062, .042);
      float r = length(p), turn = atan(p.x, -p.y);
      float ticks = stroke((fract(turn * 3.183 + .5) - .5) / 3.183 * r, .0007) * step(.026, r) * step(r, .031);
      float needle = stroke(dot(p, vec2(.83, .55)), .0009) * step(r, .025) * step(0., dot(p, vec2(-.55, .83)));
      totalEmissiveRadiance += (vec3(.75, .85, .95) * (stroke(r - .034, .0008) + ticks * step(.5, abs(turn))) + vec3(1., .12, .05) * needle);
    }`,
});

/** A smooth shape in side view (z, y), pulled out across the car. */
function across(points: [z: number, y: number][], width: number): BufferGeometry {
  const [first, ...rest] = points.map(([z, y]) => new Vector2(z, y));
  const shape = new Shape().moveTo(first!.x, first!.y);
  shape.splineThru(rest);
  const bevel = 0.02;
  const geometry = new ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 24,
  });
  return toCreasedNormals(geometry.rotateY(-Math.PI / 2).translate(width / 2 - bevel, 0, 0), 0.7);
}

/** Outline of the hood over the instruments. */
const arch = (size: number) =>
  new Shape()
    .moveTo(-0.165 * size, 0)
    .bezierCurveTo(-0.16 * size, 0.085 * size, -0.11 * size, 0.1 * size, 0, 0.1 * size)
    .bezierCurveTo(0.11 * size, 0.1 * size, 0.16 * size, 0.085 * size, 0.165 * size, 0);

/** The inside of the back door: a frame around the rear window, out to the sides of the body. */
function createBackDoor(): BufferGeometry {
  const [bottom, , top] = REAR_WINDOW as [Vector3, Vector3, Vector3];
  // It is drawn flat, measured up along its own slope from the bottom of the window.
  const slope = Math.atan2(bottom.z - top.z, top.y - bottom.y);
  const upTo = (y: number) => (y - bottom.y) / Math.cos(slope);
  const [low, high] = [0.9, 1.44];
  const wide = (y: number) => sideAt(HATCHBACK, y, 1.2);
  const door = new Shape([[-1, low], [1, low], [1, high], [-1, high]].map(([side, y]) => new Vector2(side! * wide(y!), upTo(y!))));
  const window = new Shape();
  const corners = REAR_WINDOW.map(({ x, y }) => new Vector2(x, upTo(y)));
  corners.forEach((corner, i) => {
    // Round every corner off over 5 cm.
    const [before, after] = [corners[(i + 3) % 4]!, corners[(i + 1) % 4]!].map((next) =>
      corner.clone().lerp(next, 0.05 / corner.distanceTo(next)));
    if (i === 0) window.moveTo(before!.x, before!.y);
    else window.lineTo(before!.x, before!.y);
    window.quadraticCurveTo(corner.x, corner.y, after!.x, after!.y);
  });
  door.holes.push(window);
  return new ExtrudeGeometry(door, { depth: 0.03, bevelEnabled: false, curveSegments: 8 })
    .rotateX(-slope)
    .translate(0, bottom.y, bottom.z);
}

/** What the driver sees of the inside. The body skin is only visible from outside. */
export function createCabin(): Group {
  const group = new Group();
  const add = (geometry: BufferGeometry, paint: MeshStandardMaterial, at: [number, number, number] = [0, 0, 0]) => {
    const mesh = new Mesh(geometry, paint);
    mesh.position.set(...at);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (x: number, y: number, z: number, radius: number) => new RoundedBoxGeometry(x, y, z, 4, radius);
  const bar = (from: [number, number, number], to: [number, number, number], wide: number, deep: number) => {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const mesh = add(box(wide, a.distanceTo(b), deep, Math.min(wide, deep) * 0.3), trim);
    mesh.position.lerpVectors(a, b, 0.5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize());
  };
  const driver = eyeAt({ back: 0, up: 0 }).x;

  // Dashboard: a soft top over a darker face, with the instruments under their own hood.
  add(across([[-0.93, 0.84], [-0.88, 0.915], [-0.7, 0.935], [-0.5, 0.915], [-0.41, 0.875], [-0.42, 0.81], [-0.6, 0.77], [-0.9, 0.77]], 1.44), soft);
  add(across([[-0.9, 0.78], [-0.45, 0.8], [-0.42, 0.68], [-0.5, 0.5], [-0.62, 0.38], [-0.9, 0.38]], 1.42), plastic);
  const hood = new ExtrudeGeometry(arch(1), { depth: 0.13, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 4, curveSegments: 20 });
  add(toCreasedNormals(hood, 0.7), soft, [driver, 0.885, -0.56]);
  add(new ShapeGeometry(arch(0.88), 20), dials, [driver, 0.887, -0.416]);
  add(box(0.23, 0.135, 0.018, 0.008), gloss, [0.03, 0.955, -0.42]).rotation.x = -0.12;
  for (const x of [-0.63, -0.13, 0.19, 0.63]) add(box(0.12, 0.052, 0.03, 0.012), gloss, [x, 0.835, -0.42]);

  // Steering wheel.
  const wheel = new Group();
  const part = (geometry: BufferGeometry, paint: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, paint);
    mesh.position.set(x, y, z);
    wheel.add(mesh);
  };
  part(new TorusGeometry(0.183, 0.0155, 20, 72), plastic);
  part(box(0.16, 0.11, 0.05, 0.022), soft);
  for (const x of [-0.125, 0.125]) part(box(0.11, 0.034, 0.016, 0.007), plastic, x, 0.005, -0.006);
  part(box(0.036, 0.13, 0.016, 0.007), plastic, 0, -0.11, -0.006);
  part(new CylinderGeometry(0.035, 0.045, 0.2, 20).rotateX(Math.PI / 2), plastic, 0, 0, -0.12);
  wheel.position.set(driver, 0.83, -0.25);
  wheel.rotation.x = -0.42;
  group.add(wheel);

  // The inside of the body below the windows, so that no road shows through it.
  add(skin(HATCHBACK.slices.filter(({ y }) => y < 0.97)), lining);

  // Roof, pillars, doors, seats.
  add(createBackDoor(), plastic);
  add(box(1.08, 0.03, 1.55, 0.012), trim, [0, 1.456, 0.69]);
  bar([-0.52, 1.432, -0.1], [0.52, 1.432, -0.1], 0.07, 0.03);
  for (const x of [-1, 1]) {
    bar([x * 0.72, 0.81, -0.91], [x * 0.51, 1.44, -0.07], 0.05, 0.07);
    bar([x * 0.535, 1.43, -0.1], [x * 0.525, 1.43, 1.45], 0.05, 0.05);
    bar([x * 0.725, 0.88, 0.4], [x * 0.55, 1.43, 0.47], 0.045, 0.14);
    bar([x * 0.7, 0.88, 1.45], [x * 0.52, 1.43, 1.3], 0.05, 0.24);
    // Door, armrest, and the small panel the outside mirror is fixed to.
    add(box(0.1, 0.62, 2.15, 0.03), soft, [x * 0.752, 0.605, 0.32]);
    add(box(0.1, 0.05, 0.44, 0.02), plastic, [x * 0.685, 0.72, -0.02]);
    const corner = [[0.715, 0.915, -0.8], [0.715, 0.915, -0.5], [0.645, 1.05, -0.59]].map(([out, y, z]) => new Vector3(x * out!, y, z));
    if (x < 0) corner.reverse(); // So that it faces the driver.
    add(new BufferGeometry().setFromPoints(corner), plastic).geometry.computeVertexNormals();
  }
  // The back seats are lower, clear of the rear window.
  for (const [x, z, low] of [[0.35, 0.42, 0], [driver, 0.42, 0], [0.35, 1.25, 0.07], [-0.35, 1.25, 0.07]] as const) {
    add(box(0.47, 0.6, 0.13, 0.055), fabric, [x, 0.8 - low, z + 0.06]).rotation.x = 0.28;
    add(box(0.47, 0.14, 0.5, 0.06), fabric, [x, 0.47, z - 0.28]);
    add(box(0.25, 0.16, 0.09, 0.04), fabric, [x, 1.19 - low * 3, z + 0.17]);
  }
  return group;
}
