// @vitest-environment jsdom
import { Editor, Extension } from "@tiptap/core";
import { EditorState, Plugin, TextSelection } from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { createRitualVisualV2Fence } from "./ritualVisualV2Fence";
import { observeRitualVisualV2Input } from "./ritualVisualV2Input";
import {
  readRitualVisualV2Snapshot,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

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
function fixture() {
  let current = true;
  const host = document.createElement("div");
  document.body.append(host);
  const fence = createRitualVisualV2Fence();
  const editor = new Editor({
    element: host,
    content: semanticV2ToTiptap(model),
    extensions: [
      ...createRitualVisualV2EditorExtensions(),
      Extension.create({
        name: "syntheticFence",
        addProseMirrorPlugins: () => [fence.plugin],
      }),
    ],
  });
  const view = editor.view,
    input = observeRitualVisualV2Input(view, () => current);
  cleanup.push(() => {
    input.dispose();
    if (!editor.isDestroyed) editor.destroy();
  });
  const controller = new AbortController();
  return {
    editor,
    view,
    fence,
    input,
    controller,
    signal: controller.signal,
    lose: () => {
      current = false;
    },
  };
}
it("observes actual PM, blurs while editable, checks strict data, fences and releases", async () => {
  const f = fixture();
  f.view.focus();
  expect(f.view.dom.contains(document.activeElement)).toBe(true);
  const doc = f.view.state.doc,
    snapshot = await f.input.prepareToDestroy(f.signal);
  expect(snapshot).not.toBeNull();
  expect(snapshot!.state.doc).toBe(doc);
  expect(JSON.parse(snapshot!.documentJson)).toEqual(model);
  expect(snapshot!.rawJson).toBe(snapshot!.recovery.editorJson);
  expect(f.view.dom.contains(document.activeElement)).toBe(false);
  const guard = f.input.guardForFence(f.fence);
  expect(guard.matches(snapshot!)).toBe(true);
  const held = f.fence.lock(f.view, snapshot!, () => true, guard);
  expect(held).not.toBeNull();
  expect(f.view.editable).toBe(false);
  expect(guard.matches(snapshot!)).toBe(true);
  expect(held!.release()).toBe(true);
  expect(f.view.editable).toBe(true);
  expect(f.view.state.doc).toBe(doc);
});
it("captures synchronous blur input before making its departure snapshot", async () => {
  const f = fixture();
  f.view.dom.addEventListener(
    "blur",
    () => f.view.dispatch(f.view.state.tr.insertText(" final", 2)),
    { once: true },
  );
  f.view.focus();
  const snapshot = await f.input.prepareToDestroy(f.signal);
  expect(snapshot?.rawJson).toContain("final");
  expect(snapshot?.state.doc).toBe(f.view.state.doc);
});
it("remembers late public input across repeated checks and cannot lock stale data", async () => {
  const f = fixture(),
    pending = f.input.prepareToDestroy(f.signal);
  pending.then(() =>
    f.view.dom.dispatchEvent(new InputEvent("input", { bubbles: true })),
  );
  const snapshot = await pending;
  expect(snapshot).not.toBeNull();
  const guard = f.input.guardForFence(f.fence);
  expect(guard.matches(snapshot!)).toBe(false);
  expect(guard.matches(snapshot!)).toBe(false);
  expect(f.fence.lock(f.view, snapshot!, () => true, guard)).toBeNull();
  expect(f.view.editable).toBe(true);
});
it("drains pending DOM records without blessing the next check", async () => {
  const f = fixture(),
    snapshot = await f.input.prepareToDestroy(f.signal);
  f.view.dom.append(document.createTextNode(" pending"));
  expect(f.input.matches(snapshot!)).toBe(false);
  expect(f.input.matches(snapshot!)).toBe(false);
});
it("refuses content and selection changes after proof delivery", async () => {
  const f = fixture(),
    snapshot = await f.input.prepareToDestroy(f.signal);
  f.view.dispatch(
    f.view.state.tr.setSelection(TextSelection.create(f.view.state.doc, 3)),
  );
  expect(f.input.matches(snapshot!)).toBe(false);
  const newer = await f.input.prepareToDestroy(f.signal);
  f.view.dispatch(f.view.state.tr.insertText(" changed", 2));
  expect(f.input.matches(newer!)).toBe(false);
});
it("refuses state reconfiguration and allows a new observation of the same live view", async () => {
  const f = fixture(),
    snapshot = await f.input.prepareToDestroy(f.signal);
  const plugin = new Plugin({ props: { dragCopies: () => true } });
  f.editor.registerPlugin(plugin);
  expect(f.input.matches(snapshot!)).toBe(false);
  const next = await f.input.prepareToDestroy(f.signal);
  expect(next).not.toBeNull();
  expect(f.input.matches(next!)).toBe(true);
});
it("refuses a replaced metadata controller even with identical document data", async () => {
  const f = fixture(),
    snapshot = await f.input.prepareToDestroy(f.signal);
  f.editor.unregisterPlugin(ritualVisualV2TransactionKey);
  expect(f.input.matches(snapshot!)).toBe(false);
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
});
it("aborts the quiet wait and retires an already delivered proof on abort", async () => {
  const f = fixture(),
    pending = f.input.prepareToDestroy(f.signal);
  f.controller.abort();
  expect(await pending).toBeNull();
  const g = fixture(),
    snapshot = await g.input.prepareToDestroy(g.signal);
  g.controller.abort();
  expect(g.input.matches(snapshot!)).toBe(false);
});
it("disposal resolves outstanding work and invalidates old proof", async () => {
  const f = fixture(),
    pending = f.input.prepareToDestroy(f.signal);
  f.input.dispose();
  expect(await pending).toBeNull();
  const g = fixture(),
    snapshot = await g.input.prepareToDestroy(g.signal);
  g.input.dispose();
  expect(g.input.matches(snapshot!)).toBe(false);
  expect(await g.input.prepareToDestroy(g.signal)).toBeNull();
});
it("bounds continuous public input and keeps the actual view editable", async () => {
  const f = fixture(),
    interval = setInterval(
      () =>
        f.view.dom.dispatchEvent(new InputEvent("input", { bubbles: true })),
      20,
    );
  try {
    expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  } finally {
    clearInterval(interval);
  }
  expect(f.view.editable).toBe(true);
});
it("refuses active composition, scope loss, detached views and invalid data", async () => {
  const f = fixture();
  f.view.dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  const g = fixture();
  g.lose();
  expect(await g.input.prepareToDestroy(g.signal)).toBeNull();
  const h = fixture();
  h.view.dom.remove();
  expect(await h.input.prepareToDestroy(h.signal)).toBeNull();
  const j = fixture();
  j.view.dispatch(j.view.state.tr.delete(2, 7));
  expect(await j.input.prepareToDestroy(j.signal)).toBeNull();
});

it("waits beyond PM's 200ms fallback window and includes delayed actual input", async () => {
  const f = fixture();
  f.view.dom.dispatchEvent(
    new KeyboardEvent("keydown", { key: "a", keyCode: 65, bubbles: true }),
  );
  const late = setTimeout(
    () => f.view.dispatch(f.view.state.tr.insertText(" delayed", 2)),
    200,
  );
  try {
    const pending = f.input.prepareToDestroy(f.signal);
    const early = await Promise.race([
      pending.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 220)),
    ]);
    expect(early).toBe(false);
    const snapshot = await pending;
    expect(snapshot?.rawJson).toContain("delayed");
    expect(f.input.matches(snapshot!)).toBe(true);
  } finally {
    clearTimeout(late);
  }
});
it("refuses an in-flight drag and invalidates a delivered proof on drag activity", async () => {
  const f = fixture(),
    snapshot = await f.input.prepareToDestroy(f.signal);
  f.view.dragging = { slice: f.view.state.doc.slice(0), move: true };
  expect(f.input.matches(snapshot!)).toBe(false);
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  f.view.dragging = null;
  f.view.dom.dispatchEvent(new Event("dragend", { bubbles: true }));
  expect(f.input.matches(snapshot!)).toBe(false);
});

