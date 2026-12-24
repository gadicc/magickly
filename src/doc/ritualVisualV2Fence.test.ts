// @vitest-environment jsdom
import { Editor, type EditorOptions, Extension } from "@tiptap/core";
import { EditorState, NodeSelection, Plugin } from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import {
  createRitualVisualV2Fence,
  RitualVisualV2FenceError,
} from "./ritualVisualV2Fence";
import {
  prepareRitualVisualV2,
  prepareRitualVisualV2Restore,
} from "./ritualVisualV2Mount";
import { parseRitualSemanticV2Json } from "./semanticV2";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const cleanup: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) close();
  document.body.replaceChildren();
});
const model = parseRitualSemanticV2Json(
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
)!;
function fixture(
  kind: "source" | "recovery" = "source",
  shape: "title" | "empty" | "invalid" = "title",
) {
  const fence = createRitualVisualV2Fence(),
    host = document.createElement("div");
  document.body.append(host);
  let current = true,
    input = true,
    independent = true,
    sawConstruction = false;
  const transactions = vi.fn();
  const options = {
    element: host,
    label: "Synthetic Visual",
    current: () => current,
    inputFence: fence.plugin,
    createEditor: (options: Partial<EditorOptions>) =>
      new Editor({
        ...options,
        extensions: [
          ...options.extensions!,
          Extension.create({
            name: "independentGuard",
            addProseMirrorPlugins: () => [
              new Plugin({
                props: { editable: () => independent },
                view(view) {
                  sawConstruction = view.state.plugins.includes(fence.plugin);
                  return {};
                },
              }),
            ],
          }),
        ],
        onTransaction: (event) => {
          transactions();
          options.onTransaction?.(event);
        },
      }),
  };
  const documentModel =
    shape === "empty"
      ? parseRitualSemanticV2Json(
          JSON.stringify({ format: "magickli-ritual", version: 2, nodes: [] }),
        )!
      : model;
  let prepared;
  if (kind === "recovery") {
    const boot = prepareRitualVisualV2(documentModel, {
      ...options,
      inputFence: undefined,
    });
    if (boot.status !== "ready") throw Error("Expected fixture Main");
    if (shape === "invalid")
      boot.editor.view.dispatch(boot.editor.state.tr.delete(2, 7));
    const recovery = inspectRitualVisualV2Capture(boot.editor.state).recovery!;
    boot.dispose();
    prepared = prepareRitualVisualV2Restore(recovery, options);
  } else prepared = prepareRitualVisualV2(documentModel, options);
  if (prepared.status !== "ready") throw Error("Expected actual Main");
  cleanup.push(prepared.dispose);
  const editor = prepared.editor,
    view = editor.view;
  const snapshot = () => ({ state: view.state });
  const guard = { matches: () => input };
  return {
    editor,
    view,
    fence,
    prepared,
    snapshot,
    transactions,
    construction: () => sawConstruction,
    lock: () => fence.lock(view, snapshot(), () => current, guard),
    lose: () => {
      current = false;
    },
    input: () => {
      input = false;
    },
    disable: () => {
      independent = false;
      view.updateState(view.state);
    },
  };
}
it.each(["source", "recovery"] as const)(
  "installs the fence at actual %s Main construction and preserves the exact state",
  (kind) => {
    const f = fixture(kind);
    expect(f.construction()).toBe(true);
    expect(
      f.view.dom.querySelector("input, textarea, select, button"),
    ).toBeNull();
    expect(f.view.editable).toBe(false);
    expect(f.prepared.activate()).toBe(true);
    const state = f.view.state;
    f.transactions.mockClear();
    const held = f.lock();
    expect(held).not.toBeNull();
    expect(f.view.editable).toBe(false);
    expect(f.view.dom.getAttribute("contenteditable")).toBe("false");
    expect(f.fence.isHeld(f.view.state)).toBe(true);
    expect(f.view.state).toBe(state);
    expect(f.transactions).not.toHaveBeenCalled();
    expect(held!.release()).toBe(true);
    expect(f.view.editable).toBe(true);
    expect(f.view.state).toBe(state);
    expect(f.transactions).not.toHaveBeenCalled();
  },
);
it("preserves independent editable guards before lock, during lock and on release", () => {
  const f = fixture();
  f.prepared.activate();
  const held = f.lock()!;
  expect(held).not.toBeNull();
  f.editor.setEditable(true, false);
  expect(f.view.editable).toBe(false);
  f.disable();
  expect(held.release()).toBe(true);
  expect(f.view.editable).toBe(false);
  expect(f.editor.options.editable).toBe(true);
  expect(f.lock()).toBeNull();
});
it("stale release cannot unlock a newer acquisition", () => {
  const f = fixture();
  f.prepared.activate();
  const first = f.lock()!;
  expect(first.release()).toBe(true);
  const second = f.lock()!;
  expect(first.release()).toBe(true);
  expect(f.fence.isHeld(f.view.state)).toBe(true);
  expect(f.view.editable).toBe(false);
  expect(second.release()).toBe(true);
});
it.each(["scope", "input", "document"] as const)(
  "rechecks %s after refresh and releases its token",
  (change) => {
    const f = fixture();
    f.prepared.activate();
    const update = f.view.updateState.bind(f.view);
    let once = false;
    vi.spyOn(f.view, "updateState").mockImplementation((state) => {
      update(state);
      if (once) return;
      once = true;
      if (change === "scope") f.lose();
      else if (change === "input") f.input();
      else f.view.dispatch(f.view.state.tr.insertText(" changed", 2));
    });
    expect(f.lock()).toBeNull();
    expect(f.fence.isHeld(f.view.state)).toBe(false);
    expect(f.view.editable).toBe(true);
  },
);
it("uses no transaction, so a plugin veto cannot prevent lock or release", () => {
  const f = fixture();
  f.prepared.activate();
  const veto = new Plugin({ filterTransaction: () => false });
  f.editor.registerPlugin(veto);
  const state = f.view.state,
    dispatch = vi.spyOn(f.view, "dispatch");
  const held = f.lock();
  expect(held).not.toBeNull();
  expect(held!.release()).toBe(true);
  expect(dispatch).not.toHaveBeenCalled();
  expect(f.view.state).toBe(state);
});
it("retains a verified release retry after refresh throws before changing the DOM", () => {
  const f = fixture();
  f.prepared.activate();
  const held = f.lock()!;
  const update = vi.spyOn(f.view, "updateState").mockImplementation(() => {
    throw Error("Synthetic refresh");
  });
  expect(held.release()).toBe(false);
  expect(f.view.editable).toBe(false);
  update.mockRestore();
  expect(held.release()).toBe(true);
  expect(f.view.editable).toBe(true);
});
it("releases a lock when the first refresh throws after applying", () => {
  const f = fixture();
  f.prepared.activate();
  const update = f.view.updateState.bind(f.view);
  let once = false;
  vi.spyOn(f.view, "updateState").mockImplementation((state) => {
    update(state);
    if (!once) {
      once = true;
      throw Error("Synthetic after refresh");
    }
  });
  expect(f.lock()).toBeNull();
  expect(f.fence.isHeld(f.view.state)).toBe(false);
  expect(f.view.editable).toBe(true);
});
it("keeps a held guard through full EditorState replacement and preserves that new state on release", () => {
  const f = fixture();
  f.prepared.activate();
  const held = f.lock()!;
  const old = f.view.state;
  const state = EditorState.create({
    schema: old.schema,
    doc: old.doc,
    plugins: old.plugins,
  });
  f.view.updateState(state);
  expect(f.view.editable).toBe(false);
  expect(held.release()).toBe(true);
  expect(f.view.state).toBe(state);
  expect(f.view.editable).toBe(true);
});
it("refuses a removed fence and a drag in flight", () => {
  const f = fixture();
  f.prepared.activate();
  f.view.updateState(
    f.view.state.reconfigure({
      plugins: f.view.state.plugins.filter((p) => p !== f.fence.plugin),
    }),
  );
  expect(f.fence.isHeld(f.view.state)).toBe(false);
  expect(f.lock()).toBeNull();
  const g = fixture();
  g.prepared.activate();
  g.view.dragging = { slice: g.view.state.doc.slice(0), move: true };
  expect(g.lock()).toBeNull();
  expect(g.view.editable).toBe(true);
});

