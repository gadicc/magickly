import { Extension } from "@tiptap/core";
import { type Node, Slice } from "@tiptap/pm/model";
import {
  type Command,
  type EditorState,
  NodeSelection,
  TextSelection,
} from "@tiptap/pm/state";
import { ReplaceAroundStep } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";

/** Supported format operations preserve source-authored span identities. */
export type RitualVisualV2Format = "b" | "i";
/** Fixed UI state; callers translate reason keys into a source-editing hint. */
export interface RitualVisualV2FormatState {
  /** Every selected prose leaf is already formatted. */
  readonly active: boolean;
  /** The operation can run without splitting an authored source span. */
  readonly enabled: boolean;
  readonly reason?:
    | "partial-authored-span"
    | "select-prose"
    | "source-editing-required"
    | "busy"
    | "read-only"
    | "unavailable";
}
interface Leaf {
  readonly node: Node;
  readonly pos: number;
  readonly from: number;
  readonly to: number;
  readonly active: boolean;
}
interface Container {
  readonly node: Node;
  readonly pos: number;
  readonly authored: boolean;
  readonly covered: boolean;
}
const proseAtoms = new Set(["br", "grade", "var", "person", "message"]);
const isProseLeaf = (node: Node) =>
  node.isText ||
  (node.type.name === "ritualInlineV2" && proseAtoms.has(node.attrs.tag));
function visibleBounds(
  node: Node,
  pos: number,
): { from: number; to: number } | null {
  if (isProseLeaf(node)) return { from: pos, to: pos + node.nodeSize };
  let first: number | undefined,
    last: number | undefined,
    offset = pos + 1;
  node.forEach((child) => {
    const bounds = visibleBounds(child, offset);
    if (bounds) {
      first ??= bounds.from;
      last = bounds.to;
    }
    offset += child.nodeSize;
  });
  return first === undefined ? null : { from: first, to: last! };
}
function analyse(state: EditorState, tag: RitualVisualV2Format) {
  const markName = tag === "b" ? "ritualBoldV2" : "ritualItalicV2",
    selection = state.selection;
  const leaves: Leaf[] = [],
    containers: Container[] = [];
  const walk = (
    node: Node,
    pos: number,
    authored: boolean,
    inherited: boolean,
    parent?: Node,
  ) => {
    const own = node.type.name === "ritualSpanV2" && node.attrs.tag === tag;
    const tracked = node.marks.some((mark) => mark.type.name === markName);
    const intersects = selection.empty
      ? pos < selection.from && pos + node.nodeSize > selection.from
      : pos < selection.to && pos + node.nodeSize > selection.from;
    if (node.type.name !== "doc" && !intersects) return;
    if (node.type.name === "ritualSpanV2" && (own || tracked)) {
      const bounds = visibleBounds(node, pos) ?? { from: pos + 1, to: pos + 1 };
      containers.push({
        node,
        pos,
        authored: own,
        covered: selection.from <= bounds.from && selection.to >= bounds.to,
      });
    }
    if (node.isText || node.isLeaf) {
      if (
        !isProseLeaf(node) ||
        !parent?.type.allowsMarkType(state.schema.marks[markName])
      )
        return;
      const from = Math.max(pos, selection.from),
        to = Math.min(pos + node.nodeSize, selection.to);
      if (!selection.empty && to > from)
        leaves.push({
          node,
          pos,
          from,
          to,
          active: authored || inherited || tracked,
        });
      return;
    }
    let offset = pos + (node.type.name === "doc" ? 0 : 1);
    node.forEach((child) => {
      walk(child, offset, authored || own, inherited || tracked, node);
      offset += child.nodeSize;
    });
  };
  walk(state.doc, 0, false, false);
  let active =
    leaves.length > 0
      ? leaves.every((leaf) => leaf.active)
      : containers.some((container) => container.covered);
  if (selection.empty) {
    active = (state.storedMarks ?? selection.$from.marks()).some(
      (mark) => mark.type.name === markName,
    );
    for (let depth = 1; depth <= selection.$from.depth; depth++) {
      const node = selection.$from.node(depth);
      if (
        node.type.name === "ritualSpanV2" &&
        (node.attrs.tag === tag ||
          node.marks.some((mark) => mark.type.name === markName))
      )
        active = true;
    }
  }
  const prose = selection.empty
    ? selection.$from.parent.inlineContent &&
      selection.$from.parent.type.allowsMarkType(state.schema.marks[markName])
    : leaves.length > 0 || containers.some((container) => container.covered);
  const partial = active && containers.some((container) => !container.covered);
  // Unwrapping must not discard opaque bookkeeping marks or overwrite a
  // child's distinct tracked extent. These uncommon shapes stay in source.
  const unsafe =
    active &&
    containers.some(
      (container) =>
        container.authored &&
        container.covered &&
        container.node.marks.some((mark) => {
          if (mark.type.name === markName) return false;
          if (
            mark.type.name !== "ritualBoldV2" &&
            mark.type.name !== "ritualItalicV2"
          )
            return true;
          const parent = state.doc.resolve(container.pos).parent;
          if (!parent.type.allowsMarkType(mark.type)) return true;
          let conflict = false;
          container.node.forEach((child) => {
            const existing = child.marks.find(
              (other) => other.type === mark.type,
            );
            if (existing && !existing.eq(mark)) conflict = true;
          });
          return conflict;
        }),
    );
  const result: RitualVisualV2FormatState = unsafe
    ? { active, enabled: false, reason: "source-editing-required" }
    : !prose
      ? { active: false, enabled: false, reason: "select-prose" }
      : partial
        ? { active, enabled: false, reason: "partial-authored-span" }
        : { active, enabled: true };
  return { result, leaves, containers, markName };
}

