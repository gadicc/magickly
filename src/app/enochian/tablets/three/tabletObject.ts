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
  Float32BufferAttribute,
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
import * as look from "./look";
import { markedMaterial } from "./markedMaterial";

export * from "./markedMaterial";

import * as marks from "./marksSheet.generated";
import type { MarksSheet, Tablet3DModel } from "./model";
import {
  type PickedSquare,
  PYRAMID_HEIGHT,
  pickSquare,
  pyramidGeometry,
  type Vec3,
} from "./pyramidGeometry";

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
  Math.round(
    Math.min(marks.MARKS_SHEET_MAX_CELL_PX, Math.max(128, 93 * pixelRatio)),
  );

/**
 * The outlined sheet, its tops' letters in Latin or, with `enochian`, in
 * the Enochian font: the layer that redraws their cells goes in last.
 */
export const marksSheetSvg = (enochian: boolean) =>
  enochian
    ? marks.MARKS_SHEET_SVG.replace(
        /<\/svg>\s*$/,
        () => `${marks.MARKS_SHEET_ENOCHIAN_LAYER}</svg>`,
      )
    : marks.MARKS_SHEET_SVG;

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

/** How the sheet's texture is sampled; `anisotropy` the most asked for. */
export const SHEET_TEXTURE = {
  colorSpace: NoColorSpace,
  flipY: marks.MARKS_SHEET_FLIP_Y,
  minFilter: LinearMipmapLinearFilter,
  anisotropy: 8,
} as const;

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

/**
 * A tablet's `bounds` and `area`, from its squares across and down: also
 * for the box's ratio, which its test derives from the fit.
 */
export function tabletExtent(columns: number, rows: number) {
  const [x, z] = [columns / 2 + MARGIN, rows / 2 + MARGIN];
  const bounds = [-x, x].flatMap((cx) =>
    [-z, z].flatMap((cz) =>
      [-look.PLINTH.depth, PYRAMID_HEIGHT].map((cy): Vec3 => [cx, cy, cz]),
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

  const material = markedMaterial(texture);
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
  const { opacity, spread } = look.CONTACT_SHADOW;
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
  shadow.position.y = -look.PLINTH.depth - 2e-3;

  // Both fixed to the tablet, so that turning the view never changes
  // which faces are lit.
  const [key, fill] = [look.KEY_LIGHT, look.FILL_LIGHT].map(directional);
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
function directional({ elevation, azimuth, intensity }: look.LookLight) {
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
 * The plinth: a slab `width` by `depth` (`look.PLINTH`), its top at y = 0 and
 * its top edges chamfered, flat-shaded and without a bottom, which the
 * orbit never shows.
 */
function plinth(width: number, depth: number) {
  const [x, z, c] = [width / 2, depth / 2, look.PLINTH.chamfer];
  const ring = (inset: number, y: number) => [
    [-x + inset, y, z - inset],
    [x - inset, y, z - inset],
    [x - inset, y, -z + inset],
    [-x + inset, y, -z + inset],
  ];
  const top = ring(c, 0);
  const edge = ring(0, -c);
  const foot = ring(0, -look.PLINTH.depth);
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
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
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
  const { spread } = look.CONTACT_SHADOW;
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
