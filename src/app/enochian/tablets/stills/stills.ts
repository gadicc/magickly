/**
 * The 3D view's stills (plan 104, design 7): one picture of each tablet
 * at the pyramids page's home view in the light theme, and Fire's in the
 * dark too, captured from the real page by the `tablet-stills` shot
 * (`scripts/docs-screenshots/capture.mts`), committed here with
 * `stills.json`. Each is served under its own tablet's page by the
 * tablets' file route; the pyramids page shows one as its poster until
 * the view is drawn, and each tablet's page its own in its figure.
 *
 * `stills.json` records, for each file, its pixels and bytes, the
 * Chromium that drew it, and a fingerprint of what decides the picture
 * (`fingerprint.ts`), which `stills.test.ts` recomputes, so a change to
 * the view, the tablet's data or the capture fails until the stills are
 * captured again. Server-safe and free of three.js; not under `three/`,
 * whose modules the build keeps off every first load, nor `public/`,
 * which the service worker precaches whole.
 */
import {
  TABLET_FILE_BASE,
  TABLET_PAGE_IDS,
  type TabletPageId,
  tabletPath,
} from "../tabletPages";
import list from "./stills.json";

/** The light theme, every tablet's; the dark, Fire's only. */
export type StillTheme = "light" | "dark";

/** One still as `stills.json` records it. */
export interface Still {
  tablet: TabletPageId;
  theme: StillTheme;
  /** Its file here, and its name under its tablet's page. */
  file: string;
  width: number;
  height: number;
  bytes: number;
  /** The file's SHA-256, its ETag. */
  sha256: string;
  /** `stillFingerprint` when it was captured. */
  fingerprint: string;
  /** The browser that drew it: recorded, not fingerprinted. */
  chromium: string;
}

/** A still with the path it is served at. */
export type ServedStill = Still & { path: string };

/**
 * How the stills are captured: the box's width in CSS pixels (its height
 * is the tablet's ratio's), the pixel density, and sharp's WebP options.
 */
export const STILL_CAPTURE: Readonly<{
  box: number;
  density: number;
  webp: Readonly<{ quality: number; effort: number }>;
}> = list.capture;

/**
 * How the pyramids page draws the view (`PyramidsView`), as it opens:
 * with no square chosen, so none tinted.
 */
export const PYRAMIDS_START = Object.freeze({
  /** Letters as the tablet has them, none mirrored. */
  mirrorReversed: false,
  /** The tops in Latin letters. */
  enochian: false,
});

/** The stills there should be: each tablet's light one, then Fire's dark. */
export const STILL_SHOTS: readonly {
  tablet: TabletPageId;
  theme: StillTheme;
}[] = [
  ...TABLET_PAGE_IDS.map((tablet) => ({ tablet, theme: "light" as const })),
  { tablet: "fire", theme: "dark" },
];

/** A still's file name: `enochian-fire-tablet-pyramids-3d.webp`. */
export const stillName = (tablet: TabletPageId, theme: StillTheme) =>
  `${TABLET_FILE_BASE[tablet]}-pyramids-3d${theme === "dark" ? "-dark" : ""}.webp`;

/** The committed stills, each with its path under its tablet's page. */
export const STILLS: readonly ServedStill[] = (list.stills as Still[]).map(
  (still) => ({ ...still, path: `${tabletPath(still.tablet)}/${still.file}` }),
);

/** A tablet's still in a theme, if it has been captured. */
export const stillOf = (
  tablet: TabletPageId,
  theme: StillTheme = "light",
): ServedStill | undefined =>
  STILLS.find((still) => still.tablet === tablet && still.theme === theme);

/** Where the files are, from the repository's root. */
export const STILLS_DIR = "src/app/enochian/tablets/stills";
