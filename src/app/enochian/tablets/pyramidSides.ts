/**
 * A tablet's pyramids' sides worked out from the Golden Dawn's rules
 * (magick-data's `tabletPyramids`) and the side symbols
 * (`pyramidMarks`' `sideSymbol`), as the compact data the 3D view reads
 * (plan 108). Only where the rules are already wanted: the pyramids
 * page's server data, the tool (whose first load has them for its flat
 * drawing), the mark sheet's script and the stills' fingerprint. Never
 * the 3D view's modules or the pyramids page's client code.
 */
import {
  PYRAMID_SYMBOL_INKS,
  type SideSymbol,
  sideSymbol,
} from "magick-components/enochian/pyramidMarks";
import { tabletPyramids } from "magick-data/enochian/tabletPyramids";
import type { TabletView } from "magick-data/enochian/tablets";
import {
  type PyramidSides,
  SIDE_DIGITS,
  SIDE_ELEMENTS,
} from "./pyramidSidesData";

/** A side's mark as a key of the sheet's cells: one cell a distinct mark. */
export function markKey(symbol: SideSymbol): string {
  if (symbol.kind === "element") return `element:${symbol.element}`;
  if (symbol.kind === "figure") return `figure:${symbol.rows.join("")}`;
  return `${symbol.hebrew ? "hebrew" : "text"}:${symbol.text}`;
}

/** A tablet's pyramids' sides in a version, for `tabletModel`. */
export function pyramidSides(view: TabletView): PyramidSides {
  const pyramids = tabletPyramids(view);
  // The data names no square: the pyramids must be the grid's, in order.
  const squares = view.grid.flatMap((letters, row) =>
    letters.map((_, column) => `${row},${column}`),
  );
  if (
    pyramids.length > 0 &&
    (pyramids.length !== squares.length ||
      pyramids.some(
        ({ row, column }, at) => squares[at] !== `${row},${column}`,
      ))
  )
    throw new Error(`${view.id}'s pyramids are not one a square in order`);
  const all = pyramids.flatMap((pyramid) =>
    pyramid.sides.map((side) => ({ side, key: markKey(sideSymbol(side)) })),
  );
  // In one order for every tablet, so that the page's five tables, much
  // the same marks, compress as one.
  const marks = [...new Set(all.map(({ key }) => key))].sort();
  if (marks.length > SIDE_DIGITS.length)
    throw new Error(`${view.id} has more marks than digits`);
  const sides = all
    .map(({ side, key }) => {
      const element = SIDE_ELEMENTS.indexOf(side.elementId ?? "none");
      if (element < 0) throw new Error(`No digit for ${side.elementId}`);
      return SIDE_DIGITS[element] + SIDE_DIGITS[marks.indexOf(key)];
    })
    .join("");
  return {
    tablet: view.id,
    version: view.version,
    marks,
    // A side's inks are its element's alone (`inksOf`).
    inks: SIDE_ELEMENTS.map((element) => {
      const { ink, outline } = PYRAMID_SYMBOL_INKS[element];
      return [ink, outline] as const;
    }),
    sides,
  };
}
