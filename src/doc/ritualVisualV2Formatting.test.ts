// @vitest-environment jsdom
import { Editor, type JSONContent } from "@tiptap/core";
import { Schema } from "@tiptap/pm/model";
import {
  EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { expect, it, vi } from "vitest";
import {
  ritualVisualV2FormatState,
  toggleRitualVisualV2Format,
} from "./ritualVisualV2Formatting";
import { readRitualVisualV2Snapshot } from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const span = (tag: string, id: string, children: unknown[]) => ({
  kind: "element",
  tag,
  id,
  attrs: {},
  children,
});
const text = (text: string) => ({ kind: "text", text });
const doc = (nodes: readonly unknown[]) =>
  parseRitualSemanticV2Json(
    JSON.stringify({ format: "magickli-ritual", version: 2, nodes }),
  )!;
let nextId = 0;
const allocations = new WeakMap<Editor, ReturnType<typeof vi.fn>>();
const createRaw = (content: JSONContent) => {
  const fresh = vi.fn(() => `Fmtx${String(++nextId).padStart(12, "0")}`);
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [...createRitualVisualV2EditorExtensions({ fresh })],
    content,
  });
  allocations.set(editor, fresh);
  expect(fresh).not.toHaveBeenCalled();
  return editor;
};
const create = (nodes: readonly unknown[]) =>
  createRaw(semanticV2ToTiptap(doc(nodes)));
const strict = (editor: Editor) => {
  const snapshot = readRitualVisualV2Snapshot(editor.state);
  expect(snapshot.status).toBe("valid");
  if (snapshot.status !== "valid") throw Error("Invalid live format result");
  return snapshot.document;
};
const run = (editor: Editor, tag: "b" | "i") =>
  toggleRitualVisualV2Format(tag)(
    editor.state,
    editor.view.dispatch,
    editor.view,
  );
const selectedText = (editor: Editor, value: string) => {
  let position = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === value) position = pos;
  });
  editor.commands.setTextSelection({
    from: position,
    to: position + value.length,
  });
};
it("unwraps only the explicitly selected authored span and preserves its adjacent sibling ID", () => {
  const original = [
      span("b", "Bold000000000001", [text("First")]),
      span("b", "Bold000000000002", [text("Second")]),
    ],
    editor = create(original);
  try {
    selectedText(editor, "First");
    expect(ritualVisualV2FormatState(editor.state, "b")).toEqual({
      active: true,
      enabled: true,
    });
    expect(run(editor, "b")).toBe(true);
    const value = strict(editor);
    expect(value.nodes).toEqual([text("First"), original[1]]);
    expect(
      editor.state.doc.textBetween(
        editor.state.selection.from,
        editor.state.selection.to,
      ),
    ).toBe("First");
    expect(editor.commands.undo()).toBe(true);
    expect(strict(editor)).toEqual(doc(original));
  } finally {
    editor.destroy();
  }
});
it("declines partial authored-span removal without changing content or selection", () => {
  const editor = create([span("b", "Bold000000000001", [text("Whole words")])]);
  try {
    selectedText(editor, "Whole words");
    editor.commands.setTextSelection({
      from: editor.state.selection.from,
      to: editor.state.selection.from + 5,
    });
    const before = editor.getJSON(),
      selection = editor.state.selection;
    expect(ritualVisualV2FormatState(editor.state, "b")).toEqual({
      active: true,
      enabled: false,
      reason: "partial-authored-span",
    });
    expect(run(editor, "b")).toBe(false);
    expect(editor.getJSON()).toEqual(before);
    expect(editor.state.selection.eq(selection)).toBe(true);
  } finally {
    editor.destroy();
  }
});
it.each([
  ["b", "i"],
  ["i", "b"],
] as const)(
  "preserves nested %s/%s order and the other authored ID when unwrapping",
  (outer, inner) => {
    const original = span(outer, "Outr000000000001", [
        span(inner, "Innr000000000001", [text("Words")]),
      ]),
      editor = create([original]);
    try {
      selectedText(editor, "Words");
      expect(run(editor, inner)).toBe(true);
      expect(strict(editor).nodes).toEqual([
        span(outer, "Outr000000000001", [text("Words")]),
      ]);
      expect(editor.commands.undo()).toBe(true);
      expect(strict(editor).nodes).toEqual([original]);
    } finally {
      editor.destroy();
    }
  },
);
it("adds formatting only to unformatted leaves without wrapping an already authored same-tag span", () => {
  const authored = span("b", "Bold000000000001", [text("Bold")]),
    editor = create([authored, text(" plain")]);
  try {
    editor.commands.selectAll();
    expect(ritualVisualV2FormatState(editor.state, "b").active).toBe(false);
    expect(run(editor, "b")).toBe(true);
    const value = strict(editor);
    expect(value.nodes[0]).toEqual(authored);
    expect(value.nodes).toHaveLength(2);
    expect(value.nodes[1]).toMatchObject({
      kind: "element",
      tag: "b",
      children: [text(" plain")],
    });
    expect(allocations.get(editor)).toHaveBeenCalledTimes(1);
    expect(value.nodes[1]).toHaveProperty(
      "id",
      allocations.get(editor)!.mock.results[0].value,
    );
  } finally {
    editor.destroy();
  }
});
it("supports explicitly removing an empty authored span without splitting its siblings", () => {
  const editor = create([span("b", "Bold000000000001", []), text("After")]);
  try {
    editor.commands.setTextSelection(2);
    expect(run(editor, "b")).toBe(true);
    expect(strict(editor).nodes).toEqual([text("After")]);
  } finally {
    editor.destroy();
  }
});