it("refuses invalid data before blurring or scheduling its quiet wait", async () => {
  const f = fixture();
  f.view.dispatch(f.view.state.tr.delete(2, 7));
  f.view.focus();
  const blur = vi.spyOn(f.view.dom, "blur");
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  expect(blur).not.toHaveBeenCalled();
  expect(f.view.dom.contains(document.activeElement)).toBe(true);
});

it("keeps departure single-flight and retires its prior delivered proof on the next attempt", async () => {
  const f = fixture(),
    first = await f.input.prepareToDestroy(f.signal);
  expect(f.input.matches(first!)).toBe(true);
  const controller = new AbortController();
  const second = f.input.prepareToDestroy(controller.signal);
  expect(f.input.matches(first!)).toBe(false);
  expect(
    await f.input.prepareToDestroy(new AbortController().signal),
  ).toBeNull();
  controller.abort();
  expect(await second).toBeNull();
  expect(f.input.matches(first!)).toBe(false);
});
it("bounds a wait with paused animation frames without freezing Main", async () => {
  const f = fixture();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 9191);
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  expect(f.view.editable).toBe(true);
});

it("refuses unscheduled metadata repair before blurring without dispatching a repair", async () => {
  const f = fixture(),
    state = f.view.state;
  const doc = state.tr.setNodeAttribute(0, "id", null).doc;
  f.view.updateState(
    EditorState.create({ schema: state.schema, doc, plugins: state.plugins }),
  );
  expect(readRitualVisualV2Snapshot(f.view.state).status).toBe("needs-repair");
  f.view.focus();
  const blur = vi.spyOn(f.view.dom, "blur"),
    dispatch = vi.spyOn(f.view, "dispatch");
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  expect(blur).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});

it("observes a busy composition settling through the actual metadata timer during quiet", async () => {
  const f = fixture();
  f.view.dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  f.view.dispatch(
    f.view.state.tr.insertText(" composed", 2).setMeta("composition", 987),
  );
  f.view.dom.dispatchEvent(
    new CompositionEvent("compositionend", { bubbles: true }),
  );
  expect(f.view.composing).toBe(false);
  expect(readRitualVisualV2Snapshot(f.view.state).status).toBe("busy");
  const before = f.view.state;
  const snapshot = await f.input.prepareToDestroy(f.signal);
  expect(snapshot).not.toBeNull();
  expect(snapshot!.state).toBe(f.view.state);
  expect(snapshot!.state).not.toBe(before);
  expect(snapshot!.rawJson).toContain("composed");
  expect(f.input.matches(snapshot!)).toBe(true);
});
it("refuses an unavailable controller before blurring while retaining focus", async () => {
  const f = fixture();
  f.editor.unregisterPlugin(ritualVisualV2TransactionKey);
  expect(readRitualVisualV2Snapshot(f.view.state).status).toBe("unavailable");
  f.view.focus();
  const blur = vi.spyOn(f.view.dom, "blur");
  expect(await f.input.prepareToDestroy(f.signal)).toBeNull();
  expect(blur).not.toHaveBeenCalled();
  expect(f.view.dom.contains(document.activeElement)).toBe(true);
});
