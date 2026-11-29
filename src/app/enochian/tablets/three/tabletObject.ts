/**
 * A tablet's pyramids as a three.js object (plans 101 and 102): one
 * merged mesh from `pyramidGeometry`, its marks painted from the sheet by
 * one patched `MeshStandardMaterial` with a satin finish, a card's grain
 * and a crease under each flat top; a key and a fill light fixed to the
 * tablet; a plinth under it and a soft shadow under that, in three draw
 * calls. It is built in tablet-local axes (`pyramidGeometry.ts`), so
 * that it can be placed by a transform, and knows nothing of the page.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  type ColorRepresentation,
  DataTexture,
  DirectionalLight,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  type Ray,
  type Texture,
} from "three";
import type { GroundArea } from "@/three/orbit";
import {
  CONTACT_SHADOW,
  CREASE,
  FILL_LIGHT,
  GRAIN,
  KEY_LIGHT,
  type LookLight,
  PLINTH,
} from "./look";
import {
  MARKS_SHEET_ENOCHIAN_LAYER,
  MARKS_SHEET_FLIP_Y,
  MARKS_SHEET_MAX_CELL_PX,
  MARKS_SHEET_SVG,
} from "./marksSheet.generated";
import type { MarksSheet, Tablet3DModel } from "./model";
import {
  type PickedSquare,
  PYRAMID_HEIGHT,
  pickSquare,
  pyramidGeometry,
  type Vec3,
} from "./pyramidGeometry";

/**
 * How much darker a side is at its foot than at its top, where pyramids
 * meet: Gadi's choice from stage 3's frames (27 November 2026), without
 * lines along the ridges.
 */
export const VALLEYS = 0.35;

/** The plinth's margin round the tablet, in squares. */
const MARGIN = 0.15;

export interface TabletObject {
  readonly object: Group;
  /** The tablet's and its plinth's corners, to fit a camera to. */
  readonly bounds: readonly Vec3[];
  /**
   * The rectangle through its outermost squares' centres, on the ground:
   * where a zoom may take the point looked at (plan 105).
   */
  readonly area: GroundArea;
  /** The square a ray in the object's parent's space meets first. */
  pick(ray: Ray): PickedSquare | null;
  /**
   * Each pyramid's tint (`squareTints`), in place; whether it changed, so
   * that only a change is drawn.
   */
  setTints(tints: Float32Array): boolean;
  /** The plinth's colour, the theme's. */
  setGround(colour: ColorRepresentation): void;
  dispose(): void;
}

/** A sheet cell's pixels for a pixel density: 128 to the sheet's limit. */
export const sheetCellPixels = (pixelRatio: number) =>
  Math.round(Math.min(MARKS_SHEET_MAX_CELL_PX, Math.max(128, 93 * pixelRatio)));

/**
 * The outlined sheet, its tops' letters in Latin or, with `enochian`, in
 * the Enochian font: the layer that redraws their cells goes in last.
 */
export const marksSheetSvg = (enochian: boolean) =>
  enochian
    ? MARKS_SHEET_SVG.replace(
        /<\/svg>\s*$/,
        () => `${MARKS_SHEET_ENOCHIAN_LAYER}</svg>`,
      )
    : MARKS_SHEET_SVG;

/** The outlined sheet rasterised at `cell` pixels a cell. */
export async function rasteriseSheet(
  svg: string,
  sheet: MarksSheet,
  cell: number,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = sheet.columns * cell;
  canvas.height = sheet.rows * cell;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas for the mark sheet");
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    // Its load, not decode(), which some WebKit rejects for an SVG.
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const each = new Image();
      each.onload = () => resolve(each);
      each.onerror = () => reject(new Error("The mark sheet did not load"));
      each.src = url;
    });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
  return canvas;
}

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
float grainCycle = length(fwidth(vObjectPosition)) * grain.x;
vec3 grainAt = vObjectPosition * grain.x;
float grainH = (grainNoise(grainAt) - 0.5) * 0.75
    * (1.0 - smoothstep(0.2, 0.5, grainCycle))
  + (grainNoise(grainAt * 2.13 + 7.1) - 0.5) * 0.35
    * (1.0 - smoothstep(0.2, 0.5, grainCycle * 2.13));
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

