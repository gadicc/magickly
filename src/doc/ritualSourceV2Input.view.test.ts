// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it } from "vitest";
import { ritualSourceIdentityHistory } from "./ritualSourceIdentities";
import { createRitualSourceV2Fence } from "./ritualSourceV2Fence";
import { observeRitualSourceV2Input } from "./ritualSourceV2Input";

// Public layout methods omitted by jsdom. This tests actual CM redraw and
// measurement scheduling, not browser layout, native composition or EditContext.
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
  for (const dispose of cleanup.splice(0)) dispose();
  document.body.replaceChildren();
});
function fixture() {
  const parent = document.createElement("div");
  document.body.append(parent);
  const fence = createRitualSourceV2Fence();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: "Words",
      extensions: [
        ritualSourceIdentityHistory,
        fence.extension,
        EditorView.contentAttributes.of({ tabindex: "0" }),
      ],
    }),
  });
  const quiet = observeRitualSourceV2Input(view, () => true);
  cleanup.push(() => {
    quiet.dispose();
    view.destroy();
  });
  return { view, fence, quiet, signal: new AbortController().signal };
}
it("settles an actual CM redraw, blurs, fences and releases without changing source", async () => {
  const f = fixture();
  f.view.focus();
  expect(document.activeElement).toBe(f.view.contentDOM);
  f.view.dispatch({ changes: { from: 5, insert: " real" } });
  const doc = f.view.state.doc;
  const snapshot = await f.quiet.prepareToDestroy(f.signal);
  expect(snapshot).not.toBeNull();
  expect(snapshot!.sourceBuffer).toBe("Words real");
  expect(f.view.dom.contains(document.activeElement)).toBe(false);
  const guard = f.quiet.guardForFence(f.fence);
  expect(guard.matches(snapshot!)).toBe(true);
  const lease = f.fence.lock(f.view, snapshot!, () => true, guard);
  expect(lease).not.toBeNull();
  expect(f.view.state.readOnly).toBe(true);
  expect(lease!.release()).toBe(true);
  expect(f.view.state.readOnly).toBe(false);
  expect(f.view.state.doc).toBe(doc);
  // Check a second measurement after public fence/release attribute changes.
  // The observer watches child/text changes; attributes are intentionally ignored.
  const next = await f.quiet.settle(f.signal);
  expect(next?.sourceBuffer).toBe("Words real");
});
it("refuses actual CM document redraw after settlement before the final fence", async () => {
  const f = fixture();
  const snapshot = await f.quiet.prepareToDestroy(f.signal);
  expect(snapshot).not.toBeNull();
  f.view.dispatch({ changes: { from: 5, insert: " newer" } });
  const guard = f.quiet.guardForFence(f.fence);
  expect(f.fence.lock(f.view, snapshot!, () => true, guard)).toBeNull();
  expect(f.view.state.doc.toString()).toBe("Words newer");
  expect(f.view.state.readOnly).toBe(false);
  expect((await f.quiet.settle(f.signal))?.sourceBuffer).toBe("Words newer");
});