it("keeps an existing tracked ID when extending formatting over preceding plain text", () => {
  const editor = createRaw({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "New " },
          {
            type: "text",
            text: "existing",
            marks: [
              { type: "ritualBoldV2", attrs: { id: "Bold000000000001" } },
            ],
          },
        ],
      },
    ],
  });
  try {
    editor.commands.selectAll();
    expect(run(editor, "b")).toBe(true);
    const value = strict(editor);
    expect(value.nodes).toHaveLength(1);
    expect(value.nodes[0]).toMatchObject({
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      children: [text("New existing")],
    });
  } finally {
    editor.destroy();
  }
});
it.each([
  ["b", "i"],
  ["i", "b"],
] as const)(
  "counts all visible text as whole coverage of outer %s around %s",
  (outer, inner) => {
    const editor = create([
      span(outer, "Outr000000000001", [
        span(inner, "Innr000000000001", [text("Words")]),
      ]),
    ]);
    try {
      selectedText(editor, "Words");
      expect(ritualVisualV2FormatState(editor.state, outer).enabled).toBe(true);
      expect(run(editor, outer)).toBe(true);
      expect(strict(editor).nodes).toEqual([
        span(inner, "Innr000000000001", [text("Words")]),
      ]);
    } finally {
      editor.destroy();
    }
  },
);

