// @vitest-environment jsdom

import { getSchema } from "@tiptap/core";
import type { Schema, Slice } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";
import { describe, expect, it } from "vitest";
import { parseRitualSemanticV2Json } from "./semanticV2";
import { ritualTiptapExtensions, semanticToTiptap } from "./tiptapRitual";
import { ritualVisualV2Schema, semanticV2ToTiptap } from "./tiptapRitualV2";

const data = {
  format: "magickli-ritual" as const,
  version: 2 as const,
  nodes: [
    {
      kind: "element",
      id: "Task000000000001",
      tag: "task",
      attrs: { say: true, role: "hiero" },
      children: [
        {
          kind: "element",
          id: "Note000000000001",
          tag: "note",
          attrs: {},
          children: [{ kind: "text", text: "Synthetic author words" }],
        },
      ],
    },
  ],
};
const source = (version: 1 | 2) =>
  version === 2
    ? semanticV2ToTiptap(parseRitualSemanticV2Json(JSON.stringify(data))!)
    : semanticToTiptap(JSON.parse(JSON.stringify({ ...data, version: 1 })));
const legacy = getSchema(ritualTiptapExtensions);
const schema = (version: 1 | 2) =>
  version === 1 ? legacy : ritualVisualV2Schema;
function receiving(schema: Schema, capture: (slice: Slice) => void) {
  return new EditorView(document.createElement("div"), {
    state: EditorState.create({ schema }),
    handlePaste: (_view, _event, slice) => {
      capture(slice);
      return true;
    },
  });
}

describe("real ProseMirror clipboard context versions", () => {
  it.each([1, 2] as const)(
    "restores own defining context but never foreign context when copying version %s",
    (version) => {
      const ownSchema = schema(version),
        doc = ownSchema.nodeFromJSON(source(version));
      let position = 0;
      doc.descendants((node, pos) => {
        if (node.isText) position = pos;
      });
      const view = new EditorView(document.createElement("div"), {
        state: EditorState.create({
          schema: ownSchema,
          doc,
          selection: TextSelection.create(doc, position + 1, position + 8),
        }),
      });
      const own: Slice[] = [],
        foreign: Slice[] = [],
        same = receiving(ownSchema, (slice) => own.push(slice)),
        other = receiving(schema(version === 1 ? 2 : 1), (slice) =>
          foreign.push(slice),
        );
      try {
        const copy = view.serializeForClipboard(view.state.selection.content());
        expect(copy.dom.innerHTML).toContain("data-pm-slice");
        expect(copy.dom.innerHTML).toContain("ritual");
        expect(
          same.pasteHTML(
            copy.dom.innerHTML,
            new Event("paste") as ClipboardEvent,
          ),
        ).toBe(true);
        expect(
          other.pasteHTML(
            copy.dom.innerHTML,
            new Event("paste") as ClipboardEvent,
          ),
        ).toBe(true);
        expect(own).toHaveLength(1);
        expect(foreign).toHaveLength(1);
        expect(own[0].content.firstChild!.type.name).toContain("ritualTask");
        const names: string[] = [];
        foreign[0].content.descendants((node) => {
          names.push(node.type.name);
        });
        expect(names.some((name) => name.startsWith("ritual"))).toBe(false);
        expect(foreign[0].content.textBetween(0, foreign[0].content.size)).toBe(
          "yntheti",
        );
      } finally {
        view.destroy();
        same.destroy();
        other.destroy();
      }
    },
  );
});