/** How the sheet's texture is sampled; `anisotropy` the most asked for. */
export const SHEET_TEXTURE = {
  colorSpace: NoColorSpace,
  flipY: MARKS_SHEET_FLIP_Y,
  minFilter: LinearMipmapLinearFilter,
  anisotropy: 8,
} as const;

/** The marks' mip bias: sharper than the mipmap would choose, for the far rows. */
export const MARK_BIAS = -0.75;

/**
 * The rasterised sheet as a texture, filtered at up to the GPU's
 * `anisotropy`: made once for the view, shared by every tablet drawn in
 * it, and disposed of by the view, not by a tablet.
 */
export const sheetTexture = (image: HTMLCanvasElement, anisotropy: number) =>
  Object.assign(new CanvasTexture(image), {
    ...SHEET_TEXTURE,
    anisotropy: Math.min(SHEET_TEXTURE.anisotropy, anisotropy),
  });

/** `source` with its one `anchor` replaced; three moving it is an error. */
function patch(source: string, anchor: string, text: string) {
  const parts = source.split(anchor);
  if (parts.length !== 2)
    throw new Error(`tablet3d: the shader has ${parts.length - 1} ${anchor}`);
  return parts.join(text);
}

/**
 * A tablet's `bounds` and `area`, from its squares across and down: also
 * for the box's ratio, which its test derives from the fit.
 */
export function tabletExtent(columns: number, rows: number) {
  const [x, z] = [columns / 2 + MARGIN, rows / 2 + MARGIN];
  const bounds = [-x, x].flatMap((cx) =>
    [-z, z].flatMap((cz) =>
      [-PLINTH.depth, PYRAMID_HEIGHT].map((cy): Vec3 => [cx, cy, cz]),
    ),
  );
  const [across, down] = [(columns - 1) / 2, (rows - 1) / 2];
  const area: GroundArea = { x: [-across, across], z: [-down, down] };
  return { bounds, area };
}

