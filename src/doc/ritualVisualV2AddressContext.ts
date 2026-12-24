import type { Node } from "@tiptap/pm/model";
import { RITUAL_PUG_V2_LABELS } from "./ritualPugV2Addresses";
import { RITUAL_V2_LIMITS } from "./semanticV2";

// Frozen V2 title plus space takes seven UTF16 units; three extra units keep
// a complete context code point at a truncated edge.
export const RITUAL_VISUAL_V2_ADDRESS_CONTEXT =
  Math.max(...Object.keys(RITUAL_PUG_V2_LABELS).map((label) => label.length)) +
  10;
const high = (value: number) => value >= 0xd800 && value <= 0xdbff;
const low = (value: number) => value >= 0xdc00 && value <= 0xdfff;

/** Bounded logical text beside a position in ONE textblock. Wrapper positions
 * are not characters; atoms/empty wrappers are boundaries, never private bodies.
 * Reads through sibling wrappers conservatively, but never crosses the current
 * parent's boundary. Source's explicit wrapper boundary remains valid inside it.
 * Null refuses split surrogate pairs, invalid positions and oversized raw trees.
 */
export function ritualVisualV2AddressContext(
  doc: Node,
  position: number,
): { before: string; after: string } | null {
  try {
    const at = doc.resolve(position);
    if (!at.parent.inlineContent || at.parent.type.spec.code) return null;
    const left = at.nodeBefore,
      right = at.nodeAfter;
    if (
      left?.isText &&
      right?.isText &&
      high(left.text!.charCodeAt(left.text!.length - 1)) &&
      low(right.text!.charCodeAt(0))
    )
      return null;
    let visits = 0;
    const words = (
      node: Node,
      reverse: boolean,
      room: number,
      depth: number,
    ): string => {
      if (
        ++visits > RITUAL_V2_LIMITS.jsonNodes ||
        depth > RITUAL_V2_LIMITS.jsonDepth ||
        !node.isInline
      )
        throw Error("Context unavailable");
      if (node.isText)
        return reverse ? node.text!.slice(-room) : node.text!.slice(0, room);
      if (node.isAtom || !node.childCount) return "\uFFFC";
      let result = "";
      for (
        let step = 0;
        step < node.childCount && result.length < room;
        step++
      ) {
        const child = node.child(reverse ? node.childCount - 1 - step : step);
        const part = words(child, reverse, room - result.length, depth + 1);
        result = reverse ? part + result : result + part;
      }
      return result || "\uFFFC";
    };
    let before = left
      ? words(left, true, RITUAL_VISUAL_V2_ADDRESS_CONTEXT, 0)
      : "";
    for (
      let index = at.index() - (at.textOffset ? 1 : 2);
      index >= 0 && before.length < RITUAL_VISUAL_V2_ADDRESS_CONTEXT;
      index--
    )
      before =
        words(
          at.parent.child(index),
          true,
          RITUAL_VISUAL_V2_ADDRESS_CONTEXT - before.length,
          0,
        ) + before;
    let after = right
      ? words(right, false, RITUAL_VISUAL_V2_ADDRESS_CONTEXT, 0)
      : "";
    for (
      let index = at.index() + 1;
      index < at.parent.childCount &&
      after.length < RITUAL_VISUAL_V2_ADDRESS_CONTEXT;
      index++
    )
      after += words(
        at.parent.child(index),
        false,
        RITUAL_VISUAL_V2_ADDRESS_CONTEXT - after.length,
        0,
      );
    if (low(before.charCodeAt(0))) before = before.slice(1);
    if (high(after.charCodeAt(after.length - 1))) after = after.slice(0, -1);
    return { before, after };
  } catch {
    return null;
  }
}
