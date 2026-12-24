// @vitest-environment jsdom
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import { ritualSourceIdentityHistory } from "./ritualSourceIdentities";
import { createRitualSourceV2Fence } from "./ritualSourceV2Fence";
import { observeRitualSourceV2Input } from "./ritualSourceV2Input";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
function fixture(config: { editContext?: boolean } = {}) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  const dom = document.createElement("div"),
    contentDOM = document.createElement("div");
  dom.append(contentDOM);
  document.body.append(dom);
  type Snapshot = NonNullable<
    Awaited<ReturnType<ReturnType<typeof observeRitualSourceV2Input>["settle"]>>
  >;
  let measure:
    | { read(): Snapshot | null; write(snapshot: Snapshot | null): void }
    | undefined;
  const fence = createRitualSourceV2Fence();
  let afterDispatch: (() => void) | undefined;
  const view = {
    dispatch(transaction: TransactionSpec) {
      view.state = view.state.update(transaction).state;
      afterDispatch?.();
    },
    state: EditorState.create({
      doc: "Words",
      extensions: [ritualSourceIdentityHistory, fence.extension],
    }),
    dom,
    root: document,
    contentDOM,
    composing: false,
    compositionStarted: false,
    requestMeasure: vi.fn((request) => {
      measure = request;
    }),
  };
  const context = config.editContext ? new window.EventTarget() : null;
  if (context)
    Object.defineProperty(contentDOM, "editContext", {
      configurable: true,
      get: () => (view.state.facet(EditorView.editable) ? context : null),
    });
  const quiet = observeRitualSourceV2Input(
      view as unknown as EditorView,
      () => true,
    ),
    abort = new AbortController();
  return {
    view,
    quiet,
    abort,
    fence,
    context,
    pendingFrames: () => frames.size,
    onDispatch(callback: () => void) {
      afterDispatch = callback;
    },
    async frame(ms = 16) {
      await vi.advanceTimersByTimeAsync(ms);
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(performance.now());
      await Promise.resolve();
    },
    measured() {
      const snapshot = measure!.read();
      measure!.write(snapshot);
    },
  };
}
it("requires two frame turns and 100ms quiet before requesting measurement", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  await f.frame(110);
  expect(f.view.requestMeasure).not.toHaveBeenCalled();
  await f.frame();
  expect(f.view.requestMeasure).toHaveBeenCalledTimes(1);
  f.measured();
  expect((await result)?.sourceBuffer).toBe("Words");
  f.quiet.dispose();
});
it("resets quiet eligibility after input and independently observed DOM mutations", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  await f.frame(80);
  f.view.contentDOM.dispatchEvent(new Event("beforeinput"));
  await f.frame(80);
  expect(f.view.requestMeasure).not.toHaveBeenCalled();
  f.view.contentDOM.textContent = "pending DOM input";
  await f.frame(80);
  expect(f.view.requestMeasure).not.toHaveBeenCalled();
  await f.frame(30);
  expect(f.view.requestMeasure).toHaveBeenCalledTimes(1);
  f.measured();
  expect(await result).not.toBeNull();
  f.quiet.dispose();
});
it("refuses any activity after the quiet gate, including unprocessed own mutation records", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.view.contentDOM.textContent = "new pending input";
  f.measured();
  expect(await result).toBeNull();
  f.quiet.dispose();
});
it("waits past the installed 50ms pending-key timer, retaining its applied state", async () => {
  const f = fixture();
  f.view.contentDOM.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter" }),
  );
  setTimeout(() => {
    f.view.state = f.view.state.update({
      changes: { from: 5, insert: "\n" },
    }).state;
  }, 50);
  const result = f.quiet.settle(f.abort.signal);
  await f.frame(50);
  await f.frame(60);
  f.measured();
  expect((await result)?.sourceBuffer).toBe("Words\n");
  f.quiet.dispose();
});
it.each(["composing", "compositionStarted"] as const)(
  "refuses %s instead of forcing composition settlement",
  async (flag) => {
    const f = fixture();
    f.view[flag] = true;
    const result = f.quiet.settle(f.abort.signal);
    await f.frame();
    expect(await result).toBeNull();
    expect(f.view.requestMeasure).not.toHaveBeenCalled();
    f.quiet.dispose();
  },
);
it.each(["abort", "dispose", "timeout"] as const)(
  "settles a wait on %s without frame/timer leaks",
  async (end) => {
    const f = fixture(),
      result = f.quiet.settle(f.abort.signal);
    if (end === "abort") f.abort.abort();
    if (end === "dispose") f.quiet.dispose();
    if (end === "timeout") await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(f.pendingFrames()).toBe(0);
    expect(f.view.requestMeasure).not.toHaveBeenCalled();
    f.quiet.dispose();
  },
);

