import {
  BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, HalfFloatType, LinearMipmapLinearFilter,
  Matrix3, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Plane, Shape, ShapeGeometry, ShaderMaterial,
  Vector2, Vector3, WebGLRenderTarget, type Scene, type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLASS_OUTLINE, HOUSING_OUTLINE } from '../mirror-shape.ts';
import { mirrorRotation, reflect, type Mirror } from '../optics.ts';
import type { GlassLine } from '../setting.ts';
import { mirrorCentre, sign, type MirrorName, type Side } from '../wigo.ts';

/** Distance at which the picture in the glass is exact. Nearer and further is off by a hair. */
const FOCUS = 6;

const plastic = new MeshStandardMaterial({ color: '#575553', roughness: 0.5, side: DoubleSide });

/** Joins rings of equal length into a surface. */
function surface(rings: Vector3[][]): BufferGeometry {
  const around = rings[0]!.length;
  const index: number[] = [];
  for (let ring = 1; ring < rings.length; ring++) {
    for (let i = 0; i < around; i++) {
      const [a, b] = [(ring - 1) * around + i, (ring - 1) * around + ((i + 1) % around)];
      index.push(a, b, a + around, b, b + around, a + around);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(rings.flat().flatMap((p) => p.toArray()), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The housing of the inside mirror is flatter all round. */
function createHousing(name: MirrorName): Group {
  const [rim, depth] = name === 'inside' ? [0.2, 0.03] : [1, 0.1];
  const group = new Group();
  // The face: a shallow rim from the edge of the glass out to the edge of the housing.
  const rise = [0.007, 0.013, 0.016, 0.017, 0.017, 0.016, 0.014, 0.01, 0.003];
  const face = rise.map((z, ring) =>
    GLASS_OUTLINE[name].map(([u, v], i) => {
      const edge = new Vector3(...HOUSING_OUTLINE[name][i]!);
      return new Vector3(u, v).lerp(edge, ring / (rise.length - 1)).setZ(z * rim);
    }),
  );

  // Behind it: the wall the glass sits in, and the shell facing the wind.
  const [inner, outer] = [face[0]!, face.at(-1)!];
  const wall = [inner, inner.map((p) => new Vector3(p.x, p.y, -0.04 * rim))];
  const middle = outer.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(outer.length);
  const shell = Array.from({ length: 9 }, (_, i) => {
    const turn = (i / 8) * (Math.PI / 2);
    const size = 0.35 + 0.65 * Math.cos(turn);
    return outer.map((p) => middle.clone().lerp(p, i === 8 ? 0 : size).setZ(0.003 * rim - depth * Math.sin(turn)));
  });
  for (const part of [surface(face), surface(wall), surface(shell)]) {
    const mesh = new Mesh(part, plastic);
    mesh.castShadow = true;
    group.add(mesh);
  }
  group.position.copy(mirrorCentre(name));
  group.quaternion.copy(mirrorRotation(name, { pan: 0, tilt: 0 }));
  return group;
}

/** The arm that the inside mirror hangs from, up to a button on the windscreen. */
function createArm(): Group {
  const from = mirrorCentre('inside').add(new Vector3(0.006, 0.004, -0.02));
  const to = new Vector3(0, 1.372, -0.232);
  const arm = new Mesh(new CylinderGeometry(0.007, 0.009, from.distanceTo(to), 16), plastic);
  arm.position.lerpVectors(from, to, 0.5);
  arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
  const button = new Mesh(new CylinderGeometry(0.017, 0.02, 0.01, 24), plastic);
  button.position.copy(to);
  button.rotation.x = -1; // Flat against the slope of the windscreen.
  return new Group().add(arm, button);
}

/** The foot that holds the housing to the door. */
function createFoot(side: Side): Mesh {
  const foot = new Mesh(new RoundedBoxGeometry(0.2, 0.058, 0.075, 5, 0.026), plastic);
  foot.position.set(sign(side) * 0.76, 0.922, -0.545);
  foot.rotation.y = sign(side) * -0.35;
  foot.castShadow = true;
  return foot;
}

/**
 * A working mirror. The scene is drawn once from behind the glass, roughly where the reflected lines of
 * sight meet; the glass then looks up, for each of its points, where the bent line of sight leads.
 */
export class WorkingMirror {
  readonly group = new Group();
  readonly #housing: Group;
  readonly #glass: Mesh<ShapeGeometry, ShaderMaterial>;
  readonly #picture: WebGLRenderTarget;
  readonly #camera = new PerspectiveCamera();
  readonly #front = new Plane();

  constructor(name: MirrorName) {
    // Half as many again as the pixels the glass takes up on a large, sharp screen.
    const [width, height] = name === 'inside' ? [1024, 256] : [640, 512];
    this.#picture = new WebGLRenderTarget(width, height, {
      type: HalfFloatType,
      samples: 4,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      anisotropy: 4,
    });
    const outline = new Shape(GLASS_OUTLINE[name].map(([u, v]) => new Vector2(u, v)));
    const material = new ShaderMaterial({
      side: DoubleSide,
      uniforms: {
        picture: { value: this.#picture.texture },
        lookUp: { value: new Matrix4() },
        axes: { value: new Matrix3() },
        eye: { value: new Vector3() },
        bulge: { value: 0 },
        lines: { value: [new Vector3(), new Vector3(), new Vector3()] },
      },
      vertexShader: /* glsl */ `
        varying vec2 spot;
        varying vec3 at;
        void main() {
          spot = position.xy;
          at = (modelMatrix * vec4(position, 1.)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D picture;
        uniform mat4 lookUp;
        uniform mat3 axes;
        uniform vec3 eye, lines[3];
        uniform float bulge;
        varying vec2 spot;
        varying vec3 at;
        float dashed(float across, float along) {
          float w = max(fwidth(across), .0002);
          return clamp((.0007 - abs(across)) / w + .5, 0., 1.) * step(fract(along * 90.), .62);
        }
        void main() {
          vec3 outward = axes * vec3(spot * bulge, sqrt(1. - bulge * bulge * dot(spot, spot)));
          vec3 ray = reflect(normalize(at - eye), outward);
          vec4 seen = lookUp * vec4(at + ray * ${FOCUS.toFixed(1)}, 1.);
          vec3 colour = texture2D(picture, seen.xy / seen.w * .5 + .5).rgb * vec3(.84, .87, .88);
          for (int i = 0; i < 3; i++) {
            float line = dashed(dot(lines[i], vec3(spot, 1.)), dot(vec2(-lines[i].y, lines[i].x), spot));
            colour = mix(colour, vec3(1., .72, 0.), line);
          }
          gl_FragColor = vec4(colour, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.#glass = new Mesh(new ShapeGeometry(outline), material);
    this.#glass.matrixAutoUpdate = false;
    this.#housing = createHousing(name);
    this.group.add(this.#housing, name === 'inside' ? createArm() : createFoot(name), this.#glass);
  }

  /** Draws target lines on the glass, three at most. */
  setGuide(guide: GlassLine[]): void {
    const lines: Vector3[] = this.#glass.material.uniforms.lines!.value;
    // A line that is not there is 1 m away from everywhere.
    lines.forEach((line, i) => line.copy(guide[i] ?? new Vector3(0, 0, 1)));
  }

  /** Turns the glass and draws what it reflects. */
  update(mirror: Mirror, eye: Vector3, renderer: WebGLRenderer, scene: Scene): void {
    const { name, centre, right, up, normal, bulge, outline } = mirror;
    this.#glass.matrix.makeBasis(right, up, normal).setPosition(centre);
    this.#glass.matrixWorldNeedsUpdate = true;
    // The glass of a side mirror turns inside its housing; the inside mirror turns as a whole.
    if (name === 'inside') this.#housing.quaternion.setFromRotationMatrix(this.#glass.matrix);

    // A mirror shows things as if through a window, from a point this far behind the glass.
    const middle = reflect(mirror, eye, [0, 0]);
    const behind = 1 / (1 / eye.distanceTo(centre) + 2 * bulge);
    const camera = this.#camera;
    camera.position.copy(centre).addScaledVector(middle.direction, -behind);
    camera.lookAt(centre.clone().add(middle.direction));
    camera.updateMatrixWorld();

    // Frame exactly what the edge of the glass can show.
    const [near, far] = [0.05, 600];
    const reach = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
    for (const point of outline) {
      const { origin, direction } = reflect(mirror, eye, point);
      const p = origin.addScaledVector(direction, FOCUS).applyMatrix4(camera.matrixWorldInverse);
      reach.left = Math.min(reach.left, p.x / -p.z - 0.01);
      reach.right = Math.max(reach.right, p.x / -p.z + 0.01);
      reach.bottom = Math.min(reach.bottom, p.y / -p.z - 0.01);
      reach.top = Math.max(reach.top, p.y / -p.z + 0.01);
    }
    camera.projectionMatrix.makePerspective(
      reach.left * near, reach.right * near, reach.top * near, reach.bottom * near, near, far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    const { uniforms } = this.#glass.material;
    uniforms.lookUp!.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.axes!.value.setFromMatrix4(this.#glass.matrix);
    uniforms.eye!.value.copy(eye);
    uniforms.bulge!.value = bulge;

    this.#front.setFromNormalAndCoplanarPoint(normal, centre);
    this.#fromBehind(renderer, () => renderer.render(scene, camera));
  }

  /** Readies the shaders for the picture in the glass, in the background. */
  async compile(renderer: WebGLRenderer, scene: Scene): Promise<void> {
    await this.#fromBehind(renderer, () => renderer.compileAsync(scene, this.#camera));
  }

  /** Points the renderer at the picture in the glass, leaving out whatever is behind the mirror. */
  #fromBehind<T>(renderer: WebGLRenderer, act: () => T): T {
    renderer.clippingPlanes = [this.#front];
    renderer.setRenderTarget(this.#picture);
    const result = act();
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = [];
    return result;
  }
}
