import type { MeshStandardMaterial } from 'three';

interface Paint {
  /**
   * GLSL that may change diffuseColor, roughnessFactor, metalnessFactor and totalEmissiveRadiance.
   * It can read `at` (position on the object, in metres) and `facing` (the way the surface points).
   */
  code: string;
  /** Names of extra vec3 vertex attributes to pass through. */
  attributes?: string[];
}

const HELPERS = /* glsl */ `
  // How much a distance changes over one pixel. Never more than the pixel itself covers, so that a
  // shape which is cut off somewhere does not leave a line there.
  float perPixel(float d) { return clamp(fwidth(d), 1e-5, max(length(fwidth(v_at)), 1e-5)); }
  // 1 inside a shape (distance below 0), 0 outside, with a clean edge at any size.
  float fill(float d) { return clamp(.5 - d / perPixel(d), 0., 1.); }
  // A line of the given half width that fades out, rather than flickers, when far away.
  float stroke(float d, float halfWidth) {
    float w = perPixel(d);
    return clamp((halfWidth - abs(d)) / w + .5, 0., 1.) * min(1., 2. * halfWidth / w);
  }
  // The larger of two distances, with the corner rounded off.
  float roundMax(float a, float b, float r) {
    float h = max(r - abs(a - b), 0.) / r;
    return max(a, b) + h * h * r * .25;
  }
  float speckle(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
  float mottle(vec2 p) {
    vec2 f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(speckle(p), speckle(p + vec2(1, 0)), f.x), mix(speckle(p + vec2(0, 1)), speckle(p + 1.), f.x), f.y);
  }
`;

/** Lets a material draw detail on itself from its own shape, sharp at any distance and without textures. */
export function paint<M extends MeshStandardMaterial>(material: M, { code, attributes = [] }: Paint): M {
  const passed = attributes.map((name) => `varying vec3 v_${name};`).join('\n');
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 v_at; varying vec3 v_facing;\n${passed}\n` +
          attributes.map((name) => `attribute vec3 ${name};`).join('\n'),
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nv_at = position; v_facing = normal;\n` +
          attributes.map((name) => `v_${name} = ${name};`).join('\n'),
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 v_at; varying vec3 v_facing;\n${passed}\n${HELPERS}`)
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>\n{ vec3 at = v_at; vec3 facing = normalize(v_facing);\n${code}\n}`,
      );
  };
  material.customProgramCacheKey = () => code;
  return material;
}
