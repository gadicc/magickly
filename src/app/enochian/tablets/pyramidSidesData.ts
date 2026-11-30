/**
 * A tablet's pyramids' sides as plain data (plan 108): which element and
 * mark each side shows, and the inks it is painted in, worked out ahead
 * by `pyramidSides.ts` from the Golden Dawn's rules and read here without
 * them, so that the 3D view and the pyramids page's first load need
 * neither magick-data's rules nor the side symbols' code.
 *
 * Compact, since the pyramids page carries all five tablets: every square
 * of a tablet with pyramids has one, so they follow the grid's order, and
 * each side is two characters, its element's digit and its mark's place
 * in the tablet's table of marks. The inks depend on the element alone,
 * so they are one table by element.
 */
import type { TabletVersionId, TabletView } from "magick-data/enochian/tablets";

/**
 * The versions with pyramids: the Golden Dawn's three, not Dee's or
 * Raphael's, whose tables carry no elements. As magick-data's
 * `CALVARY_BARS` has them (a test holds the two together), but written
 * here, so that what reads them (the Squares links, `readSides`) takes
 * none of the pyramids' rules (plan 108, design 5).
 */
const WITH_PYRAMIDS: Readonly<Record<TabletVersionId, boolean>> = {
  gd: true,
  regardie: true,
  equinox: true,
  dee: false,
  raphael: false,
};

/** Whether a version has pyramids, and so squares to choose in the Squares tab. */
export const hasPyramids = (version: TabletVersionId) => WITH_PYRAMIDS[version];

/** A side's element, by its digit; `none` is a Calvary square's fourth side. */
export const SIDE_ELEMENTS = [
  "none",
  "fire",
  "water",
  "air",
  "earth",
  "spirit",
] as const;

/** A side's element, or `none`. */
export type SideElementOrNone = (typeof SIDE_ELEMENTS)[number];

/**
 * The digits, one character each: none that JSON escapes or that HTML
 * treats specially (`"`, `\`, `<`, `>`, `&`), nor `$`, which starts
 * React's own values in a page's payload. A Watchtower has 66 marks.
 */
export const SIDE_DIGITS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#%()*+,-./:;=?@[]^_{|}~";

/** A tablet's pyramids' sides in one version, compact. */
export interface PyramidSides {
  /** The tablet they were worked out for. */
  readonly tablet: TabletView["id"];
  /** And its version. */
  readonly version: TabletVersionId;
  /** The tablet's distinct marks, as the mark sheet's keys (`markKey`). */
  readonly marks: readonly string[];
  /** Each element's inks, `[ink, outline]`, in `SIDE_ELEMENTS`' order. */
  readonly inks: readonly (readonly [ink: string, outline: string])[];
  /**
   * Every square's sides 1 to 4 (left, top, right, bottom), row by row:
   * for each, its element's digit and its mark's. Empty for a version
   * without pyramids (Dee's and Raphael's).
   */
  readonly sides: string;
}

/** One side, read: its element, its mark's key and its inks. */
export interface PyramidSide {
  readonly element: SideElementOrNone;
  readonly mark: string;
  readonly ink: string;
  readonly outline: string;
}

/** One square's pyramid, read. */
export interface PyramidSquare {
  readonly row: number;
  readonly column: number;
  readonly sides: readonly [PyramidSide, PyramidSide, PyramidSide, PyramidSide];
}

/**
 * A tablet's pyramids, read from its sides, row by row as `tabletPyramids`
 * gives them; none for a version without pyramids. Throws on sides worked
 * out for another tablet or version (plan 108, invariant 4), or that do
 * not fit its grid.
 */
export function readSides(
  view: TabletView,
  data: PyramidSides,
): readonly PyramidSquare[] {
  if (data.tablet !== view.id || data.version !== view.version)
    throw new Error(
      `Sides of ${data.tablet} (${data.version}) for ${view.id} (${view.version})`,
    );
  const squares = view.grid.flatMap((letters, row) =>
    letters.map((_, column) => ({ row, column })),
  );
  // None only where there are none to give.
  if (data.sides === "" && (squares.length === 0 || !hasPyramids(view.version)))
    return [];
  if (data.sides.length !== squares.length * 8)
    throw new Error(`Sides of ${data.tablet} do not fit its grid`);
  if (data.inks.length !== SIDE_ELEMENTS.length)
    throw new Error(`Sides of ${data.tablet}: an ink for each element`);
  const digit = (at: number, below: number) => {
    const value = SIDE_DIGITS.indexOf(data.sides[at]);
    if (value < 0 || value >= below)
      throw new Error(`Sides of ${data.tablet}: no such digit at ${at}`);
    return value;
  };
  return squares.map(({ row, column }, square) => ({
    row,
    column,
    sides: [0, 1, 2, 3].map((side): PyramidSide => {
      const at = (square * 4 + side) * 2;
      const element = digit(at, SIDE_ELEMENTS.length);
      const [ink, outline] = data.inks[element];
      return {
        element: SIDE_ELEMENTS[element],
        mark: data.marks[digit(at + 1, data.marks.length)],
        ink,
        outline,
      };
    }) as unknown as PyramidSquare["sides"],
  }));
}
