// @vitest-environment jsdom
import {
  EditorState,
  StateEffect,
  type TransactionSpec,
} from "@codemirror/state";
import { basicSetup, EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import {
  createRitualSourceV2Fence,
  RitualSourceV2FenceError,
} from "./ritualSourceV2Fence";

const realViews: EditorView[] = [];
Object.defineProperties(Range.prototype, {
  getClientRects: { configurable: true, value: () => [] },
  getBoundingClientRect: { configurable: true, value: () => new DOMRect() },
});
afterEach(() => {
  for (const view of realViews.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
// Stub views have no deferred DOM input. Real-view tests supply an observer.
const settledInput = { matches: () => true };
function fixture() {
  const fence = createRitualSourceV2Fence(),
    dom = document.createElement("div"),
    extensions = [ritualSourceIdentityHistory, fence.extension];
  document.body.append(dom);
  const view = {
    state: EditorState.create({ doc: "Words", extensions }),
    dom,
    composing: false,
    compositionStarted: false,
    dispatch(transaction: TransactionSpec) {
      view.state = view.state.update(transaction).state;
    },
  };
  return { fence, view, extensions };
}
it("locks synchronously, survives global reconfiguration, and releases without changing source", () => {
  const { fence, view, extensions } = fixture(),
    snapshot = captureRitualSourceIdentitySnapshot(view.state),
    locked = fence.lock(view, snapshot, () => true, settledInput);
  expect(locked).not.toBeNull();
  expect(view.state.readOnly).toBe(true);
  expect(view.state.facet(EditorView.editable)).toBe(false);
  view.dispatch({ effects: StateEffect.reconfigure.of(extensions) });
  expect(view.state.readOnly).toBe(true);
  expect(view.state.facet(EditorView.editable)).toBe(false);
  locked!.release();
  expect(view.state.readOnly).toBe(false);
  expect(view.state.facet(EditorView.editable)).toBe(true);
  expect(view.state.doc).toBe(snapshot.document);
  expect(captureRitualSourceIdentitySnapshot(view.state).ownership).toBe(
    snapshot.ownership,
  );
  locked!.release();
});
it("open or released fence does not override independent disabled guards", () => {
  const { fence, view, extensions } = fixture(),
    locked = fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    );
  view.dispatch({
    effects: StateEffect.reconfigure.of([
      ...extensions,
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
    ]),
  });
  locked!.release();
  expect(view.state.readOnly).toBe(true);
  expect(view.state.facet(EditorView.editable)).toBe(false);
  expect(
    fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    ),
  ).toBeNull();
});
it.each(["document", "ownership", "composition", "generation", "detached"])(
  "refuses an intervening %s change",
  (change) => {
    const { fence, view } = fixture(),
      snapshot = captureRitualSourceIdentitySnapshot(view.state);
    if (change === "document")
      view.dispatch({ changes: { from: 0, insert: "New " } });
    if (change === "ownership")
      view.dispatch({
        effects: seedRitualSourceIdentities(
          [{ at: 5, id: "Fence00000000001" }],
          5,
        ),
      });
    if (change === "composition") view.compositionStarted = true;
    if (change === "detached") view.dom.remove();
    expect(
      fence.lock(view, snapshot, () => change !== "generation", settledInput),
    ).toBeNull();
    expect(view.state.readOnly).toBe(false);
  },
);
it("retains a text update during locking, refuses transfer and releases only its guard", () => {
  const { fence, view } = fixture(),
    snapshot = captureRitualSourceIdentitySnapshot(view.state),
    dispatch = view.dispatch;
  let once = true;
  view.dispatch = (transaction) => {
    dispatch(transaction);
    if (once) {
      once = false;
      dispatch({ changes: { from: 5, insert: " final" } });
    }
  };
  expect(fence.lock(view, snapshot, () => true, settledInput)).toBeNull();
  expect(view.state.doc.toString()).toBe("Words final");
  expect(view.state.readOnly).toBe(false);
});
it("a new generation owns another field and cannot be unlocked by the old handle", () => {
  const { fence, view } = fixture(),
    locked = fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    ),
    next = createRitualSourceV2Fence();
  view.state = EditorState.create({
    doc: "New generation",
    extensions: [ritualSourceIdentityHistory, next.extension],
  });
  const nextLocked = next.lock(
    view,
    captureRitualSourceIdentitySnapshot(view.state),
    () => true,
    settledInput,
  );
  expect(nextLocked).not.toBeNull();
  locked!.release();
  expect(view.state.readOnly).toBe(true);
  nextLocked!.release();
  expect(view.state.readOnly).toBe(false);
});

it("an old released handle cannot unlock a subsequent lock on the same source generation", () => {
  const { fence, view } = fixture(),
    snapshot = captureRitualSourceIdentitySnapshot(view.state),
    first = fence.lock(view, snapshot, () => true, settledInput)!;
  first.release();
  const second = fence.lock(view, snapshot, () => true, settledInput)!;
  expect(second).not.toBeNull();
  first.release();
  expect(view.state.readOnly).toBe(true);
  second.release();
  expect(view.state.readOnly).toBe(false);
});

it("takes precedence over editable defaults without weakening them after release", () => {
  const { fence, view, extensions } = fixture();
  view.dispatch({
    effects: StateEffect.reconfigure.of([
      ...extensions,
      EditorState.readOnly.of(false),
      EditorView.editable.of(true),
    ]),
  });
  const locked = fence.lock(
    view,
    captureRitualSourceIdentitySnapshot(view.state),
    () => true,
    settledInput,
  )!;
  expect(view.state.readOnly).toBe(true);
  expect(view.state.facet(EditorView.editable)).toBe(false);
  locked.release();
  expect(view.state.readOnly).toBe(false);
  expect(view.state.facet(EditorView.editable)).toBe(true);
});
it("refuses a filtered lock and leaves the source unchanged", () => {
  const { fence, view, extensions } = fixture();
  view.dispatch({
    effects: StateEffect.reconfigure.of([
      ...extensions,
      EditorState.transactionFilter.of(() => []),
    ]),
  });
  const snapshot = captureRitualSourceIdentitySnapshot(view.state);
  expect(fence.lock(view, snapshot, () => true, settledInput)).toBeNull();
  expect(view.state.readOnly).toBe(false);
  expect(view.state.doc).toBe(snapshot.document);
});
it("releases its guard when generation ownership changes during the lock dispatch", () => {
  const { fence, view } = fixture(),
    dispatch = view.dispatch;
  let current = true;
  view.dispatch = (transaction) => {
    dispatch(transaction);
    current = false;
  };
  expect(
    fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => current,
      settledInput,
    ),
  ).toBeNull();
  expect(view.state.readOnly).toBe(false);
  expect(view.state.facet(EditorView.editable)).toBe(true);
});

