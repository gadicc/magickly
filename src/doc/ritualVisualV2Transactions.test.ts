// @vitest-environment jsdom
import { Editor, Extension, type JSONContent } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import { expect, it, vi } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  flushRitualVisualV2Snapshot,
  readRitualVisualV2Snapshot,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2FromPreparedTiptap,
  semanticV2FromTiptap,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const canonical = (nodes: unknown[]) => {
  const value = parseRitualSemanticV2Json(
    JSON.stringify({ format: "magickli-ritual", version: 2, nodes }),
  );
  if (!value) throw Error("Invalid synthetic fixture");
  return value;
};
const element = (
  tag: string,
  id: string,
  attrs: object = {},
  children?: unknown[],
) => ({ kind: "element", tag, id, attrs, ...(children ? { children } : {}) });
let count = 0;
const fresh = () => `Tran${String(++count).padStart(12, "0")}`;
function create(content: JSONContent, extra: Extension[] = []) {
  const allocator = vi.fn(fresh),
    issues = vi.fn();
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [
      ...createRitualVisualV2EditorExtensions({
        fresh: allocator,
        onIssue: issues,
      }),
      ...extra,
    ],
    content,
    enableContentCheck: true,
  });
  expect(allocator).not.toHaveBeenCalled();
  return { editor, allocator, issues };
}
const twoRules = () =>
  semanticV2ToTiptap(
    canonical([
      element("hr", "Rule000000000001"),
      element("hr", "Rule000000000002"),
    ]),
  );