/** Surviving authored spans keep IDs/order; adjacent tracked runs may merge, earliest ID wins. */
export function ritualVisualV2FormatState(
  state: EditorState,
  tag: RitualVisualV2Format,
  view?: EditorView,
): RitualVisualV2FormatState {
  const result = analyse(state, tag).result;
  if (
    view &&
    (view.isDestroyed ||
      view.state !== state ||
      view.composing ||
      !view.editable)
  )
    return {
      active: result.active,
      enabled: false,
      reason:
        view.isDestroyed || view.state !== state
          ? "unavailable"
          : view.composing
            ? "busy"
            : "read-only",
    };
  return result;
}

/** Toggle tracked leaf formatting or explicitly unwrap fully covered authored spans only. */
export function toggleRitualVisualV2Format(tag: RitualVisualV2Format): Command {
  return (state, dispatch, view) => {
    if (
      view &&
      (view.isDestroyed ||
        view.state !== state ||
        view.composing ||
        !view.editable)
    )
      return false;
    const { result, leaves, containers, markName } = analyse(state, tag),
      type = state.schema.marks[markName];
    if (!result.enabled || !type) return false;
    if (!dispatch) return true;
    const tr = state.tr,
      selection = state.selection;
    if (result.active) {
      for (const leaf of leaves) {
        if (leaf.node.isText) tr.removeMark(leaf.from, leaf.to, type);
        else tr.removeNodeMark(leaf.pos, type);
      }
      for (const container of containers)
        if (
          container.covered &&
          container.node.marks.some((mark) => mark.type === type)
        )
          tr.removeNodeMark(container.pos, type);
      const unwrap = containers
        .filter((container) => container.authored && container.covered)
        .sort((a, b) => b.pos - a.pos);
      for (const container of unwrap) {
        // Earlier unwrapping can alter this span's size, but descending positions
        // keep its start stable, including nested authored spans.
        const node = tr.doc.nodeAt(container.pos);
        if (
          !node ||
          node.type.name !== "ritualSpanV2" ||
          node.attrs.tag !== tag ||
          node.attrs.id !== container.node.attrs.id
        )
          return false;
        const start = container.pos,
          end = start + node.nodeSize;
        tr.step(
          new ReplaceAroundStep(
            start,
            end,
            start + 1,
            end - 1,
            Slice.empty,
            0,
            true,
          ),
        );
        let offset = start;
        node.content.forEach((child) => {
          for (const mark of node.marks) {
            if (child.isText) tr.addMark(offset, offset + child.nodeSize, mark);
            else tr.addNodeMark(offset, mark);
          }
          offset += child.nodeSize;
        });
      }
      // Interior text and atom selections map through ReplaceAroundStep. Only
      // a selection of the removed wrapper itself needs an explicit replacement.
      if (
        selection instanceof NodeSelection &&
        unwrap.some((container) => container.pos === selection.from)
      )
        tr.setSelection(
          TextSelection.create(
            tr.doc,
            tr.mapping.map(selection.from),
            tr.mapping.map(selection.to, -1),
          ),
        );
      if (selection.empty)
        tr.setStoredMarks(
          type.removeFromSet(state.storedMarks ?? selection.$from.marks()),
        );
    } else {
      const mark = type.create({ id: null });
      if (selection.empty)
        tr.setStoredMarks(
          mark.addToSet(state.storedMarks ?? selection.$from.marks()),
        );
      else
        for (const leaf of leaves) {
          if (leaf.active) continue;
          if (leaf.node.isText) tr.addMark(leaf.from, leaf.to, mark);
          else tr.addNodeMark(leaf.pos, mark);
        }
    }
    dispatch(tr.setMeta(ritualVisualV2TransactionKey, "format"));
    return true;
  };
}

/** Install the source-aware command for both keyboard spellings; consume declined shortcuts. */
export function createRitualVisualV2FormattingExtension(
  onDeclined?: (state: RitualVisualV2FormatState) => void,
) {
  return Extension.create({
    name: "ritualVisualFormattingV2",
    priority: 1100,
    addKeyboardShortcuts() {
      const toggle = (tag: RitualVisualV2Format) => () => {
        const state = ritualVisualV2FormatState(
          this.editor.state,
          tag,
          this.editor.view,
        );
        if (
          !toggleRitualVisualV2Format(tag)(
            this.editor.state,
            this.editor.view.dispatch,
            this.editor.view,
          )
        )
          onDeclined?.(state);
        return true;
      };
      return {
        "Mod-b": toggle("b"),
        "Mod-B": toggle("b"),
        "Mod-i": toggle("i"),
        "Mod-I": toggle("i"),
      };
    },
  });
}
