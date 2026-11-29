import type { TabletSquare } from "magick-components/enochian/Tablet";
import { tabletPyramids } from "magick-data/enochian/tabletPyramids";
import type { TabletView } from "magick-data/enochian/tablets";
import { squareInWords, type Translate } from "./nameWords";
import { regionInWords } from "./pyramidWords";

/**
 * A chosen square of the pyramids page in words (plan 104, design 6): its
 * row and square, and its region with the letters that govern it, as the
 * Squares tab heads its detail. Its own module, which the page imports on
 * the first tap: the words need the pyramids' rules and their names.
 */
export function squareLine(
  view: TabletView,
  square: TabletSquare,
  t: Translate,
): { place: string; region: string } {
  const pyramid = tabletPyramids(view).find(
    ({ row, column }) => row === square.row && column === square.column,
  );
  return {
    place: squareInWords(square, t),
    region: pyramid ? regionInWords(pyramid, view.id, t) : "",
  };
}