it("a failed acquisition refresh performs only one verified release attempt", () => {
  const f = fixture();
  f.prepared.activate();
  const update = f.view.updateState.bind(f.view);
  let calls = 0;
  vi.spyOn(f.view, "updateState").mockImplementation((state) => {
    calls++;
    if (calls === 1) {
      update(state);
      f.input();
    } else throw Error("Synthetic release refresh failure");
  });
  expect(() => f.lock()).toThrow(RitualVisualV2FenceError);
  expect(calls).toBe(2);
  expect(f.view.editable).toBe(false);
});
it("releases after actual external Editor destruction removes its view DOM", () => {
  const f = fixture();
  f.prepared.activate();
  const held = f.lock()!;
  const dom = f.view.dom;
  f.editor.destroy();
  expect(dom.isConnected).toBe(false);
  expect(held.release()).toBe(true);
  f.prepared.dispose();
  expect(held.release()).toBe(true);
});

it.each(["empty", "emptyRecovery", "invalid", "nodeSelection"] as const)(
  "fences actual %s Main without text/child mutations or state replacement",
  (shape) => {
    const kind =
      shape === "invalid" || shape === "emptyRecovery" ? "recovery" : "source";
    const documentShape =
      shape === "empty" || shape === "emptyRecovery"
        ? "empty"
        : shape === "invalid"
          ? "invalid"
          : "title";
    const f = fixture(kind, documentShape);
    if (shape === "invalid") expect(f.prepared.restoredAs).toBe("invalid");
    expect(f.prepared.activate()).toBe(true);
    if (shape === "nodeSelection")
      f.view.dispatch(
        f.view.state.tr.setSelection(NodeSelection.create(f.view.state.doc, 0)),
      );
    const state = f.view.state,
      raw = inspectRitualVisualV2Capture(state).rawJson;
    const observer = new MutationObserver(() => {});
    observer.observe(f.view.dom, {
      subtree: true,
      characterData: true,
      childList: true,
    });
    try {
      f.transactions.mockClear();
      const held = f.lock();
      expect(held).not.toBeNull();
      expect(observer.takeRecords()).toHaveLength(0);
      expect(held!.release()).toBe(true);
      expect(observer.takeRecords()).toHaveLength(0);
      expect(f.view.state).toBe(state);
      expect(inspectRitualVisualV2Capture(f.view.state).rawJson).toBe(raw);
      expect(f.transactions).not.toHaveBeenCalled();
    } finally {
      observer.disconnect();
    }
  },
);
