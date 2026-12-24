import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  ritualPugV2AddressAttrs,
  ritualPugV2Addresses,
} from "./ritualPugV2Addresses";
import { ritualVisualV2AddressContext } from "./ritualVisualV2AddressContext";
import { applyRitualVisualV2AddressTransaction } from "./ritualVisualV2Addresses";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";

function selectedAddress(view: EditorView) {
  if (
    view.isDestroyed ||
    !view.editable ||
    view.composing ||
    ritualVisualV2TransactionKey.getState(view.state)?.deferred
  )
    return null;
  const { selection, doc, schema } = view.state;
  if (
    !(selection instanceof TextSelection) ||
    selection.empty ||
    !selection.$from.sameParent(selection.$to) ||
    !schema.nodes.ritualInlineV2
  )
    return null;
  const child = selection.$from.parent.childAfter(selection.$from.parentOffset);
  if (
    !child.node?.isText ||
    selection.to > selection.$from.start() + child.offset + child.node.nodeSize
  )
    return null;
  const value = doc.textBetween(selection.from, selection.to);
  const trimmed = value.trim();
  if (!trimmed) return null;
  const from = selection.from + value.length - value.trimStart().length,
    to = from + trimmed.length;
  const left = ritualVisualV2AddressContext(doc, from),
    right = ritualVisualV2AddressContext(doc, to);
  if (!left || !right) return null;
  const context = left.before + trimmed + right.after;
  const match = ritualPugV2Addresses(context).find(
    (match) =>
      match.id === undefined &&
      match.from === left.before.length &&
      match.to === left.before.length + trimmed.length,
  );
  if (!match) return null;
  const marks = child.node.marks.filter(
    (mark) => mark.type.name !== "ritualSegmentV2",
  );
  if (!selection.$from.parent.type.allowsMarks(marks)) return null;
  return { from, to, match, marks };
}

/** Shape-only predicate: does not allocate IDs, dispatch or grant admission. */
export function canConvertRitualVisualV2AddressSelection(
  view: EditorView,
): boolean {
  return selectedAddress(view) !== null;
}

/** Direct current-view operation, deliberately not a chainable Tiptap command.
 * Edge whitespace stays literal. Success collapses after the atom so subsequent
 * typing cannot accidentally replace the newly converted reference.
 */
export function convertRitualVisualV2AddressSelection(
  view: EditorView,
): boolean {
  const selected = selectedAddress(view);
  if (!selected) return false;
  const atom = view.state.schema.nodes.ritualInlineV2.create(
    {
      id: null,
      tag: "person",
      attrs: ritualPugV2AddressAttrs(selected.match),
      children: [],
    },
    null,
    selected.marks,
  );
  const tr = view.state.tr.replaceWith(selected.from, selected.to, atom);
  tr.setSelection(TextSelection.create(tr.doc, selected.from + atom.nodeSize));
  return applyRitualVisualV2AddressTransaction(view, tr) === "converted";
}