it("repairs an actual edit in the root Undo event and Redo restores the same IDs without allocation", () => {
  const { editor, allocator, issues } = create(twoRules()),
    before = editor.getJSON();
  try {
    editor.commands.setNodeSelection(1);
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(1, "id", "Rule000000000001"),
    );
    const changed = editor.getJSON(),
      id = changed.content![1].attrs!.id;
    expect(id).not.toBe("Rule000000000001");
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(1);
    expect(allocator).toHaveBeenCalledTimes(1);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    allocator.mockClear();
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(changed);
    expect(allocator).not.toHaveBeenCalled();
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("preserves bold stored marks and break IDs through actual Enter, Undo and Redo", () => {
  const { editor, allocator, issues } = create({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "firstsecond",
            marks: [
              { type: "ritualBoldV2", attrs: { id: "Bold000000000001" } },
            ],
          },
        ],
      },
    ],
  });
  try {
    editor.commands.setTextSelection(6);
    expect(editor.commands.splitBlock()).toBe(true);
    const changed = editor.getJSON();
    expect(changed.content).toHaveLength(2);
    expect(changed.content![1].attrs!.ritualBreakId).toMatch(
      /^[A-Za-z0-9]{16}$/,
    );
    expect(
      (editor.state.storedMarks ?? editor.state.selection.$from.marks()).some(
        (mark) => mark.type.name === "ritualBoldV2",
      ),
    ).toBe(true);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON().content).toHaveLength(1);
    allocator.mockClear();
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(changed);
    expect(allocator).not.toHaveBeenCalled();
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("allows clearing and retyping a title while its invalid intermediate state blocks save", () => {
  const { editor, issues } = create(
    semanticV2ToTiptap(
      canonical([
        element("title", "Head000000000001", { text: "X" }, [
          { kind: "text", text: "X" },
        ]),
      ]),
    ),
  );
  try {
    let pos = 0;
    editor.state.doc.descendants((node, p) => {
      if (node.isText) pos = p;
    });
    editor.view.dispatch(editor.state.tr.delete(pos, pos + 1));
    expect(editor.state.doc.textContent).toBe("");
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("invalid");
    editor.view.dispatch(editor.state.tr.insertText("Y", pos));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(editor.state.doc.textContent).toBe("Y");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("detects a repair rejected by another plugin and never returns its derived valid copy for Save", async () => {
  const reject = Extension.create({
    name: "syntheticRepairRejector",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) =>
            tr.getMeta(ritualVisualV2TransactionKey) !== "repair",
        }),
      ];
    },
  });
  const { editor, issues } = create(twoRules(), [reject]);
  try {
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(1, "id", "Rule000000000001"),
    );
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe(
      "needs-repair",
    );
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-metadata");
    expect((await flushRitualVisualV2Snapshot(editor.view)).status).toBe(
      "needs-repair",
    );
    expect(issues).toHaveBeenCalledTimes(1);
    expect(editor.getJSON().content![1].attrs!.id).toBe("Rule000000000001");
  } finally {
    editor.destroy();
  }
});
it("defers metadata through actual composition events and flushes into one history event", async () => {
  const { editor, allocator, issues } = create(
      semanticV2ToTiptap(
        canonical([
          { kind: "text", text: "IME words" },
          element("hr", "Rule000000000001"),
          element("hr", "Rule000000000002"),
        ]),
      ),
    ),
    before = editor.getJSON();
  try {
    editor.commands.setTextSelection(2);
    let target = 0;
    editor.state.doc.forEach((node, pos) => {
      if (node.attrs.id === "Rule000000000002") target = pos;
    });
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    expect(editor.view.composing).toBe(true);
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(target, "id", "Rule000000000001")
        .setMeta("composition", 17),
    );
    expect(allocator).not.toHaveBeenCalled();
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("busy");
    expect(editor.getJSON().content![2].attrs!.id).toBe("Rule000000000001");
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(editor.view.composing).toBe(false);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(allocator).toHaveBeenCalledTimes(1);
    const changed = editor.getJSON();
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    allocator.mockClear();
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(changed);
    expect(allocator).not.toHaveBeenCalled();
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("copies and pastes a message note above its source without stealing original IDs, with one Undo and stable Redo", () => {
  const model = canonical([
    { kind: "text", text: "Copy here" },
    element("declareParticipant", "Decl000000000001", {
      role: "candidate",
      locale: "en",
      settings: createEnglishParticipantSettings({
        title: "Soror",
        preset: "she",
      }),
    }),
    element("note", "Note000000000001", {}, [
      element("message", "Msgg000000000001", { message: golden.message }),
      { kind: "text", text: " Authored words" },
    ]),
  ]);
  const { editor, allocator, issues } = create(semanticV2ToTiptap(model)),
    before = editor.getJSON();
  try {
    let notePos = 0;
    editor.state.doc.forEach((node, pos) => {
      if (node.attrs.tag === "note") notePos = pos;
    });
    editor.commands.setNodeSelection(notePos);
    const html = editor.view.serializeForClipboard(
      editor.state.selection.content(),
    ).dom.innerHTML;
    editor.commands.setTextSelection({ from: 1, to: 10 });
    expect(
      editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent),
    ).toBe(true);
    const snapshot = readRitualVisualV2Snapshot(editor.state);
    expect(snapshot.status).toBe("valid");
    if (snapshot.status !== "valid") throw Error("No valid pasted snapshot");
    const notes = snapshot.document.nodes.filter(
      (node) => node.kind === "element" && node.tag === "note",
    );
    expect(notes).toHaveLength(2);
    expect(notes[1]).toEqual(model.nodes[2]);
    expect(notes[0].kind === "element" && notes[0].id).not.toBe(
      "Note000000000001",
    );
    const changed = editor.getJSON();
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    allocator.mockClear();
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(changed);
    expect(allocator).not.toHaveBeenCalled();
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});

it("keeps root addToHistory false repairs out of Undo history", () => {
  const { editor, issues } = create(twoRules());
  try {
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(1, "id", "Rule000000000001")
        .setMeta("addToHistory", false),
    );
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(editor.commands.undo()).toBe(false);
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("cancels damaged structured paste without deleting the currently selected text", () => {
  const { editor, issues } = create(
    semanticV2ToTiptap(
      canonical([{ kind: "text", text: "Keep selected words" }]),
    ),
  );
  try {
    editor.commands.setTextSelection({ from: 1, to: 5 });
    const before = editor.getJSON();
    const meta = JSON.stringify({
      id: "typo",
      tag: "hr",
      attrs: {},
      version: 2,
    });
    const html = `<div data-ritual-v2-atom="hr" data-ritual-v2-meta='${meta}'></div>`;
    expect(
      editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent),
    ).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    expect(editor.state.selection.from).toBe(1);
    expect(editor.state.selection.to).toBe(5);
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-paste");
  } finally {
    editor.destroy();
  }
});
it("keeps internal move identities only for the exact dragged Slice and clears copies or replacements", () => {
  const { editor, issues } = create(twoRules());
  try {
    const slice = editor.state.doc.slice(0, 1),
      plugin = ritualVisualV2TransactionKey.get(editor.state)!;
    const transform = (value: typeof slice) =>
      plugin.props.transformPasted!.call(plugin, value, editor.view, false);
    editor.view.dragging = { slice, move: true };
    plugin.props.handleDOMEvents!.drop!.call(
      plugin,
      editor.view,
      new MouseEvent("drop", { altKey: false, ctrlKey: false }) as DragEvent,
    );
    expect(transform(slice)).toBe(slice);
    const replaced = new (
      slice.constructor as typeof import("@tiptap/pm/model").Slice
    )(slice.content, slice.openStart, slice.openEnd);
    plugin.props.handleDOMEvents!.drop!.call(
      plugin,
      editor.view,
      new MouseEvent("drop", { altKey: false, ctrlKey: false }) as DragEvent,
    );
    const replacement = transform(replaced);
    expect(replacement).not.toBe(replaced);
    expect(replacement.content.firstChild!.attrs.id).toBeNull();
    editor.view.dragging = { slice, move: false };
    plugin.props.handleDOMEvents!.drop!.call(
      plugin,
      editor.view,
      new MouseEvent("drop", { altKey: true }) as DragEvent,
    );
    expect(transform(slice).content.firstChild!.attrs.id).toBeNull();
    expect(slice.content.firstChild!.attrs.id).toBe("Rule000000000001");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.view.dragging = null;
    editor.destroy();
  }
});
it("rejects a participant paste into an otherwise valid editable title", () => {
  const model = canonical([
    element("declareParticipant", "Decl000000000001", {
      role: "candidate",
      locale: "en",
      settings: createEnglishParticipantSettings({
        title: "Soror",
        preset: "she",
      }),
    }),
    element("title", "Head000000000001", { text: "Heading" }, [
      { kind: "text", text: "Heading" },
    ]),
  ]);
  const { editor, issues } = create(semanticV2ToTiptap(model));
  try {
    let position = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText) position = pos;
    });
    editor.commands.setTextSelection(position);
    const before = editor.getJSON(),
      meta = JSON.stringify({
        id: "Pers000000000001",
        tag: "person",
        attrs: { role: "candidate", form: "subject" },
        children: null,
        version: 2,
      });
    expect(
      editor.view.pasteHTML(
        `<span data-ritual-v2-inline="person" data-ritual-v2-meta='${meta}'>candidate</span>`,
        new Event("paste") as ClipboardEvent,
      ),
    ).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-paste");
  } finally {
    editor.destroy();
  }
});
it("allows a temporary missing declaration while keeping its invalid state out of Save until Undo", () => {
  const model = canonical([
    element("declareParticipant", "Decl000000000001", {
      role: "candidate",
      locale: "en",
      settings: createEnglishParticipantSettings({
        title: "Soror",
        preset: "she",
      }),
    }),
    element("note", "Note000000000001", {}, [
      element("person", "Pers000000000001", {
        role: "candidate",
        form: "subject",
      }),
    ]),
  ]);
  const { editor, issues } = create(semanticV2ToTiptap(model));
  try {
    editor.view.dispatch(editor.state.tr.delete(0, 1));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("invalid");
    expect(editor.commands.undo()).toBe(true);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});

it("cancels a queued composition flush after destruction and reports unavailable for the old view", async () => {
  const { editor, allocator, issues } = create(twoRules()),
    view = editor.view;
  view.dispatch(
    view.state.tr
      .setNodeAttribute(1, "id", "Rule000000000001")
      .setMeta("composition", 23),
  );
  expect(readRitualVisualV2Snapshot(view.state).status).toBe("busy");
  editor.destroy();
  await Promise.resolve();
  expect((await flushRitualVisualV2Snapshot(view)).status).toBe("unavailable");
  expect(allocator).not.toHaveBeenCalled();
  expect(issues).not.toHaveBeenCalled();
});

it("survives plugin-view recreation after plugin registration and removal", () => {
  const { editor, issues } = create(twoRules()),
    key = new PluginKey("syntheticAdditionalPlugin");
  try {
    editor.registerPlugin(new Plugin({ key }));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    editor.unregisterPlugin(key);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("attempts an automatically filtered deferred flush once rather than looping microtasks", async () => {
  let calls = 0;
  const blocker = Extension.create({
    name: "syntheticFlushBlocker",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) =>
            tr.getMeta(ritualVisualV2TransactionKey) === "flush"
              ? ++calls > 50
              : true,
        }),
      ];
    },
  });
  const { editor, issues } = create(twoRules(), [blocker]);
  try {
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(1, "id", "Rule000000000001")
        .setMeta("composition", 31),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(calls).toBe(1);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("busy");
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-metadata");
  } finally {
    editor.destroy();
  }
});
it("keeps an entirely non-history composition repair out of Undo", async () => {
  const { editor, issues } = create(twoRules());
  try {
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(1, "id", "Rule000000000001")
        .setMeta("composition", 32)
        .setMeta("addToHistory", false),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(editor.commands.undo()).toBe(false);
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it.each([false, true])(
  "uses the actual drop-time copy decision (Ctrl copy %s)",
  (copy) => {
    const { editor, issues } = create(twoRules());
    try {
      editor.commands.setNodeSelection(0);
      const view = editor.view,
        slice = editor.state.selection.content();
      view.dragging = { slice, move: true };
      view.posAtCoords = () => ({
        pos: copy ? 0 : view.state.doc.content.size,
        inside: -1,
      });
      const event = new MouseEvent("drop", {
        bubbles: true,
        cancelable: true,
        ctrlKey: copy,
      });
      Object.defineProperty(event, "dataTransfer", {
        value: { getData: () => "", types: [] },
      });
      view.dom.dispatchEvent(event);
      const ids = editor.getJSON().content!.map((node) => node.attrs!.id);
      if (copy) {
        expect(ids).toHaveLength(3);
        expect(ids[0]).not.toBe("Rule000000000001");
        expect(ids[1]).toBe("Rule000000000001");
        expect(ids[2]).toBe("Rule000000000002");
      } else expect(ids).toEqual(["Rule000000000002", "Rule000000000001"]);
      expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
      expect(issues).not.toHaveBeenCalled();
    } finally {
      editor.destroy();
    }
  },
);

it("uses a strict decoder that refuses any missing or duplicate metadata instead of minting a derived ID", () => {
  const prepared = twoRules();
  expect(() => semanticV2FromPreparedTiptap(prepared)).not.toThrow();
  const duplicate = structuredClone(prepared);
  duplicate.content![1].attrs!.id = "Rule000000000001";
  expect(() => semanticV2FromTiptap(duplicate)).not.toThrow();
  expect(() => semanticV2FromPreparedTiptap(duplicate)).toThrow(
    "Invalid prepared visual document",
  );
});
it("dispatches no flush for a valid snapshot or while native composition is active", async () => {
  const { editor, issues } = create(
      semanticV2ToTiptap(canonical([{ kind: "text", text: "Words" }])),
    ),
    listener = vi.fn();
  try {
    editor.on("transaction", listener);
    expect((await flushRitualVisualV2Snapshot(editor.view)).status).toBe(
      "valid",
    );
    expect(listener).not.toHaveBeenCalled();
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    listener.mockClear();
    expect((await flushRitualVisualV2Snapshot(editor.view)).status).toBe(
      "busy",
    );
    expect(listener).not.toHaveBeenCalled();
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("reports invalid metadata once when an ordinary programmatic edit introduces a corrupt ID", () => {
  const { editor, issues } = create(twoRules());
  try {
    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, "id", "typo"));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("invalid");
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-metadata");
    editor.commands.setNodeSelection(1);
    expect(issues).toHaveBeenCalledTimes(1);
  } finally {
    editor.destroy();
  }
});
it("keeps a pending composition flush live across plugin-view reconfiguration", async () => {
  const { editor, issues } = create(twoRules()),
    key = new PluginKey("syntheticPendingReconfigure");
  try {
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(1, "id", "Rule000000000001")
        .setMeta("composition", 41),
    );
    editor.registerPlugin(new Plugin({ key }));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    editor.unregisterPlugin(key);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("keeps original IDs when a custom dragCopies contract forces copy at drop time", () => {
  const copy = Extension.create({
    name: "syntheticCopyDrop",
    addProseMirrorPlugins() {
      return [new Plugin({ props: { dragCopies: () => true } })];
    },
  });
  const { editor, issues } = create(twoRules(), [copy]);
  try {
    editor.commands.setNodeSelection(0);
    const view = editor.view;
    view.dragging = { slice: editor.state.selection.content(), move: true };
    view.posAtCoords = () => ({ pos: 0, inside: -1 });
    const event = new MouseEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: { getData: () => "", types: [] },
    });
    view.dom.dispatchEvent(event);
    const ids = editor.getJSON().content!.map((node) => node.attrs!.id);
    expect(ids).toHaveLength(3);
    expect(ids[0]).not.toBe("Rule000000000001");
    expect(ids[1]).toBe("Rule000000000001");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("keeps text correct and IDs strict when deferred structural repairs cross separate history events", async () => {
  const { editor, allocator, issues } = create(
    semanticV2ToTiptap(canonical([{ kind: "text", text: "ABCD" }])),
  );
  try {
    editor.commands.setTextSelection(3);
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    expect(editor.commands.splitBlock()).toBe(true);
    editor.view.dispatch(
      editor.state.tr
        .insertText("X")
        .setMeta("composition", 42)
        .setTime(Date.now() + 1000),
    );
    editor.view.dom.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(editor.state.doc.textContent).toBe("ABXCD");
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    allocator.mockClear();
    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.textContent).toBe("ABCD");
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON().content).toHaveLength(1);
    expect(editor.state.doc.textContent).toBe("ABCD");
    expect(editor.commands.redo()).toBe(true);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.textContent).toBe("ABXCD");
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    // Deferred structure can outlive its originating event. Re-keying on history
    // traversal is intentional; only root-appended repairs claim zero allocation.
    expect(allocator.mock.calls.length).toBeGreaterThan(0);
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});

it("does not adopt newer content while an asynchronous flush request settles", async () => {
  const model = canonical([
      { kind: "text", text: "Words" },
      element("hr", "Rule000000000001"),
      element("hr", "Rule000000000002"),
    ]),
    { editor } = create(semanticV2ToTiptap(model));
  try {
    let target = 0;
    editor.state.doc.forEach((node, pos) => {
      if (node.attrs.id === "Rule000000000002") target = pos;
    });
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(target, "id", "Rule000000000001")
        .setMeta("composition", 51),
    );
    const pending = flushRitualVisualV2Snapshot(editor.view);
    editor.view.dispatch(editor.state.tr.insertText("New ", 1));
    expect((await pending).status).toBe("busy");
    expect(editor.state.doc.textContent).toBe("New Words");
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
  } finally {
    editor.destroy();
  }
});

it("deduplicates blocked automatic flushes across selection changes and plugin-view recreation", async () => {
  const attempts = vi.fn();
  const block = Extension.create({
    name: "persistentFlushBlock",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction(tr) {
            if (tr.getMeta(ritualVisualV2TransactionKey) !== "flush")
              return true;
            attempts();
            return false;
          },
        }),
      ];
    },
  });
  const { editor, issues } = create(twoRules(), [block]);
  try {
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(1, "id", "Rule000000000001")
        .setMeta("composition", 61),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    for (let i = 0; i < 3; i++) {
      const key = new PluginKey("reconfigureFlush" + i);
      editor.registerPlugin(new Plugin({ key }));
      editor.commands.setNodeSelection(i % 2);
      editor.unregisterPlugin(key);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    expect(attempts).toHaveBeenCalledTimes(1);
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-metadata");
  } finally {
    editor.destroy();
  }
});
it("reports an invalid-metadata transition once across edits, then reports a new invalid episode", () => {
  const { editor, issues } = create(twoRules());
  try {
    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, "id", "typo"));
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(0, "id", "another typo"),
    );
    const key = new PluginKey("reconfigureInvalid");
    editor.registerPlugin(new Plugin({ key }));
    editor.unregisterPlugin(key);
    expect(issues).toHaveBeenCalledTimes(1);
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(0, "id", "Rule000000000001")
        .setNodeAttribute(1, "id", "Rule000000000002"),
    );
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, "id", "typo"));
    expect(issues).toHaveBeenCalledTimes(2);
  } finally {
    editor.destroy();
  }
});

