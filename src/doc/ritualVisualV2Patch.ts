import type { JSONContent } from "@tiptap/core";
import { Mark, type Node } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";

const same = (left: unknown, right: unknown) =>
  left === right || JSON.stringify(left) === JSON.stringify(right);

/**
 * Patch only metadata from an OWNED preparer result matching this exact PM tree.
 * A shape/text mismatch discards the private transaction. Never replaces a node,
 * its text or the whole doc; AttrStep preserves atom NodeSelections. Caller owns
 * whole-candidate validation and must recheck the actual state after dispatch.
 */
export function patchRitualVisualV2Metadata(
  state: EditorState,
  prepared: JSONContent,
): Transaction | null {
  const tr = state.tr;
  const visit = (node: Node, json: JSONContent, pos: number) => {
    if (
      node.type.name !== json.type ||
      (node.isText && node.text !== json.text) ||
      (!node.isText && json.text !== undefined) ||
      node.childCount !== (json.content?.length ?? 0)
    )
      throw Error("Metadata shape mismatch");
    const attrs = json.attrs ?? {};
    if (
      Object.keys(attrs).length !== Object.keys(node.attrs).length ||
      Object.keys(node.attrs).some((key) => !Object.hasOwn(attrs, key))
    )
      throw Error("Metadata attributes mismatch");
    if (!node.isText)
      for (const key of Object.keys(node.attrs))
        if (!same(node.attrs[key], attrs[key]))
          tr.setNodeAttribute(pos, key, attrs[key]);
    const marks = (json.marks ?? []).map((mark) =>
      Mark.fromJSON(state.schema, mark),
    );
    if (!Mark.sameSet(node.marks, marks)) {
      if (!node.isInline) throw Error("Block marks are unsupported");
      for (const mark of node.marks)
        if (!marks.some((other) => other.eq(mark))) {
          if (node.isText) tr.removeMark(pos, pos + node.nodeSize, mark);
          else tr.removeNodeMark(pos, mark);
        }
      for (const mark of marks)
        if (!node.marks.some((other) => other.eq(mark))) {
          if (node.isText) tr.addMark(pos, pos + node.nodeSize, mark);
          else tr.addNodeMark(pos, mark);
        }
    }
    let offset = pos + (node.type.name === "doc" ? 0 : 1);
    node.forEach((child, _offset, index) => {
      visit(child, json.content![index], offset);
      offset += child.nodeSize;
    });
  };
  try {
    visit(state.doc, prepared, 0);
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks);
    return tr.docChanged ? tr : null;
  } catch {
    return null;
  }
}
