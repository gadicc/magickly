import type { EditorView } from "@tiptap/pm/view";
import type { RitualVisualRecovery } from "./ritualVisualRecoveryContract";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import type { RitualVisualV2InputSnapshot } from "./ritualVisualV2Fence";
import {
  readRitualVisualV2Snapshot,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";

/** Strict data from the same actual PM state as the independent input witness. */
export interface RitualVisualV2DepartureSnapshot
  extends RitualVisualV2InputSnapshot {
  readonly documentJson: string;
  readonly rawJson: string;
  readonly recovery: RitualVisualRecovery;
}
/** One physical PM view's owned, abort-aware public input observation. */
export interface RitualVisualV2InputObserver {
  prepareToDestroy(
    signal: AbortSignal,
  ): Promise<RitualVisualV2DepartureSnapshot | null>;
  matches(snapshot: RitualVisualV2InputSnapshot): boolean;
  guardForFence(fence: { isHeld(state: EditorView["state"]): boolean }): {
    matches(snapshot: RitualVisualV2InputSnapshot): boolean;
  };
  dispose(): void;
}
/** Public observer attached BEFORE initial editable activation, not when leaving.
 * The conservative quiet window is experimental eligibility, not native input
 * drainage or an IME/AT/WebKit guarantee. Never calls PM's private DOM observer.
 * Ordinary Main input stays editable throughout every asynchronous wait.
 * A background document with paused animation frames refuses at the 1s cap;
 * do not use visibility changes to initiate a transfer.
 */
export function observeRitualVisualV2Input(
  view: EditorView,
  current: () => boolean,
): RitualVisualV2InputObserver {
  const win = view.dom.ownerDocument.defaultView!;
  // Installed PM1.42.8 input.ts: scheduleComposeEnd 20ms, Android Backspace
  // and capturePaste 50ms, lastIOSEnterFallbackTimeout 200ms; domobserver.ts
  // stop/flushSoon 20ms. Recheck these symbols on PM upgrades. This margin
  // remains an experimental eligibility condition, not a universal drain.
  const quietMs = 250;
  let alive = true,
    epoch = 0,
    frames = 0,
    lastActivity = win.performance.now(),
    frame = 0;
  const activity = () => {
    epoch++;
    frames = 0;
    lastActivity = win.performance.now();
  };
  const observer = new win.MutationObserver(activity);
  observer.observe(view.dom, {
    subtree: true,
    characterData: true,
    childList: true,
  });
  const events = [
    "beforeinput",
    "input",
    "keydown",
    "keyup",
    "compositionstart",
    "compositionupdate",
    "compositionend",
    "paste",
    "cut",
    "drop",
    "dragstart",
    "dragend",
    "change",
    "blur",
  ];
  for (const event of events) view.dom.addEventListener(event, activity, true);
  const pending = () => {
    if (observer.takeRecords().length) activity();
  };
  const active = () => {
    try {
      return alive && current() && !view.isDestroyed && view.dom.isConnected;
    } catch {
      return false;
    }
  };
  let owner: AbortController | null = null,
    cancelWait: (() => void) | null = null,
    checked: {
      snapshot: RitualVisualV2DepartureSnapshot;
      epoch: number;
      signal: AbortSignal;
    } | null = null;
  const matches = (
    snapshot: RitualVisualV2InputSnapshot,
    allowFence = false,
  ) => {
    pending();
    try {
      return (
        active() &&
        !checked?.signal.aborted &&
        checked?.snapshot === snapshot &&
        checked.epoch === epoch &&
        !view.composing &&
        view.dragging === null &&
        (allowFence || view.editable) &&
        !view.dom.contains(view.root.activeElement) &&
        view.state === snapshot.state &&
        readRitualVisualV2Snapshot(view.state).status === "valid"
      );
    } catch {
      return false;
    }
  };
  return {
    /** Blur while capture authority is still owned, then await public input
     * quiet. Strict capture follows synchronously; there is no metadata repair
     * or Save helper that could keep dispatching after cancellation.
     */
    async prepareToDestroy(
      signal: AbortSignal,
    ): Promise<RitualVisualV2DepartureSnapshot | null> {
      if (owner) return null;
      checked = null;
      if (
        !active() ||
        signal.aborted ||
        view.composing ||
        view.dragging !== null ||
        !view.editable
      )
        return null;
      try {
        const status = readRitualVisualV2Snapshot(view.state).status;
        if (status !== "valid" && status !== "busy") return null;
      } catch {
        return null;
      }
      const owned = new AbortController(),
        abort = () => owned.abort();
      owner = owned;
      signal.addEventListener("abort", abort, { once: true });
      try {
        const focused = view.root.activeElement;
        if (focused && view.dom.contains(focused)) {
          (focused as HTMLElement).blur();
          activity();
        }
        frames = 0;
        const ready = await new Promise<number | null>((resolve) => {
          let done = false;
          const finish = (value: number | null) => {
            if (done) return;
            done = true;
            win.clearTimeout(timer);
            win.cancelAnimationFrame(frame);
            owned.signal.removeEventListener("abort", cancel);
            if (cancelWait === cancel) cancelWait = null;
            resolve(value);
          };
          const cancel = () => finish(null);
          const timer = win.setTimeout(cancel, 1000);
          cancelWait = cancel;
          owned.signal.addEventListener("abort", cancel, { once: true });
          const tick = () => {
            pending();
            if (
              !active() ||
              owned.signal.aborted ||
              view.composing ||
              view.dragging !== null ||
              !view.editable
            )
              return finish(null);
            frames++;
            if (frames >= 2 && win.performance.now() - lastActivity >= quietMs)
              finish(epoch);
            else frame = win.requestAnimationFrame(tick);
          };
          if (owned.signal.aborted) finish(null);
          else frame = win.requestAnimationFrame(tick);
        });
        pending();
        if (
          ready === null ||
          !active() ||
          owned.signal.aborted ||
          epoch !== ready ||
          view.composing ||
          view.dragging !== null ||
          !view.editable
        )
          return null;
        const state = view.state,
          controller = ritualVisualV2TransactionKey.get(state);
        const actual = inspectRitualVisualV2Capture(state);
        if (
          !controller ||
          actual.validation !== "valid" ||
          !actual.document ||
          actual.durability !== "ready" ||
          actual.rawJson === null ||
          !actual.recovery
        )
          return null;
        const snapshot = Object.freeze({
          state,
          documentJson: JSON.stringify(actual.document),
          rawJson: actual.rawJson,
          recovery: actual.recovery,
        });
        checked = { snapshot, epoch: ready, signal };
        return matches(snapshot) ? snapshot : null;
      } catch {
        return null;
      } finally {
        signal.removeEventListener("abort", abort);
        if (owner === owned) owner = null;
      }
    },
    matches: (snapshot: RitualVisualV2InputSnapshot) => matches(snapshot),
    /** Only this owner's installed fence may explain the editable=false state. */
    guardForFence(fence: { isHeld(state: EditorView["state"]): boolean }) {
      return {
        // Check lifetime BEFORE reading state to identify the owned fence.
        matches: (snapshot: RitualVisualV2InputSnapshot) =>
          active() && matches(snapshot, fence.isHeld(view.state)),
      };
    },
    dispose() {
      if (!alive) return;
      alive = false;
      checked = null;
      owner?.abort();
      cancelWait?.();
      observer.disconnect();
      for (const event of events)
        view.dom.removeEventListener(event, activity, true);
    },
  };
}
