// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { checkRitualVisualV2Save } from "./ritualVisualV2Save";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const editors: Editor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
function fixture() {
  let current = true;
  const element = document.createElement("div");
  document.body.append(element);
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
  const editor = new Editor({
    element,
    extensions: createRitualVisualV2EditorExtensions(),
    content: semanticV2ToTiptap(model),
  });
  editors.push(editor);
  return {
    editor,
    check: () => checkRitualVisualV2Save(editor.view, () => current),
    replace: () => {
      current = false;
    },
  };
}
it("checks actual strict PM semantic JSON and exact raw recovery without a source projection", async () => {
  const f = fixture(),
    r = await f.check();
  expect(r.kind).toBe("valid");
  if (r.kind !== "valid") throw Error("Expected proof");
  expect(r.value.current()).toBe(true);
  expect(JSON.parse(r.value.documentJson).nodes[0].attrs.text).toBe("Words");
  expect(r.value.rawJson).toBe(r.value.recovery.editorJson);
  expect(r.value).not.toHaveProperty("snapshot");
});
it("denies invalid actual raw even though it can be restored for later correction", async () => {
  const f = fixture();
  f.editor.view.dispatch(f.editor.state.tr.delete(2, 7));
  expect((await f.check()).kind).toBe("invalid");
});
it("rejects an actor replacement after proof delivery", async () => {
  const f = fixture(),
    r = await f.check();
  if (r.kind !== "valid") throw Error("Expected proof");
  f.replace();
  expect(r.value.current()).toBe(false);
});
it("rejects a physical doc change after proof delivery, including before caller await resumes", async () => {
  const f = fixture();
  const pending = f.check();
  pending.then(() =>
    f.editor.view.dispatch(f.editor.state.tr.insertText(" new", 7)),
  );
  const r = await pending;
  if (r.kind !== "valid") throw Error("Expected delivered proof");
  expect(r.value.current()).toBe(false);
});
it("rejects a replaced controller with the same document object", async () => {
  const f = fixture(),
    r = await f.check();
  if (r.kind !== "valid") throw Error("Expected proof");
  f.editor.view.updateState(
    f.editor.state.reconfigure({
      plugins: f.editor.state.plugins.filter(
        (p) => p !== ritualVisualV2TransactionKey.get(f.editor.state),
      ),
    }),
  );
  expect(r.value.current()).toBe(false);
});
it("refuses synthetic active composition without dispatching metadata", async () => {
  const f = fixture();
  f.editor.view.dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  const dispatch = vi.spyOn(f.editor.view, "dispatch");
  expect((await f.check()).kind).toBe("busy");
  expect(dispatch).not.toHaveBeenCalled();
});
it("denies destroyed editors and catches a failed actor guard", async () => {
  const f = fixture();
  f.editor.destroy();
  expect((await f.check()).kind).toBe("unavailable");
  const g = fixture();
  expect(
    (
      await checkRitualVisualV2Save(g.editor.view, () => {
        throw Error("Synthetic guard failure");
      })
    ).kind,
  ).toBe("unavailable");
});

function prepareMissingId(editor: Editor) {
  const state = editor.state,
    doc = state.tr.setNodeAttribute(0, "id", null).doc;
  editor.view.updateState(
    EditorState.create({ schema: state.schema, doc, plugins: state.plugins }),
  );
}
it("waits for actual metadata settlement and includes repaired IDs in the sealed recovery", async () => {
  const f = fixture();
  prepareMissingId(f.editor);
  const r = await f.check();
  expect(r.kind).toBe("valid");
  if (r.kind !== "valid") throw Error("Expected repaired proof");
  expect(r.value.rawJson).not.toContain('"id":null');
  expect(r.value.current()).toBe(true);
});
it("refuses a content edit during asynchronous metadata settlement", async () => {
  const f = fixture();
  prepareMissingId(f.editor);
  const checking = f.check();
  f.editor.view.dispatch(f.editor.state.tr.insertText(" during wait", 2));
  expect((await checking).kind).toBe("busy");
});
it("refuses a changed tree in the inner flush delivery gap before helper inspection", async () => {
  const f = fixture();
  queueMicrotask(() =>
    f.editor.view.dispatch(f.editor.state.tr.insertText(" queued", 2)),
  );
  expect((await f.check()).kind).toBe("busy");
});
it("keeps a current proof after two rejected paste candidates evict the semantic cache", async () => {
  const f = fixture(),
    proof = await f.check();
  if (proof.kind !== "valid") throw Error("Expected proof");
  const doc = f.editor.state.doc;
  for (const tag of ["unknownA", "unknownB"]) {
    f.editor.view.dispatch(
      f.editor.state.tr
        .setNodeAttribute(0, "tag", tag)
        .setMeta("uiEvent", "paste"),
    );
  }
  expect(f.editor.state.doc).toBe(doc);
  expect(proof.value.current()).toBe(true);
});
