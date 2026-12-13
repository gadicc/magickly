/**
 * What decides a still's picture, as values, and its SHA-256 (plan 104,
 * design 7): the home view and the camera the fit gives at the capture
 * size, the look's constants, the renderer's settings and the shader's
 * GLSL, the box's shape and colours, the capture's settings and the
 * page's start, the mark sheet, the tablet's data and its geometry, the
 * tablet's object as three serialises it (materials, lights, plinth and
 * shadow), and three's version. Values, not source files, as
 * `marksSheet.test.ts` regenerates rather than hashes: an edit that
 * changes nothing here changes no fingerprint. Chromium's own version is
 * left out; a browser update may move a few pixels and fails nothing.
 *
 * Pure Node: read by `stills.test.ts` and by the `tablet-stills` shot,
 * which records the fingerprint beside each still. Never imported by the
 * app, so it reaches no bundle.
 */
import { createHash } from "node:crypto";
import { tabletPyramids } from "magick-data/enochian/tabletPyramids";
import enochianTablets, {
  type TabletView,
  tabletVersion,
} from "magick-data/enochian/tablets";
import { PerspectiveCamera, REVISION, Texture } from "three";
import { PAGE_BACKGROUND } from "@/colorScheme";
import { orbit } from "@/three/orbit";
import {
  MAX_PIXEL_RATIO,
  OUTPUT_COLOR_SPACE,
  RENDERER_OPTIONS,
  TONE_MAPPING,
} from "@/three/viewer";
import { tablet3DRatio, VIEW3D_BOX } from "@/ui/view3d/view3dBox";
import { pyramidSides } from "../pyramidSides";
import { PYRAMIDS_START } from "../pyramidsStart";
import type { TabletPageId } from "../tabletPages";
import * as look from "../three/look";
import {
  MARKS_SHEET,
  MARKS_SHEET_ENOCHIAN_LAYER,
  MARKS_SHEET_SVG,
} from "../three/marksSheet.generated";
import { tabletModel } from "../three/model";
import { pyramidGeometry } from "../three/pyramidGeometry";
import * as object from "../three/tabletObject";
import { STILL_CAPTURE, type StillTheme } from "./stills";

const sha256 = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

/**
 * Typed arrays as plain numbers, so that JSON keeps them, and every
 * number to a billionth, so that a last bit of floating point (another
 * Node's `Math.cos`) moves no fingerprint, and no sign of a zero.
 */
const plain = (_key: string, value: unknown): unknown =>
  ArrayBuffer.isView(value)
    ? Array.from(value as Float32Array)
    : typeof value === "number" && !Number.isInteger(value)
      ? Math.round(value * 1e9) / 1e9 || 0
      : value;

const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

/** The Golden Dawn's version of a tablet, the only one with pyramids. */
export function stillView(tablet: TabletPageId): TabletView {
  const view = tabletVersion(enochianTablets[tablet], "gd");
  if (!view) throw new Error(`No Golden Dawn ${tablet} tablet`);
  return view;
}

/** The capture's box, in CSS pixels: its width, and its tablet's ratio's height. */
export function stillBox(tablet: TabletPageId) {
  const width = STILL_CAPTURE.box;
  return { width, height: width / tablet3DRatio(tablet === "union") };
}

/**
 * The camera at home in the capture's box, from the page's own fit
 * (`orbit`), on an element that only reports the box's size: the orbit
 * listens for nothing here, and in Node it is given an empty window.
 */
