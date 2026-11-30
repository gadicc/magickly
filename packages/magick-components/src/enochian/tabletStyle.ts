/**
 * The tablet's colours and the pyramids' proportions, alone (plan 107 in
 * the repository): constants only, with no drawing and no data, so that a
 * page or a 3D view that paints a tablet its own way can share them
 * without loading the drawing. `enochian/Tablet` exports the same values.
 */

/** The highlights' ink: a chosen name's outline, flag and numbers. */
export const HIGHLIGHT_INK = "#4a0072";
/** A previewed name's ring, and the selected square's outline. */
export const HIGHLIGHT_RING = "#c0f";
/** The outlined squares' outline. */
export const HIGHLIGHT_OUTLINE = "#e0f";

/**
 * The flat top's side as a share of a square's, by default: half, which
 * keeps the letter legible on a phone (plan 095, decision 4, Gadi's choice
 * of 23 November 2026). No source gives a size; the Equinox's plates draw
 * the top about a quarter of the square, to leave the sides room for
 * their symbols, which this drawing does not carry.
 */
export const PYRAMID_TOP = 0.5;

/**
 * The flat top's share of a square by default when the sides carry their
 * symbols (`pyramidSymbols`): a third, which leaves the sides room for
 * them and the letter still legible (Gadi's choice of 24 November 2026,
 * plan 095's follow-up "Symbols on the sides").
 */
export const PYRAMID_TOP_SYMBOLS = 1 / 3;

/**
 * Each side's colour by its element (Regardie, The Golden Dawn, vol. 4
 * (1940), p.294): Fire red, Water blue, Air yellow, Earth black, Spirit
 * white; `none` is a Calvary square's fourth side, which carries its
 * Sephirah and no element, painted white (p.296).
 */
export const PYRAMID_COLOURS = Object.freeze({
  fire: "#ff3333",
  water: "#5599ff",
  air: "#fff100",
  earth: "#000000",
  spirit: "#ffffff",
  none: "#ffffff",
});
