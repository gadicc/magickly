// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { expect, it, vi } from "vitest";
import recoveryGolden from "./fixtures/ritualVisualRecoveryV1.json";
import {
  captureRitualVisualRecovery,
  readRitualVisualRecoveryNode,
} from "./ritualVisualRecovery";
import { readRitualVisualV2Snapshot } from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const create = () =>
  new Editor({
    element: document.createElement("div"),
    extensions: createRitualVisualV2EditorExtensions(),
    content: semanticV2ToTiptap(
      parseRitualSemanticV2Json(
        JSON.stringify({
          format: "magickli-ritual",
          version: 2,
          nodes: [
            {
              kind: "element",
              tag: "title",
              id: "Head000000000001",
              attrs: { text: "Words" },
              children: [{ kind: "text", text: "Words" }],
            },
          ],
        }),
      )!,
    ),
  });
it("captures and decodes a schema-valid cleared title while strict Save stays invalid", () => {
  const editor = create();
  try {
    editor.view.dispatch(editor.state.tr.delete(2, 7));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("invalid");
    const recovery = captureRitualVisualRecovery(editor.state.doc)!;
    expect(recovery).not.toBeNull();
    expect(
      readRitualVisualRecoveryNode(recovery, editor.schema)!.toJSON(),
    ).toEqual(editor.getJSON());
    expect(JSON.parse(recovery.editorJson)).toEqual(editor.getJSON());
  } finally {
    editor.destroy();
  }
});
it("declines unstable metadata without allocating or rewriting the original bytes", () => {
  const editor = create();
  try {
    const node = editor.state.doc.type.create(null, editor.state.doc.content);
    const json = node.toJSON();
    json.content![0].attrs!.id = null;
    const invalid = editor.schema.nodeFromJSON(json);
    const before = JSON.stringify(invalid.toJSON());
    expect(captureRitualVisualRecovery(invalid)).toBeNull();
    expect(JSON.stringify(invalid.toJSON())).toBe(before);
  } finally {
    editor.destroy();
  }
});
it("keeps corrupt, unknown and lossy inner data export-only", () => {
  const editor = create();
  try {
    const recovery = captureRitualVisualRecovery(editor.state.doc)!;
    const broken = JSON.parse(recovery.editorJson);
    broken.content[0].content[0].content[0].text = String.fromCharCode(0xd800);
    const cases = [
      "{incomplete",
      '{"type":"futureNode"}',
      JSON.stringify(broken),
      recovery.editorJson.replace(
        '"type":"doc"',
        '"type":"doc","ignored":true',
      ),
    ];
    cases.forEach((editorJson) =>
      expect(
        readRitualVisualRecoveryNode(
          { ...recovery, editorJson },
          editor.schema,
        ) === null,
      ).toBe(true),
    );
  } finally {
    editor.destroy();
  }
});
it("shares exact UTF8 capture and restore byte limits for ASCII and Hebrew", async () => {
  const { ritualVisualV2Schema: schema } = await import("./tiptapRitualV2");
  const { RITUAL_VISUAL_RECOVERY_MAX_BYTES: max } = await import(
    "./ritualVisualRecoveryContract"
  );
  const make = (value: string) =>
    schema.nodes.doc.create(
      null,
      schema.nodes.paragraph.create(null, schema.text(value)),
    );
  const overhead =
    new TextEncoder().encode(JSON.stringify(make("x").toJSON())).byteLength - 1;
  for (const unit of ["x", "א", "😀"]) {
    const bytes = new TextEncoder().encode(unit).byteLength,
      remaining = max - overhead,
      text =
        unit.repeat(Math.floor(remaining / bytes)) +
        "x".repeat(remaining % bytes);
    const node = make(text);
    expect(
      new TextEncoder().encode(JSON.stringify(node.toJSON())).byteLength,
    ).toBe(max);
    const captured = captureRitualVisualRecovery(node);
    expect(captured !== null).toBe(true);
    expect(readRitualVisualRecoveryNode(captured, schema)!.textContent).toBe(
      text,
    );
    expect(captureRitualVisualRecovery(make(text + "x"))).toBeNull();
  }
});
it("shares decoded-Unicode and structural depth limits between capture and restore", async () => {
  const { ritualVisualV2Schema: schema } = await import("./tiptapRitualV2");
  const make = (depth: number) => {
    let child = schema.text("Words");
    for (let i = 0; i < depth; i++)
      child = schema.nodes.ritualSpanV2.create(
        { tag: "b", id: "Recu" + String(i).padStart(12, "0"), attrs: {} },
        child,
      );
    return schema.nodes.doc.create(
      null,
      schema.nodes.paragraph.create(null, child),
    );
  };
  const accepted = captureRitualVisualRecovery(make(125));
  expect(accepted !== null).toBe(true);
  expect(readRitualVisualRecoveryNode(accepted, schema)!.textContent).toBe(
    "Words",
  );
  expect(captureRitualVisualRecovery(make(126))).toBeNull();
  expect(
    captureRitualVisualRecovery(
      schema.nodes.doc.create(
        null,
        schema.nodes.paragraph.create(
          null,
          schema.text(String.fromCharCode(0xd800)),
        ),
      ),
    ),
  ).toBeNull();
});
it("returns a node belonging to the real editor schema with parity across every node and mark type", async () => {
  const { ritualVisualV2Schema } = await import("./tiptapRitualV2");
  const id = (n: number) => "Prty" + String(n).padStart(12, "0");
  const atom = (tag: string, n: number, attrs = {}) => ({
    type: "ritualInlineV2",
    attrs: { id: id(n), tag, attrs },
  });
  const input = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Words",
            marks: [
              { type: "ritualSegmentV2", attrs: { id: id(1) } },
              { type: "ritualBoldV2", attrs: { id: id(2) } },
              { type: "ritualItalicV2", attrs: { id: id(3) } },
            ],
          },
          {
            type: "ritualSpanV2",
            attrs: {
              id: id(4),
              tag: "a",
              attrs: { href: "https://example.invalid" },
            },
            content: [atom("person", 5, { role: "stolistes", form: "title" })],
          },
          atom("message", 6, { role: "stolistes" }),
          atom("br", 7),
        ],
      },
      {
        type: "ritualBlockV2",
        attrs: { id: id(8), tag: "note", attrs: {} },
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Note" }] },
        ],
      },
      {
        type: "ritualTaskV2",
        attrs: { id: id(9), tag: "task", attrs: { role: "stolistes" } },
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Task" }] },
        ],
      },
      {
        type: "ritualAtomV2",
        attrs: {
          id: id(10),
          tag: "declareParticipant",
          attrs: { role: "stolistes" },
        },
      },
    ],
  };
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: createRitualVisualV2EditorExtensions(),
    content: input,
  });
  try {
    const json = editor.getJSON();
    expect(ritualVisualV2Schema.nodeFromJSON(json).toJSON()).toEqual(json);
    expect(editor.schema).not.toBe(ritualVisualV2Schema);
    const recovery = captureRitualVisualRecovery(editor.state.doc)!;
    expect(recovery !== null).toBe(true);
    const restored = readRitualVisualRecoveryNode(recovery, editor.schema)!;
    expect(restored.type.schema).toBe(editor.schema);
    expect(restored.toJSON()).toEqual(json);
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, restored.content)
        .setMeta("addToHistory", false)
        .setMeta("ritualVisualRecovery", "restore"),
    );
    expect(editor.getJSON()).toEqual(json);
    expect(editor.state.doc.eq(restored)).toBe(true);
  } finally {
    editor.destroy();
  }
});
it("rejects non-doc roots, lossy attributes and reordered manual payloads", () => {
  const editor = create();
  try {
    const recovery = captureRitualVisualRecovery(editor.state.doc)!;
    const body = JSON.parse(recovery.editorJson);
    const nonDoc = body.content[0];
    const unknown = structuredClone(body);
    unknown.content[0].attrs.future = true;
    for (const value of [
      nonDoc,
      unknown,
      { content: body.content, type: "doc" },
    ])
      expect(
        readRitualVisualRecoveryNode(
          { ...recovery, editorJson: JSON.stringify(value) },
          editor.schema,
        ) === null,
      ).toBe(true);
  } finally {
    editor.destroy();
  }
});
it("keeps lossy mark/default attributes export-only", () => {
  const editor = create();
  try {
    const recovery = captureRitualVisualRecovery(editor.state.doc)!;
    const missing = JSON.parse(recovery.editorJson);
    delete missing.content[0].content[0].attrs.ritualBreakId;
    const empty = JSON.parse(recovery.editorJson);
    empty.content[0].content[0].attrs = {};
    const mark = JSON.parse(recovery.editorJson);
    mark.content[0].content[0].content[0].marks = [
      { type: "ritualBoldV2", attrs: { id: "Bold000000000001", future: true } },
    ];
    for (const value of [missing, empty, mark])
      expect(
        readRitualVisualRecoveryNode(
          { ...recovery, editorJson: JSON.stringify(value) },
          editor.schema,
        ) === null,
      ).toBe(true);
  } finally {
    editor.destroy();
  }
});
it("declines duplicate node and paragraph identities without allocation or mutation", () => {
  const editor = create();
  try {
    const json = editor.getJSON();
    json.content!.push(structuredClone(json.content![0]));
    const duplicate = editor.schema.nodeFromJSON(json);
    const breaks = editor.schema.nodeFromJSON({
      type: "doc",
      content: [1, 2].map((n) => ({
        type: "paragraph",
        attrs: { ritualBreakId: "Line000000000001" },
        content: [{ type: "text", text: String(n) }],
      })),
    });
    const random = vi.spyOn(crypto, "getRandomValues");
    const uuid = vi.spyOn(crypto, "randomUUID");
    try {
      for (const node of [duplicate, breaks]) {
        const before = JSON.stringify(node.toJSON());
        expect(captureRitualVisualRecovery(node)).toBeNull();
        expect(JSON.stringify(node.toJSON())).toBe(before);
      }
      expect(random).not.toHaveBeenCalled();
      expect(uuid).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
      uuid.mockRestore();
    }
  } finally {
    editor.destroy();
  }
});

it("restores the committed v1 envelope across dependency changes without canonical drift", () => {
  const editor = create();
  try {
    const restored = readRitualVisualRecoveryNode(
      recoveryGolden,
      editor.schema,
    );
    expect(restored !== null).toBe(true);
    expect(restored!.type.schema).toBe(editor.schema);
    expect(restored!.toJSON()).toEqual(JSON.parse(recoveryGolden.editorJson));
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, restored!.content)
        .setMeta("addToHistory", false)
        .setMeta("ritualVisualRecovery", "restore"),
    );
    expect(editor.state.doc.eq(restored!)).toBe(true);
  } finally {
    editor.destroy();
  }
});
