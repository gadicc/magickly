/**
 * How the pyramids page draws the view (`PyramidsView`, plan 104), as it
 * opens: with no square chosen, so none tinted. Its own module, so the
 * page's first load takes these two values and not the stills' list;
 * the stills' fingerprint reads them too.
 */
export const PYRAMIDS_START = Object.freeze({
  /** Letters as the tablet has them, none mirrored. */
  mirrorReversed: false,
  /** The tops in Latin letters. */
  enochian: false,
});
