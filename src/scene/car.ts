import {
  BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, SphereGeometry, Vector2,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HATCHBACK, SEDAN, sideAt, sliceEdge, type BodyShape, type Slice } from '../body.ts';
import { paint } from './paint.ts';

const AROUND = 72;
const TYRE_RADIUS = 0.29;

/** Stacks the slices into one closed skin. Each vertex also carries its slice's front, rear and half width. */
export function skin(slices: Slice[]): BufferGeometry {
  const position: number[] = [];
  const rim: number[] = [];
  const index: number[] = [];
  slices.forEach((slice, level) => {
    for (let i = 0; i < AROUND; i++) {
      position.push(...sliceEdge(slice, (i / AROUND) * Math.PI * 2));
      rim.push(slice.front, slice.rear, slice.half);
      if (level === 0) continue;
      const [here, next] = [level * AROUND + i, level * AROUND + ((i + 1) % AROUND)];
      index.push(here - AROUND, here, next - AROUND, next - AROUND, here, next);
    }
  });
  const top = (slices.length - 1) * AROUND;
  for (let i = 1; i < AROUND - 1; i++) index.push(top, top + i + 1, top + i);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('rim', new Float32BufferAttribute(rim, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Windows, doors, lamps, grille and wheel arches, drawn onto the plain skin. */
const bodywork = ({ windows, doors, axles }: BodyShape) => /* glsl */ `
  const vec2 windows = vec2(${windows}), axles = vec2(${axles});
  const vec3 doors = vec3(${doors});
  float side = abs(at.x), back = at.z - v_rim.x, ahead = v_rim.y - at.z;
  bool front = at.z < 0.;

  // Wheel arches are cut right through.
  float arch = min(length(vec2(at.z - axles.x, at.y - .29)), length(vec2(at.z - axles.y, at.y - .29))) - .335;
  if (side > .55 && arch < 0.) discard;

  vec3 trim = vec3(.012), glass = vec3(.006, .008, .01);
  float shell = 0.;

  // Doors: shut lines and the sill.
  float flank = step(v_rim.z * .93, side);
  float lines = max(stroke(at.z - doors.x - max(0., .5 - at.y) * .3, .003), stroke(at.z - doors.y, .003));
  float trailing = at.y > .62 ? at.z - doors.z : length(vec2(at.z - axles.y, at.y - .29)) - .4;
  lines = max(lines, stroke(trailing, .003) * step(at.z, axles.y));
  lines *= step(.27, at.y) * step(at.y, windows.x);
  lines = max(lines, stroke(at.y - .27, .003) * step(doors.x, at.z) * step(at.z, axles.y - .4));
  shell = max(shell, lines * flank);
  shell = max(shell, fill(at.y - .235));
  // A hollow behind each door handle.
  float grip = min(length(vec2((at.z - doors.y + .16) * .45, at.y - .86)), length(vec2((at.z - doors.z + .17) * .45, at.y - .86))) - .034;
  shell = max(shell, fill(grip) * flank * .8);
  shell = max(shell, step(.55, side) * fill(arch - .022));

  // Glass: side windows, windscreen, rear window, each with a dark surround.
  float level = roundMax(windows.x - at.y, at.y - windows.y, .06);
  float sides = side > v_rim.z * .9 ? roundMax(level, max(.16 - back, .3 - ahead), .07) : 1.;
  float ends = front
    ? roundMax(level, side - v_rim.z + .075, .06)
    : roundMax(level + .025, side - v_rim.z + .12, .08);
  if (abs(facing.z) < .15) ends = 1.;
  float pane = min(sides, ends);
  shell = max(shell, fill(pane - .018));
  float pillar = stroke(at.z - doors.y, .035) * step(v_rim.z * .9, side);
  float window = fill(pane) * (1. - pillar);

  // Lamps, grille and number plates.
  float headlamp = front ? roundMax(max(.625 + (side - .4) * .06 - at.y, at.y - .745), max(.4 - side, back - .34), .04) : 1.;
  float taillamp = front ? 1. : roundMax(max(.75 - at.y, at.y - .915), max(.5 - side, ahead - .26), .04);
  float grille = front ? roundMax(max(.265 - at.y, at.y - .45), side - .64 + at.y * .35, .05) : 1.;
  float slot = front ? roundMax(max(.655 - at.y, at.y - .7), side - .37, .03) : 1.;
  float plateY = front ? .53 : .66;
  float plate = max(abs(at.y - plateY) - .055, side - .165);
  if (abs(facing.z) < .5) plate = 1.;
  shell = max(shell, max(fill(grille), fill(slot)));

  diffuseColor.rgb = mix(diffuseColor.rgb, trim, shell);
  roughnessFactor = mix(roughnessFactor, .75, shell);
  metalnessFactor = mix(metalnessFactor, 0., shell);
  diffuseColor.rgb = mix(diffuseColor.rgb, glass, window);
  roughnessFactor = mix(roughnessFactor, .06, window);
  metalnessFactor = mix(metalnessFactor, 0., window);

  float lit = fill(length(vec2(side - .6, at.y - .69)) - .036);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.32, .34, .36), fill(headlamp));
  roughnessFactor = mix(roughnessFactor, .12, fill(headlamp));
  totalEmissiveRadiance += vec3(1.5, 1.45, 1.3) * lit * fill(headlamp);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .008, .008), fill(taillamp));
  totalEmissiveRadiance += vec3(.28, .004, .004) * fill(taillamp);

  float letters = step(.35, fract(at.x * 26.)) * step(abs(at.y - plateY), .028) * step(side, .13);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.75), vec3(.03), letters), fill(plate));
`;

const wheel = (() => {
  const profile = [
    [0, 0.055], [0.05, 0.062], [0.165, 0.05], [0.18, 0.075], [0.2, 0.084], [0.262, 0.088], [0.284, 0.075],
    [TYRE_RADIUS, 0.05], [TYRE_RADIUS, -0.06], [0.27, -0.088], [0, -0.088],
  ].map(([r, x]) => new Vector2(r, x));
  return new LatheGeometry(profile.reverse(), 40).rotateZ(-Math.PI / 2);
})();

const tyre = paint(new MeshStandardMaterial({ color: '#fff', roughness: 0.8 }), {
  code: /* glsl */ `
    float r = length(at.yz);
    float spokes = abs(fract(atan(at.y, at.z) / 6.2832 * 5. + .5) - .5) * 6.2832 / 5. * r;
    float metal = max(fill(abs(r - .176) - .012), max(fill(spokes - .03) * step(r, .17), fill(r - .045)));
    diffuseColor.rgb = mix(vec3(.012), vec3(.45), metal * step(0., at.x));
    roughnessFactor = mix(.85, .35, metal);`,
});
const dark = new MeshStandardMaterial({ color: '#0b0c0d', roughness: 0.9 });
const handle = new RoundedBoxGeometry(0.034, 0.03, 0.18, 4, 0.013);
const wingMirror = new SphereGeometry(0.1, 16, 12).scale(1, 0.72, 0.7);

function build(shape: BodyShape, colour: string): Group {
  const group = new Group();
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const finish = { color: colour, metalness: 0.3, roughness: 0.42 };
  const lacquer = new MeshPhysicalMaterial({ ...finish, clearcoat: 1, clearcoatRoughness: 0.05 });
  add(skin(shape.slices), paint(lacquer, { code: bodywork(shape), attributes: ['rim'] }));

  // Wheels, and between them a dark block that closes the wheel wells.
  const [front, rear] = shape.axles;
  const track = shape.slices[3]!.half - 0.1;
  add(new BoxGeometry(track * 2 - 0.18, 0.55, rear - front + 0.9), dark, 0, 0.5, (front + rear) / 2).castShadow = false;
  for (const z of shape.axles) {
    for (const x of [-1, 1]) {
      const mesh = add(wheel, tyre, x * track, TYRE_RADIUS, z);
      if (x < 0) mesh.rotation.y = Math.PI;
    }
  }
  const [, pillar, trailing] = shape.doors;
  const plain = new MeshStandardMaterial(finish);
  for (const z of [pillar - 0.16, trailing - 0.17]) {
    for (const x of [-1, 1]) add(handle, plain, x * (sideAt(shape, 0.86, z) + 0.004), 0.86, z);
  }
  return group;
}

/** Turns a car's wheels to where they are after this many metres. */
export function roll(car: Group, metres: number): void {
  for (const part of car.children) {
    if (part instanceof Mesh && part.geometry === wheel) part.rotation.x = -metres / TYRE_RADIUS;
  }
}

/** The Wigo, seen from outside. Its mirrors are separate, because they work. */
export const createWigo = (): Group => build(HATCHBACK, '#85868a');

/** Another car on the road. */
export function createOther(colour: string): Group {
  const group = build(SEDAN, colour);
  const shade = new MeshStandardMaterial({ color: new Color(colour), roughness: 0.4 });
  for (const x of [-1, 1]) {
    const mesh = new Mesh(wingMirror, shade);
    mesh.position.set(x * 0.88, 1.02, -0.62);
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}
