// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, expect, it, vi } from "vitest";
import { captureRitualVisualRecovery } from "./ritualVisualRecovery";
import { prepareRitualVisualV2Restore } from "./ritualVisualV2Mount";
import { readRitualVisualV2Snapshot } from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0))
    if (!editor.isDestroyed) editor.destroy();
  document.body.replaceChildren();
});
function parent() {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}
function create(empty = false) {
  const model = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: empty
        ? []
        : [
            {
              kind: "element",
              tag: "title",
              id: "Head000000000001",
              attrs: { text: "Words" },
              children: [{ kind: "text", text: "Words" }],
            },
          ],
    }),
  )!;
  const editor = new Editor({
    element: parent(),
    extensions: createRitualVisualV2EditorExtensions(),
    content: semanticV2ToTiptap(model),
  });
  editors.push(editor);
  return editor;
}
it("proves actual raw recovery before activation with zero initial edit echoes", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    updated = vi.fn();
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate: updated,
  });
  expect(restored.status).toBe("ready");
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  expect(restored.restoredAs).toBe("valid");
  expect(restored.editor.getJSON()).toEqual(original.getJSON());
  expect(restored.editor.isEditable).toBe(false);
  expect(restored.editor.view.dom.getAttribute("aria-readonly")).toBe("true");
  expect(updated).not.toHaveBeenCalled();
  expect(restored.activate()).toBe(true);
  expect(updated).not.toHaveBeenCalled();
  expect(restored.editor.view.dom.getAttribute("aria-readonly")).toBe("false");
});
it("restores a cleared title as invalid editable recovery instead of replacing it with last-valid content", () => {
  const original = create();
  original.view.dispatch(original.state.tr.delete(2, 7));
  const recovery = captureRitualVisualRecovery(original.state.doc)!;
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  expect(restored.status).toBe("ready");
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  expect(restored.restoredAs).toBe("invalid");
  expect(restored.editor.getJSON()).toEqual(original.getJSON());
  expect(readRitualVisualV2Snapshot(restored.editor.state).status).toBe(
    "invalid",
  );
  expect(restored.activate()).toBe(true);
  restored.editor.view.dispatch(
    restored.editor.state.tr.insertText("Fixed", 2),
  );
  expect(readRitualVisualV2Snapshot(restored.editor.state).status).toBe(
    "valid",
  );
});
it("rejects corrupt or unsettled recovery before constructing any editor", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    createEditor = vi.fn();
  const missing = JSON.parse(recovery.editorJson);
  missing.content[0].attrs.id = null;
  for (const editorJson of ["{incomplete", JSON.stringify(missing)]) {
    expect(
      prepareRitualVisualV2Restore(
        { ...recovery, editorJson },
        {
          element: parent(),
          label: "Synthetic visual ritual",
          current: () => true,
          createEditor,
        },
      ),
    ).toEqual({ status: "unsupported" });
  }
  expect(createEditor).not.toHaveBeenCalled();
});
it("rejects an independently valid but lossy actual PM load and destroys it", () => {
  const original = create(),
    other = create(true),
    recovery = captureRitualVisualRecovery(original.state.doc)!;
  let loaded: Editor | undefined;
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
    createEditor(options) {
      loaded = new Editor({ ...options, content: other.getJSON() });
      editors.push(loaded);
      return loaded;
    },
  });
  expect(restored).toEqual({ status: "unsupported" });
  expect(loaded!.isDestroyed).toBe(true);
  expect(JSON.parse(recovery.editorJson)).toEqual(original.getJSON());
});
it("refuses activation after controller removal", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!;
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  restored.editor.view.updateState(
    restored.editor.state.reconfigure({ plugins: [] }),
  );
  expect(restored.canActivate()).toBe(false);
  expect(restored.activate()).toBe(false);
  expect(restored.editor.isDestroyed).toBe(true);
});
it("preserves empty semantic content through actual recovery loading", () => {
  const original = create(true),
    recovery = captureRitualVisualRecovery(original.state.doc)!;
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  expect(restored.restoredAs).toBe("valid");
  expect(restored.editor.getJSON()).toEqual(original.getJSON());
});

