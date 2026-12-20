import { MeshStandardMaterial, type Texture } from "three";
import { CREASE, GRAIN } from "./look";
/**
 * How much darker a side is at its foot than at its top, where pyramids
 * meet: Gadi's choice from stage 3's frames (27 November 2026), without
 * lines along the ridges.
 */
export const VALLEYS = 0.35;

// Each mark's coverage is sampled before the cell masks it, outside any
// branch, so that the mipmap's derivatives stay whole. Red is the ink's
// coverage and green the outline's (`marksSheet.generated.ts`). The
// object's own position and normal carry the grain, so that it does not
// swim as the view turns, and tell the sides from the flat tops.
export const VERTEX = `#include <common>
attribute vec2 markUv;
attribute vec4 markCell;
attribute vec3 markInk;
attribute vec3 markOutline;
attribute float markValley;
attribute vec4 markTint;
varying vec2 vMarkUv;
varying vec4 vMarkCell;
varying vec3 vMarkInk;
varying vec3 vMarkOutline;
varying float vMarkValley;
varying vec4 vMarkTint;
varying vec3 vObjectPosition;
varying vec3 vObjectNormal;`;
export const VERTEX_MAIN = `#include <begin_vertex>
vMarkUv = markUv; vMarkCell = markCell; vMarkInk = markInk;
vMarkOutline = markOutline; vMarkValley = markValley; vMarkTint = markTint;
vObjectPosition = position; vObjectNormal = normal;`;
// The grain is value noise: a hash at a lattice's corners, smoothly
// blended between them.
export const FRAGMENT = VERTEX.replace(/attribute [^\n]*\n/g, "").concat(`
uniform sampler2D markSheet;
uniform float markBias;
uniform float markValleys;
uniform vec4 grain;
uniform vec2 crease;
float grainHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1) * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float grainNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grainHash(i), grainHash(i + vec3(1, 0, 0)), f.x),
                 mix(grainHash(i + vec3(0, 1, 0)), grainHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(grainHash(i + vec3(0, 0, 1)), grainHash(i + vec3(1, 0, 1)), f.x),
                 mix(grainHash(i + vec3(0, 1, 1)), grainHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`);
// The grain in two octaves, at `grain.x` and 2.13 times it (10 and 21.3
// cycles a square), each faded out as its cycle nears a pixel,
// so that the far rows never alias or shimmer. The crease rises with the
// square of the way up a side over its top share. Both are kept off the
// marks' ink and outline, which stay crisp (plan 102, invariant 6).
const PAPER = `float grainCycle = length(fwidth(vObjectPosition)) * grain.x;
vec3 grainAt = vObjectPosition * grain.x;
float grainH = (grainNoise(grainAt) - 0.5) * 0.75
    * (1.0 - smoothstep(0.2, 0.5, grainCycle))
  + (grainNoise(grainAt * 2.13 + 7.1) - 0.5) * 0.35
    * (1.0 - smoothstep(0.2, 0.5, grainCycle * 2.13));`;
export const FRAGMENT_MAIN = `#include <color_fragment>
vec2 cover = texture(markSheet, vMarkUv, markBias).rg;
vec4 box = vMarkCell;
cover *= step(0.0, box.x) * step(box.x, vMarkUv.x) * step(vMarkUv.x, box.z)
  * step(box.y, vMarkUv.y) * step(vMarkUv.y, box.w);
diffuseColor.rgb = diffuseColor.rgb * (1.0 - cover.r - cover.g)
  + vMarkInk * cover.r + vMarkOutline * cover.g;
diffuseColor.rgb = mix(diffuseColor.rgb, vMarkTint.rgb, vMarkTint.a);
float foot = 1.0 - vMarkValley;
diffuseColor.rgb *= 1.0 - markValleys * foot * foot;
${PAPER}
float unmarked = 1.0 - clamp(cover.r + cover.g, 0.0, 1.0);
diffuseColor.rgb *= 1.0 + grain.w * grainH * unmarked * 2.0;
float creaseUp = clamp((vMarkValley - 1.0 + crease.x) / crease.x, 0.0, 1.0);
float creaseDark = crease.y * step(vObjectNormal.y, 0.99) * creaseUp * creaseUp
  * unmarked;`;
export const FRAGMENT_ROUGHNESS = `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + grain.y * grainH * unmarked * 2.0, 0.05, 1.0);`;
// A bump from the height's screen derivatives (Mikkelsen's), the height
// unmasked so that a mark's edge raises no ridge.
export const FRAGMENT_NORMAL = `#include <normal_fragment_maps>
{
  vec3 sigmaX = dFdx(-vViewPosition);
  vec3 sigmaY = dFdy(-vViewPosition);
  vec3 r1 = cross(sigmaY, normal);
  vec3 r2 = cross(normal, sigmaX);
  float det = dot(sigmaX, r1);
  float h = grainH * grain.z;
  vec3 slope = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  normal = normalize(abs(det) * normal - slope * unmarked);
}`;
// On the displayed colour, after tone mapping: Neutral clips white, and
// before it the crease vanished on white sides.
export const FRAGMENT_CREASE = `#include <colorspace_fragment>
gl_FragColor.rgb *= 1.0 - creaseDark;`;

/** The marks' mip bias: sharper than the mipmap would choose, for the far rows. */
export const MARK_BIAS = -0.75;

/** `source` with its one `anchor` replaced; three moving it is an error. */
function patch(source: string, anchor: string, text: string) {
  const parts = source.split(anchor);
  if (parts.length !== 2)
    throw new Error(`tablet3d: the shader has ${parts.length - 1} ${anchor}`);
  return parts.join(text);
}

/** Shared by the dedicated tablet viewer and the walkable field. */
export function markedMaterial(texture: Texture, field = false) {
  const uniforms = {
    markSheet: { value: texture },
    markBias: { value: MARK_BIAS },
    markValleys: { value: VALLEYS },
    grain: {
      value: [GRAIN.scale, GRAIN.roughness, GRAIN.normal, GRAIN.albedo],
    },
    crease: { value: [CREASE.width, CREASE.strength] },
  };
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0.05,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patch(
      patch(shader.vertexShader, "#include <common>", VERTEX),
      "#include <begin_vertex>",
      VERTEX_MAIN,
    );
    const colour = field
      ? FRAGMENT_MAIN.replace(PAPER, "const float grainH = 0.;")
      : FRAGMENT_MAIN;
    const normal = "#include <normal_fragment_maps>";
    shader.fragmentShader = [
      ["#include <common>", FRAGMENT],
      ["#include <color_fragment>", colour],
      ["#include <roughnessmap_fragment>", FRAGMENT_ROUGHNESS],
      [normal, field ? normal : FRAGMENT_NORMAL],
      ["#include <colorspace_fragment>", FRAGMENT_CREASE],
    ].reduce(
      (source, [anchor, text]) => patch(source, anchor, text),
      shader.fragmentShader,
    );
  };
  material.customProgramCacheKey = () =>
    field ? "field" : "tablet3d-marks-v4";

  return material;
}