it("refuses a competing settle while the first public measurement is still pending", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  expect(f.view.requestMeasure).toHaveBeenCalledTimes(1);
  expect(await f.quiet.settle(f.abort.signal)).toBeNull();
  f.measured();
  expect(await result).not.toBeNull();
  f.quiet.dispose();
});
it("disposal promptly cancels an outstanding measurement and ignores its late callback", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.quiet.dispose();
  expect(await result).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  expect(f.pendingFrames()).toBe(0);
  f.measured();
});
it("rechecks pending DOM activity during the final synchronous fence", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await result)!;
  expect(f.quiet.matches(snapshot)).toBe(true);
  f.view.contentDOM.textContent = "unprocessed final DOM";
  expect(f.quiet.matches(snapshot)).toBe(false);
  f.quiet.dispose();
});

it("fails closed if the public EditContext identity changes after observation", async () => {
  const f = fixture(),
    result = f.quiet.settle(f.abort.signal);
  Object.defineProperty(f.view.contentDOM, "editContext", {
    configurable: true,
    value: new EventTarget(),
  });
  await f.frame();
  expect(await result).toBeNull();
  expect(f.view.requestMeasure).not.toHaveBeenCalled();
  f.quiet.dispose();
});

it("allows only the owned fence's expected EditContext detachment and restores strict attachment on release", async () => {
  const f = fixture({ editContext: true }),
    settling = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  const guard = f.quiet.guardForFence(f.fence);
  expect(guard.matches(snapshot)).toBe(true);
  const lease = f.fence.lock(f.view, snapshot, () => true, guard);
  expect(lease).not.toBeNull();
  expect(f.view.state.readOnly).toBe(true);
  expect(f.quiet.matches(snapshot)).toBe(false);
  expect(guard.matches(snapshot)).toBe(true);
  expect(lease!.release()).toBe(true);
  expect(f.quiet.matches(snapshot)).toBe(true);
  f.quiet.dispose();
});
it("does not permit a detached context without the matching held fence", async () => {
  const f = fixture({ editContext: true }),
    settling = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  const lease = f.fence.lock(
    f.view,
    snapshot,
    () => true,
    f.quiet.guardForFence({ isHeld: () => false }),
  );
  expect(lease).toBeNull();
  expect(f.view.state.readOnly).toBe(false);
  expect(f.quiet.matches(snapshot)).toBe(true);
  f.quiet.dispose();
});
it("still refuses an unexpected public context replacement before fencing", async () => {
  const f = fixture({ editContext: true }),
    settling = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  const guard = f.quiet.guardForFence(f.fence);
  expect(guard.matches(snapshot)).toBe(true);
  Object.defineProperty(f.view.contentDOM, "editContext", {
    configurable: true,
    value: new window.EventTarget(),
  });
  expect(guard.matches(snapshot)).toBe(false);
  expect(f.fence.lock(f.view, snapshot, () => true, guard)).toBeNull();
  f.quiet.dispose();
});
it("remembers late input on the original context during detachment and releases a refused fence", async () => {
  const f = fixture({ editContext: true }),
    settling = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  expect(f.quiet.guardForFence(f.fence).matches(snapshot)).toBe(true);
  f.onDispatch(() => {
    if (f.fence.isHeld(f.view.state))
      f.context!.dispatchEvent(new window.Event("textupdate"));
  });
  const guard = f.quiet.guardForFence(f.fence);
  expect(f.fence.lock(f.view, snapshot, () => true, guard)).toBeNull();
  expect(f.view.state.readOnly).toBe(false);
  expect(guard.matches(snapshot)).toBe(false);
  expect(guard.matches(snapshot)).toBe(false);
  f.quiet.dispose();
});

