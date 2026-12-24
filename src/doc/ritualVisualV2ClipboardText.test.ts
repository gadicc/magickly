// @vitest-environment jsdom
import { Slice } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";
import { expect, it } from "vitest";
import { ritualVisualV2ClipboardText } from "./ritualVisualV2ClipboardText";
import { ritualVisualV2Schema } from "./tiptapRitualV2";

const schema = ritualVisualV2Schema;
const inline = (tag: string, attrs: object) =>
  schema.nodes.ritualInlineV2.create({ id: "Atom000000000001", tag, attrs });
it("preserves message fallback, neutral roles, variables, grade and newline in actual PM text/plain serialization", () => {
  const paragraph = schema.nodes.paragraph.create(null, [
    schema.text("Start "),
    inline("person", { role: "candidate", form: "subject" }),
    schema.text(" "),
    inline("message", { message: { fallback: "Authored fallback" } }),
    inline("br", {}),
    inline("var", { name: "candidateName" }),
    inline("grade", { grade: "0=0" }),
  ]);
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.ritualAtomV2.create({
      id: "Decl000000000001",
      tag: "declareParticipant",
      attrs: {},
    }),
    paragraph,
  ]);
  const view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ schema, doc }),
    clipboardTextSerializer: ritualVisualV2ClipboardText,
  });
  try {
    const copy = view.serializeForClipboard(new Slice(doc.content, 0, 0));
    expect(copy.text).toBe(
      "Start \u2068candidate\u2069 Authored fallback\n\u2068candidateName\u20690=0",
    );
    expect(copy.text).not.toContain("Participant");
  } finally {
    view.destroy();
  }
});
it("includes authored summary caption when its multi-paragraph wrapper is kept in HTML", () => {
  const summary = schema.nodes.ritualBlockV2.create(
    {
      id: "Summ000000000001",
      tag: "summary",
      attrs: { summary: "Authored caption" },
    },
    [
      schema.nodes.paragraph.create(null, schema.text("First")),
      schema.nodes.paragraph.create(null, schema.text("Second")),
    ],
  );
  const doc = schema.nodes.doc.create(null, [summary]);
  const view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ schema, doc }),
    clipboardTextSerializer: ritualVisualV2ClipboardText,
  });
  try {
    const result = view.serializeForClipboard(new Slice(doc.content, 0, 0));
    expect(result.text).toBe("Authored caption\nFirst\nSecond");
    expect(result.dom.textContent).toContain("Authored caption");
  } finally {
    view.destroy();
  }
});
it("does not prepend a caption to a partial single-paragraph selection whose HTML wrapper was stripped", () => {
  const summary = schema.nodes.ritualBlockV2.create(
    {
      id: "Summ000000000001",
      tag: "summary",
      attrs: { summary: "Authored caption" },
    },
    [schema.nodes.paragraph.create(null, schema.text("Synthetic body"))],
  );
  const doc = schema.nodes.doc.create(null, [summary]),
    view = new EditorView(document.createElement("div"), {
      state: EditorState.create({
        schema,
        doc,
        selection: TextSelection.create(doc, 3, 8),
      }),
      clipboardTextSerializer: ritualVisualV2ClipboardText,
    });
  try {
    const result = view.serializeForClipboard(view.state.selection.content());
    expect(result.text).toBe("ynthe");
    expect(result.dom.textContent).toBe("ynthe");
  } finally {
    view.destroy();
  }
});

it("uses a blank line for a horizontal separator", () => {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, schema.text("a")),
    schema.nodes.ritualAtomV2.create({
      id: "Rule000000000001",
      tag: "hr",
      attrs: {},
    }),
    schema.nodes.paragraph.create(null, schema.text("b")),
  ]);
  expect(ritualVisualV2ClipboardText(new Slice(doc.content, 0, 0))).toBe(
    "a\n\nb",
  );
});

it("documents PM fallback when the bounded helper declines an oversized clipboard", () => {
  const value = "x".repeat(4 * 1024 * 1024 + 1),
    doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, schema.text(value)),
    ]);
  const view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ schema, doc }),
    clipboardTextSerializer: ritualVisualV2ClipboardText,
  });
  try {
    const slice = new Slice(doc.content, 0, 0);
    expect(ritualVisualV2ClipboardText(slice)).toBe("");
    expect(view.serializeForClipboard(slice).text).toBe(value);
  } finally {
    view.destroy();
  }
});
