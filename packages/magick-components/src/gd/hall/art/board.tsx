import {
  SerpentBoard,
  TreeFigure,
} from "../../../kabbalah/treeOfLifeFigure.tsx";
import { enumAttr } from "../attributes.ts";
import type { HallArt, HallArtProps, HallNode } from "../types.ts";
import { BOARD_KINDS, type BoardKind } from "../vocabulary.ts";
import { Eden } from "./eden.tsx";
import { Platform, sized } from "./platform.tsx";
import { original, variantOf } from "./shared.ts";

export const provenance = original(
  "A board on a stand, sized in squares. The Flaming " +
    "Sword, the Serpent and the Minutum Mundum draw the Tree of Life's figure (the " +
    "package's own TreeOfLife geometry, Gadi Cohen). The Garden of Eden " +
    "and the Fall are original paired illustrations (plan 118).",
);

/** A board with a diagram: 2 × 3 squares, the Tree's proportions. */
const DIAGRAM = { width: 2, height: 3 };
/** The margin inside the board, in squares. */
const MARGIN = 0.12;
const kindOf = (node: HallNode): BoardKind | undefined =>
  enumAttr(node, "kind", BOARD_KINDS);

const plainBox = sized(2, 3);

function Board({ node, box }: HallArtProps) {
  const kind = kindOf(node);
  if (!kind) return <Platform box={box} />;
  // Every named board has the fixed 2:3 box, even in a saved custom hall.
  if (kind === "gardenOfEden" || kind === "theFall")
    return (
      <g
        transform={`translate(${-box.width / 2} ${-box.height / 2}) scale(${box.width / 600})`}
      >
        <Eden kind={kind} />
      </g>
    );
  const inner = {
    width: box.width - 2 * MARGIN,
    height: box.height - 2 * MARGIN,
  };
  return (
    <>
      <Platform box={box} />
      <g transform={`translate(${-inner.width / 2} ${-inner.height / 2})`}>
        {kind === "serpent" ? (
          <SerpentBoard width={inner.width} height={inner.height} />
        ) : (
          <TreeFigure
            width={inner.width}
            height={inner.height}
            flash={kind === "flamingSword"}
          />
        )}
      </g>
    </>
  );
}

/**
 * A board on a stand (`board(kind="flamingSword")`), a host for markers.
 * A plain board is `w` × `h` squares (2 × 3 unless they say otherwise); a
 * board with a diagram is 2 × 3 at `scale=1`, sized by `scale`, so each
 * diagram is drawn once per hall however many boards show it.
 */
export const boardArt: HallArt = {
  Component: Board,
  box: (node) => (kindOf(node) ? DIAGRAM : plainBox(node)),
  fit: "squares",
  variant: (node) => variantOf(kindOf(node)),
  provenance,
};