it("cleans its own container after a partial constructor failure without erasing host content", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    host = parent();
  host.textContent = "Host-owned placeholder";
  const before = host.innerHTML;
  expect(
    prepareRitualVisualV2Restore(recovery, {
      element: host,
      label: "Synthetic visual ritual",
      current: () => true,
      createEditor(options) {
        (options.element as HTMLElement).append(document.createElement("span"));
        throw Error("Synthetic partial construction failure");
      },
    }),
  ).toEqual({ status: "unsupported" });
  expect(host.innerHTML).toBe(before);
});
it("destroys an actual editor and its owned container if generation changes during construction", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    host = parent();
  let current = true,
    loaded: Editor | undefined;
  expect(
    prepareRitualVisualV2Restore(recovery, {
      element: host,
      label: "Synthetic visual ritual",
      current: () => current,
      createEditor(options) {
        loaded = new Editor(options);
        editors.push(loaded);
        current = false;
        return loaded;
      },
    }),
  ).toEqual({ status: "unsupported" });
  expect(loaded!.isDestroyed).toBe(true);
  expect(host.children).toHaveLength(0);
});
it("refuses a programmatic document change while the restored pane is read-only", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!;
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  restored.editor.view.dispatch(
    restored.editor.state.tr.insertText("Extra", 2),
  );
  expect(restored.canActivate()).toBe(false);
  expect(restored.activate()).toBe(false);
  expect(restored.editor.isDestroyed).toBe(true);
});
it("disposes an activation-time mutation without publishing an initial edit", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    updated = vi.fn();
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate: updated,
    createEditor(options) {
      const editor = new Editor(options),
        setEditable = editor.setEditable.bind(editor);
      editors.push(editor);
      editor.setEditable = (editable, emitUpdate) => {
        setEditable(editable, emitUpdate);
        if (editable)
          editor.view.dispatch(editor.state.tr.insertText("Unexpected", 2));
      };
      return editor;
    },
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  expect(restored.activate()).toBe(false);
  expect(restored.editor.isDestroyed).toBe(true);
  expect(updated).not.toHaveBeenCalled();
});

it("destroys a partially activated editor if setEditable throws after applying", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    host = parent();
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: host,
    label: "Synthetic visual ritual",
    current: () => true,
    createEditor(options) {
      const editor = new Editor(options),
        setEditable = editor.setEditable.bind(editor);
      editors.push(editor);
      editor.setEditable = (editable, emitUpdate) => {
        setEditable(editable, emitUpdate);
        if (editable) throw Error("Synthetic post-activation failure");
      };
      return editor;
    },
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  expect(restored.activate()).toBe(false);
  expect(restored.editor.isDestroyed).toBe(true);
  expect(host.children).toHaveLength(0);
});

it("observes active document changes even when a command suppresses Tiptap update events", () => {
  const original = create(),
    empty = create(true),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    updated = vi.fn();
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate: updated,
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  expect(restored.activate()).toBe(true);
  restored.editor.commands.setContent(empty.getJSON(), {
    emitUpdate: false,
    errorOnInvalidContent: true,
  });
  expect(updated).toHaveBeenCalledTimes(1);
  expect(restored.editor.getJSON()).toEqual(empty.getJSON());
});
it("notifies when synthetic composition settles without a document change", async () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    statuses: string[] = [];
  let live: Editor | undefined;
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: parent(),
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate() {
      statuses.push(readRitualVisualV2Snapshot(live!.state).status);
    },
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  live = restored.editor;
  editors.push(live);
  expect(restored.activate()).toBe(true);
  live.commands.setTextSelection(2);
  const before = live.state.doc;
  live.view.dom.dispatchEvent(new CompositionEvent("compositionstart"));
  live.view.dispatch(live.state.tr.setMeta("composition", 1));
  expect(readRitualVisualV2Snapshot(live.state).status).toBe("busy");
  live.view.dom.dispatchEvent(new CompositionEvent("compositionend"));
  await vi.waitFor(() => expect(statuses.at(-1)).toBe("valid"));
  expect(statuses).toEqual(["busy", "valid"]);
  expect(live.state.doc).toBe(before);
});

it("keeps disposal terminal even when editor destruction throws", () => {
  const original = create(),
    recovery = captureRitualVisualRecovery(original.state.doc)!,
    updated = vi.fn(),
    host = parent();
  const restored = prepareRitualVisualV2Restore(recovery, {
    element: host,
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate: updated,
  });
  if (restored.status !== "ready") throw Error("Expected ready");
  editors.push(restored.editor);
  const destroy = restored.editor.destroy.bind(restored.editor);
  restored.editor.destroy = () => {
    throw Error("Synthetic destroy failure");
  };
  try {
    restored.dispose();
    expect(host.children).toHaveLength(0);
    expect(restored.canActivate()).toBe(false);
    expect(restored.activate()).toBe(false);
    restored.editor.view.dispatch(
      restored.editor.state.tr.insertText("Extra", 2),
    );
    expect(updated).not.toHaveBeenCalled();
  } finally {
    restored.editor.destroy = destroy;
    destroy();
  }
});
