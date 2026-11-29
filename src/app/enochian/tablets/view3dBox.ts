/**
 * The 3D view's box, as the page draws it round the canvas: its shape,
 * its colours and its corners. The renderer is transparent, so the box's
 * colour is in every frame, and in the stills captured from it (plan
 * 104), whose fingerprint (`stills/fingerprint.ts`) reads these values.
 * Server-safe and free of three.js, for the pages' first load.
 */
import type React from "react";

/**
 * The 3D box's width over its height: the box shape at which, from plan
 * 102's home (45° up), the fit (`orbit.ts`) on the tablet's bounds, with
 * their margin and plinth, binds both ways at once, leaving the fit's
 * margin all round and no band above and below (plan 105, design 3).
 * About 1.67 for a Watchtower's 12 by 13 squares and 2.06 for the Union's
 * 5 by 4; perspective makes the margin no simple share of the aspect, so
 * `Tablet3DLoader.test.tsx` derives both from the fit itself. The page
 * sets it as `--tablet-ratio`, which sizes the box; where the box's
 * `max-height` binds, it is wider than this and the margin still holds.
 */
export const tablet3DRatio = (union: boolean) => (union ? 2.06 : 1.67);

/** The box's background in each scheme, a warm paper and a night blue, and its corners' radius in px. */
export const VIEW3D_BOX = Object.freeze({
  light: "#f3f1ec",
  dark: "#161d29",
  radius: 8,
});

/**
 * The box's values as the custom properties `tablets.module.css` reads
 * (`.view3d`), set on each box: the inline view, the full window and the
 * boxes standing in for the view while it loads.
 */
export const view3dBoxStyle = {
  "--view3d-light": VIEW3D_BOX.light,
  "--view3d-dark": VIEW3D_BOX.dark,
  "--view3d-radius": `${VIEW3D_BOX.radius}px`,
} as React.CSSProperties;
