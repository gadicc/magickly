/**
 * The 3D tablet's look (plan 102): Gadi's choices of 28 November 2026
 * from the spike's second pass, look E with grain G3 and crease K2. The
 * plan's table is these values' source; the pyramids' height is
 * `PYRAMID_HEIGHT` and the valleys' darkening `VALLEYS`, beside the code
 * that uses them.
 */
import type { OrbitView } from "@/three/orbit";

/** A light fixed to the tablet: its direction and its strength. */
export interface LookLight {
  /** Degrees above the tablet. */
  readonly elevation: number;
  /** Degrees about the vertical, three's θ: 0 toward the near edge (+z), 90 toward the right (+x). */
  readonly azimuth: number;
  readonly intensity: number;
}

/**
 * From the front left, low enough that each pyramid has a lit and a
 * shaded side. Just above the angle (about 33°) under which the pyramids
 * would begin to shade their neighbours, so that cast shadows, which the
 * view does not draw, would add nothing (plan 102's spike).
 */
export const KEY_LIGHT: LookLight = {
  elevation: 34,
  azimuth: -60,
  intensity: 3,
};

/** From the back right, faint: the shaded sides are not black. */
export const FILL_LIGHT: LookLight = {
  elevation: 30,
  azimuth: 120,
  intensity: 0.5,
};

/** The scene's environment's strength, for the soft reflections of satin. */
export const ENVIRONMENT_INTENSITY = 0.4;

/** The renderer's exposure, under Neutral tone mapping. */
export const EXPOSURE = 1.05;

/** The camera's lens: its vertical field of view in degrees, and its first near and far planes (the fit moves them). */
export const CAMERA = { fov: 30, near: 0.1, far: 100 } as const;

/** The home view's height above the tablet, in degrees. */
export const HOME_ELEVATION = 45;

/** From the tablet's near edge, 45° up (plan 102). */
export const HOME_VIEW: Readonly<OrbitView> = Object.freeze({
  azimuth: 0,
  elevation: (HOME_ELEVATION * Math.PI) / 180,
  zoom: 1,
});

/**
 * The plinth under the tablet, in each scheme, a warm grey and a slate;
 * the box's background is the page's (`view3dBox.ts`).
 */
export const GROUND = { light: "#8f8a80", dark: "#4a5262" } as const;

/** Under the plinth, in squares: its strength and how far out it fades. */
export const CONTACT_SHADOW = { opacity: 0.35, spread: 0.6 } as const;

/** The slab under the squares, in squares: its depth and its top edges' chamfer. */
export const PLINTH = { depth: 0.3, chamfer: 0.06 } as const;

/**
 * The card's grain (G3): its coarse octave's cycles a square, and how far
 * it moves the roughness, the normal and the albedo.
 */
export const GRAIN = {
  scale: 10,
  roughness: 0.45,
  normal: 0.004,
  albedo: 0.035,
} as const;

/**
 * The crease where a side meets the flat top (K2): the share of the
 * side's height it covers, and how much it darkens the side at the top.
 */
export const CREASE = { width: 0.22, strength: 0.08 } as const;