it("supports whole NodeSelection removal of an empty authored formatting span", () => {
  const editor = create([span("b", "Bold000000000001", []), text("After")]);
  try {
    editor.commands.setNodeSelection(1);
    expect(ritualVisualV2FormatState(editor.state, "b")).toEqual({
      active: true,
      enabled: true,
    });
    expect(run(editor, "b")).toBe(true);
    expect(strict(editor).nodes).toEqual([text("After")]);
    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(strict(editor).nodes[0]).toMatchObject({
      id: "Bold000000000001",
      tag: "b",
    });
  } finally {
    editor.destroy();
  }
});
it("keeps a selected parent link and its ID when unwrapping a fully covered bold child", () => {
  const link = {
      ...span("a", "Link000000000001", [
        span("b", "Bold000000000001", [text("Words")]),
      ]),
      attrs: { href: "https://example.invalid" },
    },
    editor = create([link]);
  try {
    editor.commands.setNodeSelection(1);
    expect(run(editor, "b")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect((editor.state.selection as NodeSelection).node.attrs.id).toBe(
      "Link000000000001",
    );
    expect(strict(editor).nodes).toEqual([
      { ...link, children: [text("Words")] },
    ]);
  } finally {
    editor.destroy();
  }
});
it("can explicitly remove a saved toolbar format after reload without adding another nested wrapper", () => {
  const first = create([text("Words")]);
  let saved: ReturnType<typeof strict>;
  try {
    selectedText(first, "Words");
    expect(run(first, "b")).toBe(true);
    saved = strict(first);
  } finally {
    first.destroy();
  }
  const second = create(saved!.nodes);
  try {
    selectedText(second, "Words");
    expect(ritualVisualV2FormatState(second.state, "b")).toEqual({
      active: true,
      enabled: true,
    });
    expect(run(second, "b")).toBe(true);
    expect(strict(second).nodes).toEqual([text("Words")]);
    expect(second.commands.undo()).toBe(true);
    expect(strict(second)).toEqual(saved!);
  } finally {
    second.destroy();
  }
});

const markedSpan = (marks: JSONContent["marks"]) => ({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        {
          type: "ritualSpanV2",
          attrs: { id: "Ital000000000001", tag: "i", attrs: {} },
          marks,
          content: [{ type: "text", text: "Words" }],
        },
      ],
    },
  ],
});
it("carries the wrapper's remaining tracked bold ID onto its former text without allocating, including Redo", () => {
  const editor = createRaw(
    markedSpan([{ type: "ritualBoldV2", attrs: { id: "Bold000000000001" } }]),
  );
  try {
    selectedText(editor, "Words");
    expect(run(editor, "i")).toBe(true);
    expect(strict(editor).nodes).toEqual([
      span("b", "Bold000000000001", [text("Words")]),
    ]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
    const after = editor.getJSON();
    expect(editor.commands.undo()).toBe(true);
    strict(editor);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(after);
    strict(editor);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("declines an authored wrapper with an opaque segment mark", () => {
  const editor = createRaw(
    markedSpan([
      { type: "ritualSegmentV2", attrs: { id: "Segm000000000001" } },
    ]),
  );
  try {
    selectedText(editor, "Words");
    const before = editor.getJSON();
    expect(ritualVisualV2FormatState(editor.state, "i").reason).toBe(
      "source-editing-required",
    );
    expect(run(editor, "i")).toBe(false);
    expect(editor.getJSON()).toEqual(before);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("maps interior positions and preserves a backward text selection through unwrap", () => {
  const editor = create([span("b", "Bold000000000001", [text("Words")])]);
  try {
    selectedText(editor, "Words");
    const from = editor.state.selection.from,
      to = editor.state.selection.to;
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, to, from),
      ),
    );
    let transaction: Transaction | undefined;
    expect(
      toggleRitualVisualV2Format("b")(
        editor.state,
        (tr) => {
          transaction = tr;
          editor.view.dispatch(tr);
        },
        editor.view,
      ),
    ).toBe(true);
    expect(transaction!.mapping.map(from + 2)).toBe(from + 1);
    expect(editor.state.selection.anchor).toBe(to - 1);
    expect(editor.state.selection.head).toBe(from - 1);
    expect(strict(editor).nodes).toEqual([text("Words")]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("keeps an interior atom NodeSelection when removing its sole authored wrapper", () => {
  const line = span("br", "Line000000000001", []),
    editor = create([span("b", "Bold000000000001", [line])]);
  try {
    editor.commands.setNodeSelection(2);
    expect(run(editor, "b")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect((editor.state.selection as NodeSelection).node.attrs.id).toBe(
      "Line000000000001",
    );
    expect(strict(editor).nodes).toEqual([line]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it.each([false, true])(
  "declines text or atoms when their parent disallows marks (atom %s)",
  (atom) => {
    const editor = create([text("Words")]);
    try {
      const schema = new Schema({
        ...editor.schema.spec,
        nodes: editor.schema.spec.nodes.update("paragraph", {
          ...editor.schema.spec.nodes.get("paragraph")!,
          marks: "",
        }),
      });
      const child = atom
        ? schema.nodes.ritualInlineV2.create({
            id: "Line000000000001",
            tag: "br",
            attrs: {},
          })
        : schema.text("Words");
      const document = schema.nodes.doc.create(
        null,
        schema.nodes.paragraph.create(null, child),
      );
      const state = EditorState.create({
          schema,
          doc: document,
          selection: TextSelection.create(document, 1, 1 + child.nodeSize),
        }),
        dispatch = vi.fn();
      expect(ritualVisualV2FormatState(state, "b")).toEqual({
        active: false,
        enabled: false,
        reason: "select-prose",
      });
      expect(toggleRitualVisualV2Format("b")(state, dispatch)).toBe(false);
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      editor.destroy();
    }
  },
);
it("ignores invisible empty-text bookkeeping when deciding whole visible coverage", () => {
  const editor = createRaw({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "ritualSpanV2",
            attrs: { id: "Bold000000000001", tag: "b", attrs: {} },
            content: [
              {
                type: "ritualInlineV2",
                attrs: { id: "Empt000000000001", tag: "emptyText", attrs: {} },
              },
              { type: "text", text: "Words" },
            ],
          },
        ],
      },
    ],
  });
  try {
    selectedText(editor, "Words");
    expect(run(editor, "b")).toBe(true);
    expect(strict(editor).nodes).toEqual([text(""), text("Words")]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("merges newly adjacent tracked italic runs on unwrap with the earliest ID", () => {
  const mark = (id: string) => [{ type: "ritualItalicV2", attrs: { id } }];
  const editor = createRaw({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "ritualSpanV2",
            attrs: { id: "Bold000000000001", tag: "b", attrs: {} },
            content: [
              { type: "text", text: "First", marks: mark("Ital000000000001") },
            ],
          },
          { type: "text", text: "Second", marks: mark("Ital000000000002") },
        ],
      },
    ],
  });
  try {
    selectedText(editor, "First");
    expect(run(editor, "b")).toBe(true);
    expect(strict(editor).nodes).toEqual([
      span("i", "Ital000000000001", [text("FirstSecond")]),
    ]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("allocates exactly once for a new tracked extent and never on Redo", () => {
  const editor = create([text("Words")]);
  try {
    selectedText(editor, "Words");
    expect(run(editor, "b")).toBe(true);
    const saved = strict(editor);
    expect(allocations.get(editor)).toHaveBeenCalledTimes(1);
    expect(editor.commands.undo()).toBe(true);
    strict(editor);
    expect(editor.commands.redo()).toBe(true);
    expect(strict(editor)).toEqual(saved);
    expect(allocations.get(editor)).toHaveBeenCalledTimes(1);
  } finally {
    editor.destroy();
  }
});

it.each(["b", "B", "i", "I"])(
  "routes Mod-%s through source-span handling and consumes partial-span shortcuts",
  (key) => {
    const tag = key.toLowerCase() as "b" | "i",
      editor = create([span(tag, "Bold000000000001", [text("Whole words")])]);
    try {
      selectedText(editor, "Whole words");
      editor.commands.setTextSelection({
        from: editor.state.selection.from,
        to: editor.state.selection.from + 5,
      });
      const before = editor.getJSON();
      const event = new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      editor.view.dom.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(editor.getJSON()).toEqual(before);
      expect(allocations.get(editor)).not.toHaveBeenCalled();
      selectedText(editor, "Whole words");
      editor.view.dom.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(strict(editor).nodes).toEqual([text("Whole words")]);
      expect(allocations.get(editor)).not.toHaveBeenCalled();
    } finally {
      editor.destroy();
    }
  },
);

it("turns a non-empty wrapper NodeSelection into the exact former text selection", () => {
  const editor = create([
    span("b", "Bold000000000001", [text("Words")]),
    text("After"),
  ]);
  try {
    editor.commands.setNodeSelection(1);
    expect(run(editor, "b")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(
      editor.state.doc.textBetween(
        editor.state.selection.from,
        editor.state.selection.to,
      ),
    ).toBe("Words");
    expect(strict(editor).nodes).toEqual([text("Words"), text("After")]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("applies the earliest-ID merge policy to carried wrapper marks too", () => {
  const mark = (id: string) => [{ type: "ritualBoldV2", attrs: { id } }];
  const editor = createRaw({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Before", marks: mark("Bold000000000001") },
          {
            type: "ritualSpanV2",
            attrs: { id: "Ital000000000001", tag: "i", attrs: {} },
            marks: mark("Bold000000000002"),
            content: [{ type: "text", text: "Words" }],
          },
        ],
      },
    ],
  });
  try {
    selectedText(editor, "Words");
    expect(run(editor, "i")).toBe(true);
    expect(strict(editor).nodes).toEqual([
      span("b", "Bold000000000001", [text("BeforeWords")]),
    ]);
    expect(allocations.get(editor)).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("declines stale-state toolbar commands without dispatching a mismatched transaction", () => {
  const editor = create([text("Words")]);
  try {
    selectedText(editor, "Words");
    const stale = editor.state;
    editor.view.dispatch(editor.state.tr.insertText("New ", 1));
    const before = editor.getJSON();
    expect(
      toggleRitualVisualV2Format("b")(stale, editor.view.dispatch, editor.view),
    ).toBe(false);
    expect(editor.getJSON()).toEqual(before);
    expect(ritualVisualV2FormatState(stale, "b", editor.view).reason).toBe(
      "unavailable",
    );
  } finally {
    editor.destroy();
  }
});
it("reports disabled composition and read-only format states", () => {
  const declined = vi.fn(),
    editor = new Editor({
      element: document.createElement("div"),
      extensions: createRitualVisualV2EditorExtensions({
        onFormatDeclined: declined,
      }),
      content: semanticV2ToTiptap(doc([text("Words")])),
    });
  try {
    selectedText(editor, "Words");
    editor.setEditable(false);
    expect(ritualVisualV2FormatState(editor.state, "b", editor.view)).toEqual({
      active: false,
      enabled: false,
      reason: "read-only",
    });
    editor.setEditable(true);
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    expect(ritualVisualV2FormatState(editor.state, "b", editor.view)).toEqual({
      active: false,
      enabled: false,
      reason: "busy",
    });
    editor.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "b",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    // PM owns key handling during composition and bypasses extension keymaps.
    expect(declined).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