it("clears and verifies release even after a filter begins vetoing every transaction", () => {
  const { fence, view, extensions } = fixture(),
    locked = fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    )!;
  view.dispatch({
    effects: StateEffect.reconfigure.of([
      ...extensions,
      EditorState.transactionFilter.of(() => []),
    ]),
  });
  expect(fence.isHeld(view.state)).toBe(true);
  expect(locked.release()).toBe(true);
  expect(fence.isHeld(view.state)).toBe(false);
  expect(view.state.readOnly).toBe(false);
});
it("verifies cleanup when a dispatch wrapper throws after installing the token", () => {
  const { fence, view } = fixture(),
    dispatch = view.dispatch;
  view.dispatch = (transaction) => {
    dispatch(transaction);
    throw new Error("Synthetic wrapper failure after application");
  };
  expect(
    fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    ),
  ).toBeNull();
  expect(fence.isHeld(view.state)).toBe(false);
  expect(view.state.readOnly).toBe(false);
});
it("reports an unresolved refusal when a wrapper prevents cleanup after acquisition", () => {
  const { fence, view } = fixture(),
    dispatch = view.dispatch;
  let locked = false;
  view.dispatch = (transaction) => {
    if (locked) throw new Error("Synthetic release failure");
    dispatch(transaction);
    locked = true;
    throw new Error("Synthetic failure after acquisition");
  };
  expect(() =>
    fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    ),
  ).toThrow(RitualSourceV2FenceError);
  expect(fence.isHeld(view.state)).toBe(true);
  expect(view.state.readOnly).toBe(true);
});
it("returns false for an unverifiable release so the caller cannot suspend as unlocked", () => {
  const { fence, view } = fixture(),
    locked = fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    )!;
  view.dispatch = () => {
    throw new Error("Synthetic release failure");
  };
  expect(locked.release()).toBe(false);
  expect(fence.isHeld(view.state)).toBe(true);
});
it("fails closed if the extension is removed and documents that removal drops its guard", () => {
  const { fence, view } = fixture(),
    locked = fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    )!;
  view.dispatch({
    effects: StateEffect.reconfigure.of(ritualSourceIdentityHistory),
  });
  expect(fence.isHeld(view.state)).toBe(false);
  expect(locked.release()).toBe(true);
  expect(
    fence.lock(
      view,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      settledInput,
    ),
  ).toBeNull();
});
function realFixture() {
  const fence = createRitualSourceV2Fence(),
    parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: "Words",
      extensions: [
        basicSetup({ foldGutter: false }),
        ritualSourceIdentityHistory,
        fence.extension,
      ],
    }),
  });
  realViews.push(view);
  return { fence, view };
}
it("checks the explicit input guard before dispatching over pending real DOM text", async () => {
  const { fence, view } = realFixture(),
    snapshot = captureRitualSourceIdentitySnapshot(view.state),
    observer = new MutationObserver(() => {}),
    dispatch = vi.spyOn(view, "dispatch");
  observer.observe(view.contentDOM, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  let pending = false;
  const input = {
    matches: () => {
      pending = pending || observer.takeRecords().length > 0;
      return !pending;
    },
  };
  view.contentDOM.querySelector(".cm-line")!.textContent = "Words final";
  expect(fence.lock(view, snapshot, () => true, input)).toBeNull();
  expect(fence.lock(view, snapshot, () => true, input)).toBeNull();
  expect(dispatch).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(view.state.doc.toString()).toBe("Words final");
  observer.disconnect();
});
it("locks and releases a real clean CodeMirror view without changing text or ownership", () => {
  const { fence, view } = realFixture(),
    snapshot = captureRitualSourceIdentitySnapshot(view.state),
    locked = fence.lock(view, snapshot, () => true, settledInput)!;
  expect(locked).not.toBeNull();
  expect(view.state.readOnly).toBe(true);
  expect(view.contentDOM.getAttribute("contenteditable")).toBe("false");
  expect(locked.release()).toBe(true);
  expect(view.state.readOnly).toBe(false);
  expect(view.contentDOM.getAttribute("contenteditable")).toBe("true");
  const after = captureRitualSourceIdentitySnapshot(view.state);
  expect(after.document).toBe(snapshot.document);
  expect(after.ownership).toBe(snapshot.ownership);
});
