import {
  BackSide, BoxGeometry, Color, CylinderGeometry, DirectionalLight, Euler, ExtrudeGeometry, Float32BufferAttribute, Fog,
  Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry,
  PMREMGenerator, Quaternion, Scene, ShaderMaterial, Shape, SphereGeometry, Vector3, type BufferGeometry, type Texture,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LOOP } from '../drive.ts';
import { CROSSING, LANE_WIDTH } from '../traffic.ts';
import { paint } from './paint.ts';

/*
 * The street is one stretch over and over: a block of houses that begins at the crossing where you wait, and
 * the next crossing at its far end. Everything in a stretch is drawn in one go, which keeps driving smooth.
 */
const BLOCK = { start: CROSSING.near, end: CROSSING.far + LOOP } as const;
const STRETCHES = { ahead: 3, behind: 2 } as const;
const ROAD_HALF = LANE_WIDTH * 1.5 + 0.35;

const SUN = new Vector3(-0.5, 0.78, -0.42).normalize();
const HORIZON = new Color('#dfe8ec');

const createSky = () =>
  new Mesh(
    new SphereGeometry(450, 32, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { sun: { value: SUN }, horizon: { value: HORIZON } },
      vertexShader: /* glsl */ `
        varying vec3 way;
        void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 sun, horizon;
        varying vec3 way;
        float grid(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(grid(i), grid(i + vec2(1, 0)), f.x), mix(grid(i + vec2(0, 1)), grid(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec3 d = normalize(way);
          vec3 colour = mix(horizon, vec3(.1, .27, .58), pow(clamp(d.y, 0., 1.), .5));
          vec2 p = d.xz / (max(d.y, 0.) + .14) * 1.5;
          float cloud = noise(p) * .5 + noise(p * 2.1 + 4.) * .28 + noise(p * 4.3 + 9.) * .15 + noise(p * 9. + 2.) * .07;
          colour = mix(colour, vec3(1.), smoothstep(.5, .78, cloud) * smoothstep(.02, .2, d.y) * .85);
          colour += vec3(1., .93, .8) * (pow(max(dot(d, sun), 0.), 900.) * 14. + pow(max(dot(d, sun), 0.), 12.) * .16);
          colour = mix(colour, vec3(.2), smoothstep(0., -.12, d.y));
          gl_FragColor = vec4(colour, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );

/** Puts something in every stretch of the street. */
function repeat(geometry: BufferGeometry, material: MeshStandardMaterial): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, STRETCHES.ahead + STRETCHES.behind);
  for (let i = 0; i < mesh.count; i++) {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(0, 0, (i - STRETCHES.ahead) * LOOP));
  }
  mesh.receiveShadow = true;
  return mesh;
}

/** Gives a whole shape one colour, so that shapes of different colours can be drawn together. */
function tint(geometry: BufferGeometry, { r, g, b }: Color): BufferGeometry {
  const { count } = geometry.getAttribute('position');
  return geometry.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3));
}

const asphalt = () =>
  paint(new MeshStandardMaterial({ color: '#5c5e60', roughness: 0.95 }), {
    code: /* glsl */ `
      float lane = ${LANE_WIDTH.toFixed(2)}, start = ${BLOCK.start.toFixed(2)}, end = ${BLOCK.end.toFixed(2)};
      float fine = clamp(1.4 - fwidth(at.x) * 45., 0., 1.);
      float grain = mix(.5, mottle(at.xz * 60.) * .7 + mottle(at.xz * 17.) * .3, fine);
      diffuseColor.rgb *= .95 + .1 * mottle(at.xz * vec2(.5, .12));
      diffuseColor.rgb *= .82 + grain * .36;
      float open = step(at.z, end);
      diffuseColor.rgb *= 1. - .1 * open * (.5 + .5 * cos(at.x / lane * 12.566)) * step(abs(at.x), 5.);
      float dash = fill(abs(mod(at.z + 1.5, 9.) - 4.5) - 1.5);
      float lines = stroke(abs(at.x) - lane * .5, .07) * dash * open;
      lines = max(lines, stroke(abs(at.x) - lane * 1.5, .07) * open);
      lines = max(lines, fill(abs(at.z - start - .45) - .2) * step(abs(at.x), lane * 1.5));
      float middle = end + ${((CROSSING.near - CROSSING.far) / 2).toFixed(2)};
      lines = max(lines, stroke(at.z - middle, .06) * step(5.3, abs(at.x)) * fill(abs(mod(at.x, 6.) - 3.) - 1.2));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78), lines * (.8 + .2 * grain));`,
  });

const pavement = () =>
  paint(new MeshStandardMaterial({ color: '#a9a59b', roughness: 0.95 }), {
    code: /* glsl */ `
      float joints = max(stroke(mod(at.x, 1.5) - .75, .008), stroke(mod(at.z, 1.5) - .75, .008)) * step(.5, facing.y);
      diffuseColor.rgb *= (.94 + .1 * speckle(at.xz / 1.5 + .5)) * (1. - .4 * joints);`,
  });

const grass = () =>
  paint(new MeshStandardMaterial({ color: '#6f8248', roughness: 1 }), {
    code: 'diffuseColor.rgb *= .78 + .2 * mottle(at.xz * 2.3) * clamp(1.5 - fwidth(at.x) * 5., 0., 1.) + .24 * mottle(at.xz * .22);',
  });

/** Raised ground on both sides of the road, rounded where it meets the side streets. */
function ground(inset: number, height: number): BufferGeometry {
  const [near, far] = [ROAD_HALF + inset, 170];
  const [start, end] = [BLOCK.start + inset, BLOCK.end - inset];
  const corner = 2.5;
  const sides = [-1, 1].map((side) => {
    // A shape is drawn upright and pulled towards you. Laid on its back, that is up.
    const at = (x: number, z: number) => [side * x, -z] as const;
    const shape = new Shape()
      .moveTo(...at(far, start))
      .lineTo(...at(near + corner, start))
      .quadraticCurveTo(...at(near, start), ...at(near, start + corner))
      .lineTo(...at(near, end - corner))
      .quadraticCurveTo(...at(near, end), ...at(near + corner, end))
      .lineTo(...at(far, end));
    return new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
  });
  return mergeGeometries(sides);
}

const facades = () =>
  paint(new MeshStandardMaterial({ roughness: 0.9, vertexColors: true }), {
    attributes: ['spot'],
    code: /* glsl */ `
      float along = abs(facing.x) > .5 ? v_spot.z : v_spot.x, up = v_spot.y;
      vec2 cell = vec2(fract(along / 2.6 + .5) - .5, fract(up / 3.) - .52);
      float window = fill(max(abs(cell.x) - .29, abs(cell.y) - .2)) * step(abs(facing.y), .5);
      float band = stroke(fract(up / 3.) - .5 + .47, .02) * step(abs(facing.y), .5);
      diffuseColor.rgb = mix(diffuseColor.rgb * (1. - .25 * band), vec3(.03, .045, .06), window);
      roughnessFactor = mix(roughnessFactor, .12, window);`,
  });

/** Always the same "random" street. */
function dice(seed: number) {
  return (low: number, high: number) => {
    seed = (seed * 16807) % 2147483647;
    return low + ((seed - 1) / 2147483646) * (high - low);
  };
}

function houses(): BufferGeometry {
  const random = dice(11);
  const colours = ['#cfc3ae', '#b9c4c4', '#d8d2c4', '#b98d72', '#9fb0a6', '#c9b27d'];
  const built: BufferGeometry[] = [];
  /** A row of houses from `start` to `end`; `place` turns distance along the row and depth into x and z. */
  const row = (start: number, end: number, place: (along: number, back: number) => [number, number], turned: boolean) => {
    for (let at = start; ; at += random(4, 16)) {
      const [width, depth] = [random(9, 17), random(8, 12)];
      if (at + width > end) return;
      const height = Math.round(random(1, 3.4)) * 3 + 0.6;
      const colour = colours[Math.floor(random(0, colours.length - 0.01))]!;
      const box = turned ? new BoxGeometry(width, height, depth) : new BoxGeometry(depth, height, width);
      box.translate(0, height / 2, 0);
      box.setAttribute('spot', box.getAttribute('position').clone()); // Windows are measured from the middle of the house.
      const [x, z] = place(at + width / 2, 6.5 + depth / 2);
      built.push(tint(box, new Color(colour)).translate(x, 0, z));
      at += width;
    }
  };
  for (const side of [-1, 1]) {
    row(14, BLOCK.end - 9, (along, back) => [side * (ROAD_HALF + back), along], false);
    row(32, 130, (along, back) => [side * along, BLOCK.start + back], true);
    row(32, 130, (along, back) => [side * along, BLOCK.end - back], true);
  }
  return mergeGeometries(built);
}

function trees(): { trunks: BufferGeometry; crowns: BufferGeometry } {
  const random = dice(5);
  const [trunks, crowns]: [BufferGeometry[], BufferGeometry[]] = [[], []];
  for (const side of [-1, 1]) {
    for (let z = BLOCK.start + random(6, 12); z < BLOCK.end - 5; z += random(9, 15)) {
      const [x, size] = [side * (ROAD_HALF + random(1.4, 1.9)), random(0.85, 1.25)];
      trunks.push(new CylinderGeometry(0.08, 0.13, 2.8, 8).translate(0, 1.4, 0).scale(1, size, 1).translate(x, 0, z));
      const [turn, puffs] = [random(0, 6), 4];
      for (let i = 0; i < puffs; i++) {
        const top = i === 0;
        const [around, spread] = [turn + (i / puffs) * Math.PI * 2, top ? 0 : 0.62 * size];
        const at = new Vector3(
          x + Math.cos(around) * spread,
          (3.15 + (top ? 0.65 : random(-0.2, 0.3))) * size,
          z + Math.sin(around) * spread,
        );
        const radius = (top ? 1.05 : random(0.75, 0.95)) * size;
        const turned = new Quaternion().setFromEuler(new Euler(random(0, 6), random(0, 6), random(0, 6)));
        const puff = new IcosahedronGeometry(1, 1).applyMatrix4(
          new Matrix4().compose(at, turned, new Vector3(radius, radius, radius)),
        );
        crowns.push(tint(puff, new Color().setHSL(random(0.23, 0.29), random(0.32, 0.45), random(0.24, 0.33))));
      }
    }
  }
  return { trunks: mergeGeometries(trunks), crowns: mergeGeometries(crowns) };
}

/** Both sides of the road, and the road itself. */
function createStreet(): Group {
  const { trunks, crowns } = trees();
  const road = new PlaneGeometry(340, LOOP).rotateX(-Math.PI / 2).translate(0, 0, BLOCK.start + LOOP / 2);
  const standing = [
    repeat(houses(), facades()),
    repeat(trunks, new MeshStandardMaterial({ color: '#6b5a48', roughness: 1 })),
    repeat(crowns, new MeshStandardMaterial({ roughness: 1, flatShading: true, vertexColors: true })),
  ];
  for (const mesh of standing) mesh.castShadow = true;
  return new Group().add(
    repeat(road, asphalt()), repeat(ground(0, 0.14), pavement()), repeat(ground(2.6, 0.17), grass()), ...standing,
  );
}

/** The sky as a light: it brightens the shade and shines in the paintwork. */
export function skylight(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  scene.add(createSky());
  const generator = new PMREMGenerator(renderer);
  const { texture } = generator.fromScene(scene, 0, 1, 1000);
  generator.dispose();
  return texture;
}

/** The world, and the part of it that comes past you when you drive. */
export function createWorld(): { scene: Scene; street: Group } {
  const scene = new Scene();
  scene.fog = new Fog(HORIZON, 90, 420);
  scene.environmentIntensity = 0.75;

  // Shadows are drawn on a stretch along the street, far enough ahead that you do not see them appear.
  const sun = new DirectionalLight('#fff3df', 3.4);
  sun.target.position.set(0, 0, -15);
  sun.position.copy(SUN).multiplyScalar(80).add(sun.target.position);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 3072);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.camera.up.set(0, 0, -1);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 55, bottom: -55, near: 10, far: 160 });

  const street = createStreet();
  scene.add(createSky(), sun, sun.target, new HemisphereLight('#d6e2ec', '#777672', 0.8), street);
  return { scene, street };
}