/** The tablet's object, its marks painted from `texture` (`sheetTexture`). */
export function tabletObject(
  model: Tablet3DModel,
  sheet: MarksSheet,
  texture: Texture,
  { ground = "#8f8a80" }: { ground?: ColorRepresentation } = {},
): TabletObject {
  const arrays = pyramidGeometry(model, sheet);
  const geometry = new BufferGeometry();
  const attributes = {
    position: [arrays.positions, 3],
    normal: [arrays.normals, 3],
    color: [arrays.colours, 3],
    markUv: [arrays.uvs, 2],
    markCell: [arrays.cells, 4],
    markInk: [arrays.inks, 3],
    markOutline: [arrays.outlines, 3],
    markValley: [arrays.valleys, 1],
    markTint: [new Float32Array(arrays.squares.length * 4), 4],
  } as const;
  for (const [name, [array, size]] of Object.entries(attributes))
    geometry.setAttribute(name, new BufferAttribute(array, size));
  geometry.setIndex(new BufferAttribute(arrays.index, 1));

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
    shader.fragmentShader = [
      ["#include <common>", FRAGMENT],
      ["#include <color_fragment>", FRAGMENT_MAIN],
      ["#include <roughnessmap_fragment>", FRAGMENT_ROUGHNESS],
      ["#include <normal_fragment_maps>", FRAGMENT_NORMAL],
      ["#include <colorspace_fragment>", FRAGMENT_CREASE],
    ].reduce(
      (source, [anchor, text]) => patch(source, anchor, text),
      shader.fragmentShader,
    );
  };
  material.customProgramCacheKey = () => "tablet3d-marks-v4";

  const [width, depth] = [model.columns + 2 * MARGIN, model.rows + 2 * MARGIN];
  const plinthGeometry = plinth(width, depth);
  const plinthMaterial = new MeshStandardMaterial({
    color: ground,
    roughness: 0.9,
  });
  const plinthMesh = new Mesh(plinthGeometry, plinthMaterial);
  // Just under the pyramids' bases, which have no faces of their own.
  plinthMesh.position.y = -1e-3;

  // Transparent, so drawn after the plinth, which hides the part under
  // it by depth; writing none, it only darkens the box's background.
  const { opacity, spread } = CONTACT_SHADOW;
  const shadowGeometry = new PlaneGeometry(
    width + 2 * spread,
    depth + 2 * spread,
  ).rotateX(-Math.PI / 2);
  const shadowMaterial = new MeshBasicMaterial({
    color: 0x000000,
    map: contactShadow(width, depth),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const shadow = new Mesh(shadowGeometry, shadowMaterial);
  shadow.position.y = -PLINTH.depth - 2e-3;

  // Both fixed to the tablet, so that turning the view never changes
  // which faces are lit.
  const [key, fill] = [KEY_LIGHT, FILL_LIGHT].map(directional);
  const object = new Group();
  object.add(new Mesh(geometry, material), plinthMesh, shadow);
  object.add(key, key.target, fill, fill.target);

  const toLocal = new Matrix4();
  return {
    object,
    ...tabletExtent(model.columns, model.rows),
    // The plinth and the shadow are not the tablet's: nothing picks them.
    pick(ray) {
      object.updateMatrix();
      const local = ray
        .clone()
        .applyMatrix4(toLocal.copy(object.matrix).invert());
      return pickSquare(
        model,
        local.origin.toArray(),
        local.direction.toArray(),
      );
    },
    setTints(tints) {
      const { array } = geometry.attributes.markTint;
      let changed = false;
      arrays.squares.forEach((square, vertex) => {
        for (let at = 0; at < 4; at += 1)
          if (array[vertex * 4 + at] !== tints[square * 4 + at]) {
            array[vertex * 4 + at] = tints[square * 4 + at];
            changed = true;
          }
      });
      if (changed) geometry.attributes.markTint.needsUpdate = true;
      return changed;
    },
    setGround: (colour) => plinthMaterial.color.set(colour),
    dispose() {
      shadowMaterial.map?.dispose();
      for (const each of [
        geometry,
        material,
        plinthGeometry,
        plinthMaterial,
        shadowGeometry,
        shadowMaterial,
      ])
        each.dispose();
    },
  };
}

/** A white light from a direction fixed to the tablet. */
function directional({ elevation, azimuth, intensity }: LookLight) {
  const light = new DirectionalLight(0xffffff, intensity);
  const degree = Math.PI / 180;
  light.position.setFromSphericalCoords(
    1,
    (90 - elevation) * degree,
    azimuth * degree,
  );
  return light;
}

/**
 * The plinth: a slab `width` by `depth` (`PLINTH`), its top at y = 0 and
 * its top edges chamfered, flat-shaded and without a bottom, which the
 * orbit never shows.
 */
function plinth(width: number, depth: number) {
  const [x, z, c] = [width / 2, depth / 2, PLINTH.chamfer];
  const ring = (inset: number, y: number) => [
    [-x + inset, y, z - inset],
    [x - inset, y, z - inset],
    [x - inset, y, -z + inset],
    [-x + inset, y, -z + inset],
  ];
  const [top, edge, foot] = [ring(c, 0), ring(0, -c), ring(0, -PLINTH.depth)];
  // Each quad counter-clockwise from outside, as two triangles.
  const positions = [
    top,
    ...[0, 1, 2, 3].flatMap((i) => {
      const j = (i + 1) % 4;
      return [
        [edge[i], edge[j], top[j], top[i]],
        [foot[i], foot[j], edge[j], edge[i]],
      ];
    }),
  ].flatMap(([a, b, cc, d]) => [a, b, cc, a, cc, d].flat());
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The contact shadow's alpha over its plane, made once: zero far out,
 * rising as the cube of the nearness to a rectangle a little inside the
 * plinth's.
 */
function contactShadow(width: number, depth: number) {
  const size = 256;
  const { spread } = CONTACT_SHADOW;
  const span = [width + 2 * spread, depth + 2 * spread];
  const half = [width / 2, depth / 2];
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j += 1)
    for (let i = 0; i < size; i += 1) {
      const [dx, dz] = [i, j].map((at, axis) =>
        Math.max(
          0,
          Math.abs(((at + 0.5) / size - 0.5) * span[axis]) -
            half[axis] +
            spread / 4,
        ),
      );
      const t = Math.min(1, Math.hypot(dx, dz) / (spread * 1.25));
      data[(j * size + i) * 4 + 3] = Math.round(255 * (1 - t) ** 3);
    }
  return Object.assign(new DataTexture(data, size, size), {
    magFilter: LinearFilter,
    minFilter: LinearMipmapLinearFilter,
    generateMipmaps: true,
    needsUpdate: true,
  });
}
