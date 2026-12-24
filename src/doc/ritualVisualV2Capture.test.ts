// @vitest-environment jsdom
import { Editor, Extension } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { expect, it } from "vitest";
import { readRitualVisualRecoveryNode } from "./ritualVisualRecovery";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import { flushRitualVisualV2Snapshot } from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  ritualVisualV2Schema,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const element = (
  tag: string,
  id: string,
  attrs: object = {},
  children?: unknown[],
) => ({ kind: "element", tag, id, attrs, ...(children ? { children } : {}) });
function create(nodes: unknown[]) {
  const value = parseRitualSemanticV2Json(
    JSON.stringify({ format: "magickli-ritual", version: 2, nodes }),
  )!;
  return new Editor({
    element: document.createElement("div"),
    extensions: createRitualVisualV2EditorExtensions(),
    content: semanticV2ToTiptap(value),
    enableContentCheck: true,
  });
}
it("reports unsettled composition recovery as lag, retaining raw state until a later settled capture", async () => {
  const editor = create([
    { kind: "text", text: "IME words" },
    element("hr", "Rule000000000001"),
    element("hr", "Rule000000000002"),
  ]);
  try {
    const durable = inspectRitualVisualV2Capture(editor.state);
    expect(durable.durability).toBe("ready");
    editor.commands.setTextSelection(2);
    let second = 0;
    editor.state.doc.forEach((node, position) => {
      if (node.attrs.id === "Rule000000000002") second = position;
    });
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(second, "id", "Rule000000000001")
        .setMeta("composition", 44),
    );
    const lag = inspectRitualVisualV2Capture(editor.state);
    expect(lag.durability).toBe("lag");
    expect(lag.validation).toBe("busy");
    expect(lag.recovery).toBeNull();
    expect(lag.document).toBeNull();
    expect(lag.rawJson).toContain("Rule000000000001");
    expect(durable.recovery?.editorJson).toContain("Rule000000000002");
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect((await flushRitualVisualV2Snapshot(editor.view)).status).toBe(
      "valid",
    );
    const settled = inspectRitualVisualV2Capture(editor.state);
    expect(settled.durability).toBe("ready");
    expect(settled.document).not.toBeNull();
    expect(
      readRitualVisualRecoveryNode(settled.recovery, editor.schema)?.toJSON(),
    ).toEqual(editor.getJSON());
  } finally {
    editor.destroy();
  }
});
it("captures a cleared title for durable recovery while denying semantic Save authority", () => {
  const editor = create([
    element("title", "Head000000000001", { text: "Words" }, [
      { kind: "text", text: "Words" },
    ]),
  ]);
  try {
    editor.view.dispatch(editor.state.tr.delete(2, 7));
    const capture = inspectRitualVisualV2Capture(editor.state);
    expect(capture.durability).toBe("ready");
    expect(capture.validation).toBe("invalid");
    expect(capture.document).toBeNull();
    expect(
      readRitualVisualRecoveryNode(capture.recovery, editor.schema)?.toJSON(),
    ).toEqual(editor.getJSON());
  } finally {
    editor.destroy();
  }
});
it("retains exact oversized raw JSON in memory without claiming a storable recovery envelope", () => {
  const schema = ritualVisualV2Schema,
    doc = schema.nodes.doc.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("א".repeat(2_200_000))),
    );
  const capture = inspectRitualVisualV2Capture(
    EditorState.create({ schema, doc }),
  );
  expect(capture.durability).toBe("capacity");
  expect(capture.recovery).toBeNull();
  expect(capture.rawNode).toBe(doc);
  expect(capture.rawJson).toContain("א".repeat(100));
});

it("distinguishes permanently un-restorable schema additions from transient metadata lag", () => {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [
      ...createRitualVisualV2EditorExtensions(),
      Extension.create({
        name: "syntheticExtraAttribute",
        addGlobalAttributes() {
          return [
            {
              types: ["paragraph"],
              attributes: { syntheticExtra: { default: true } },
            },
          ];
        },
      }),
    ],
    content: semanticV2ToTiptap(
      parseRitualSemanticV2Json(
        '{"format":"magickli-ritual","version":2,"nodes":[{"kind":"text","text":"Words"}]}',
      )!,
    ),
  });
  try {
    const capture = inspectRitualVisualV2Capture(editor.state);
    expect(capture.durability).toBe("unrestorable");
    expect(capture.recovery).toBeNull();
    expect(capture.rawJson).toContain("syntheticExtra");
  } finally {
    editor.destroy();
  }
});