it("bounds a repair against another append plugin repeatedly corrupting its output", () => {
  let rewrites = 0;
  const corrupt = Extension.create({
    name: "syntheticRepairAdversary",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          appendTransaction(transactions, _old, next) {
            if (
              !transactions.some(
                (tr) => tr.getMeta(ritualVisualV2TransactionKey) === "repair",
              ) ||
              ++rewrites > 5
            )
              return null;
            return next.tr.setNodeAttribute(1, "id", "Rule000000000001");
          },
        }),
      ];
    },
  });
  const { editor, issues } = create(twoRules(), [corrupt]);
  try {
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(1, "id", "Rule000000000001"),
    );
    expect(rewrites).toBe(1);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe(
      "needs-repair",
    );
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-metadata");
  } finally {
    editor.destroy();
  }
});

it("conservatively rekeys a modifier-held forced move without leaving a copied source", () => {
  const forcedMove = Extension.create({
    name: "syntheticForcedMove",
    addProseMirrorPlugins() {
      return [new Plugin({ props: { dragCopies: () => false } })];
    },
  });
  const { editor, allocator, issues } = create(twoRules(), [forcedMove]);
  try {
    editor.commands.setNodeSelection(0);
    const view = editor.view;
    view.dragging = { slice: editor.state.selection.content(), move: true };
    view.posAtCoords = () => ({ pos: view.state.doc.content.size, inside: -1 });
    const event = new MouseEvent("drop", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    });
    Object.defineProperty(event, "dataTransfer", {
      value: { getData: () => "", types: [] },
    });
    view.dom.dispatchEvent(event);
    const ids = editor.getJSON().content!.map((node) => node.attrs!.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe("Rule000000000002");
    expect(ids[1]).not.toBe("Rule000000000001");
    expect(allocator).toHaveBeenCalledTimes(1);
    expect(readRitualVisualV2Snapshot(editor.state).status).toBe("valid");
    expect(issues).not.toHaveBeenCalled();
  } finally {
    editor.destroy();
  }
});
it("reports a rejected deferred repair once even when the flush root itself applies", async () => {
  const reject = Extension.create({
    name: "syntheticDeferredRepairRejector",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) =>
            tr.getMeta(ritualVisualV2TransactionKey) !== "repair",
        }),
      ];
    },
  });
  const { editor, issues } = create(twoRules(), [reject]);
  try {
    editor.view.dispatch(
      editor.state.tr
        .setNodeAttribute(1, "id", "Rule000000000001")
        .setMeta("composition", 71),
    );
    expect(issues).not.toHaveBeenCalled();
    expect((await flushRitualVisualV2Snapshot(editor.view)).status).toBe(
      "needs-repair",
    );
    expect(issues).toHaveBeenCalledExactlyOnceWith("invalid-metadata");
    expect((await flushRitualVisualV2Snapshot(editor.view)).status).toBe(
      "needs-repair",
    );
    expect(issues).toHaveBeenCalledTimes(1);
  } finally {
    editor.destroy();
  }
});