function homeCamera(tablet: TabletPageId) {
  const { width, height } = stillBox(tablet);
  const view = stillView(tablet);
  const model = tabletModel(
    view,
    pyramidSides(view),
    MARKS_SHEET,
    PYRAMIDS_START,
  );
  const { bounds, area } = object.tabletExtent(model.columns, model.rows);
  const { fov, near, far } = look.CAMERA;
  const camera = new PerspectiveCamera(fov, width / height, near, far);
  const element = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    addEventListener() {},
    removeEventListener() {},
    style: {},
    dataset: {},
  } as unknown as HTMLElement;
  const global = globalThis as { window?: object };
  const bare = global.window === undefined;
  if (bare) global.window = {};
  try {
    // As `Tablet3D` makes it: a square is the detail.
    const controls = orbit(element, camera, {
      home: look.HOME_VIEW,
      bounds,
      area,
      detail: 1,
      changed() {},
    });
    const home = {
      position: camera.position.toArray(),
      target: controls.target.toArray(),
      fov: camera.fov,
      near: camera.near,
      far: camera.far,
    };
    controls.dispose();
    return home;
  } finally {
    if (bare) delete global.window;
  }
}

/** Everything a still's fingerprint is the hash of, for a test to read. */
export function stillInputs(tablet: TabletPageId, theme: StillTheme) {
  const view = stillView(tablet);
  // As the pages build it, from the sides worked out ahead (plan 108); the
  // rules' own output is hashed below, with the view.
  const model = tabletModel(
    view,
    pyramidSides(view),
    MARKS_SHEET,
    PYRAMIDS_START,
  );
  const built = object.tabletObject(model, MARKS_SHEET, new Texture(), {
    ground: look.GROUND[theme],
  });
  // Three names each part by a random UUID: numbered here as they come.
  const uuids = new Map<string, string>();
  const serialised = JSON.stringify(built.object.toJSON(), (key, value) =>
    typeof value === "string" && UUID.test(value)
      ? (uuids.get(value) ??
        (uuids.set(value, `#${uuids.size}`), uuids.get(value)))
      : plain(key, value),
  );
  built.dispose();
  return {
    camera: homeCamera(tablet),
    // By name: a module's exports come in no fixed order under Vitest.
    look: {
      ...Object.fromEntries(
        Object.entries(look).sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
      ground: look.GROUND[theme],
    },
    valleys: object.VALLEYS,
    renderer: {
      toneMapping: TONE_MAPPING,
      outputColorSpace: OUTPUT_COLOR_SPACE,
      exposure: look.EXPOSURE,
      maxPixelRatio: MAX_PIXEL_RATIO,
      options: RENDERER_OPTIONS,
      sheetCell: object.sheetCellPixels(
        Math.min(STILL_CAPTURE.density, MAX_PIXEL_RATIO),
      ),
      sheetTexture: object.SHEET_TEXTURE,
      markBias: object.MARK_BIAS,
    },
    shader: [
      object.VERTEX,
      object.VERTEX_MAIN,
      object.FRAGMENT,
      object.FRAGMENT_MAIN,
      object.FRAGMENT_ROUGHNESS,
      object.FRAGMENT_NORMAL,
      object.FRAGMENT_CREASE,
    ],
    box: {
      ratio: tablet3DRatio(tablet === "union"),
      background: VIEW3D_BOX[theme],
      radius: VIEW3D_BOX.radius,
      // Behind the box's rounded corners.
      page: PAGE_BACKGROUND[theme],
    },
    capture: { ...STILL_CAPTURE, theme },
    start: { ...PYRAMIDS_START, highlights: "none" },
    sheet: sha256(
      JSON.stringify([
        MARKS_SHEET,
        MARKS_SHEET_SVG,
        MARKS_SHEET_ENOCHIAN_LAYER,
      ]),
    ),
    tablet: sha256(JSON.stringify([view, tabletPyramids(view)])),
    geometry: sha256(
      JSON.stringify(pyramidGeometry(model, MARKS_SHEET), plain),
    ),
    object: sha256(serialised),
    three: REVISION,
  };
}

/** A still's fingerprint: the SHA-256 of `stillInputs` as JSON. */
export const stillFingerprint = (tablet: TabletPageId, theme: StillTheme) =>
  sha256(JSON.stringify(stillInputs(tablet, theme), plain));