it("refuses final fencing while an editor descendant still owns focus", async () => {
  const f = fixture({ editContext: true });
  f.view.contentDOM.tabIndex = 0;
  f.view.contentDOM.focus();
  const settling = f.quiet.settle(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  const guard = f.quiet.guardForFence(f.fence);
  expect(f.quiet.matches(snapshot)).toBe(true);
  expect(guard.matches(snapshot)).toBe(false);
  expect(f.fence.lock(f.view, snapshot, () => true, guard)).toBeNull();
  const blurred = f.quiet.prepareToDestroy(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const afterBlur = (await blurred)!;
  expect(afterBlur).not.toBeNull();
  expect(guard.matches(afterBlur)).toBe(true);
  f.quiet.dispose();
});
it("captures a blur-triggered commit before settling destruction and then permits the fence", async () => {
  const f = fixture({ editContext: true });
  f.view.contentDOM.tabIndex = 0;
  f.view.contentDOM.focus();
  f.view.contentDOM.addEventListener("blur", () => {
    f.view.dispatch({ changes: { from: 5, insert: " final" } });
  });
  const settling = f.quiet.prepareToDestroy(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  expect(snapshot.sourceBuffer).toBe("Words final");
  expect(f.view.dom.contains(document.activeElement)).toBe(false);
  const lease = f.fence.lock(
    f.view,
    snapshot,
    () => true,
    f.quiet.guardForFence(f.fence),
  );
  expect(lease).not.toBeNull();
  expect(lease!.release()).toBe(true);
  f.quiet.dispose();
});
it("also blurs a focused editor widget and refuses renewed focus after settlement", async () => {
  const f = fixture({ editContext: true }),
    button = document.createElement("button");
  f.view.dom.append(button);
  button.focus();
  const settling = f.quiet.prepareToDestroy(f.abort.signal);
  await f.frame(100);
  await f.frame();
  f.measured();
  const snapshot = (await settling)!;
  expect(snapshot).not.toBeNull();
  expect(f.view.dom.contains(document.activeElement)).toBe(false);
  const guard = f.quiet.guardForFence(f.fence);
  expect(guard.matches(snapshot)).toBe(true);
  button.focus();
  expect(guard.matches(snapshot)).toBe(false);
  f.quiet.dispose();
});

it.each(["composing", "compositionStarted"] as const)(
  "does not force a blur to end %s during destruction preparation",
  async (flag) => {
    const f = fixture();
    f.view.contentDOM.tabIndex = 0;
    f.view.contentDOM.focus();
    f.view[flag] = true;
    const blur = vi.spyOn(f.view.contentDOM, "blur");
    expect(await f.quiet.prepareToDestroy(f.abort.signal)).toBeNull();
    expect(blur).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(f.view.contentDOM);
    f.quiet.dispose();
  },
);
it("does not blur on an already aborted or competing destruction preparation", async () => {
  const f = fixture();
  f.view.contentDOM.tabIndex = 0;
  f.view.contentDOM.focus();
  const blur = vi.spyOn(f.view.contentDOM, "blur");
  const stopped = new AbortController();
  stopped.abort();
  expect(await f.quiet.prepareToDestroy(stopped.signal)).toBeNull();
  expect(blur).not.toHaveBeenCalled();
  const settling = f.quiet.settle(f.abort.signal);
  expect(await f.quiet.prepareToDestroy(f.abort.signal)).toBeNull();
  expect(blur).not.toHaveBeenCalled();
  f.quiet.dispose();
  expect(await settling).toBeNull();
});
