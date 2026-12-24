import type { EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityRevision,
} from "./ritualSourceIdentities";

type Snapshot = ReturnType<typeof captureRitualSourceIdentitySnapshot>;
/** Measurement stamps are not pending-input drainage; use the independent
 * observer's eligibility gate before requesting this bounded measurement.
 */
interface MeasurementView {
  readonly state: EditorState;
  readonly composing: boolean;
  readonly compositionStarted: boolean;
  readonly dom: HTMLElement;
  requestMeasure(request: {
    read(): Snapshot | null;
    write(snapshot: Snapshot | null): void;
  }): void;
}
function measureEditableSource(
  view: MeasurementView,
  options: { current(): boolean; signal?: AbortSignal; budgetMs?: number },
): Promise<Snapshot | null> {
  const budget = options.budgetMs ?? 500;
  if (!Number.isInteger(budget) || budget < 1 || budget > 5000)
    return Promise.resolve(null);
  const active = () => {
    try {
      return (
        options.current() &&
        !options.signal?.aborted &&
        view.dom.isConnected &&
        !view.composing &&
        !view.compositionStarted &&
        !view.state.readOnly &&
        view.state.facet(EditorView.editable)
      );
    } catch {
      return false;
    }
  };
  if (!active()) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (snapshot: Snapshot | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      resolve(snapshot);
    };
    const abort = () => finish(null);
    options.signal?.addEventListener("abort", abort, { once: true });
    if (!active()) return finish(null);
    timer = setTimeout(() => finish(null), budget);
    try {
      view.requestMeasure({
        read() {
          if (done || !active()) return null;
          try {
            return captureRitualSourceIdentitySnapshot(view.state);
          } catch {
            return null;
          }
        },
        write(snapshot) {
          if (done) return;
          finish(
            snapshot &&
              active() &&
              view.state.doc === snapshot.document &&
              ritualSourceIdentityRevision(view.state) === snapshot.ownership
              ? snapshot
              : null,
          );
        },
      });
    } catch {
      finish(null);
    }
  });
}

/** Experimental public-observer boundary. Attach at editor creation, not when
 * leaving. No native IME/AT/WebKit evidence yet: NOT a production drain proof.
 * Requires automatic projection/metadata dispatches to be suspended by the owner
 * for the entire transfer. The source remains editable until a same-turn fence.
 */
export function observeRitualSourceV2Input(
  view: EditorView,
  current: () => boolean,
) {
  const win = view.dom.ownerDocument.defaultView!;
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
  observer.observe(view.contentDOM, {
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
    "blur",
  ];
  for (const event of events)
    view.contentDOM.addEventListener(event, activity, true);
  // EditContext is a public platform API, outside CM's DOM observer. Listen to
  // its text/composition events too when the browser has attached one.
  const context = (
    view.contentDOM as HTMLElement & { editContext?: EventTarget | null }
  ).editContext;
  const contextEvents = ["textupdate", "compositionstart", "compositionend"];
  for (const event of contextEvents) context?.addEventListener(event, activity);
  const pending = () => {
    if (observer.takeRecords().length) activity();
  };
  const active = (allowOwnedFenceDetach = false) => {
    try {
      const attached =
        (view.contentDOM as HTMLElement & { editContext?: EventTarget | null })
          .editContext ?? null;
      return (
        alive &&
        current() &&
        view.dom.isConnected &&
        (attached === (context ?? null) ||
          (allowOwnedFenceDetach &&
            context != null &&
            attached === null &&
            view.state.readOnly &&
            !view.state.facet(EditorView.editable)))
      );
    } catch {
      return false;
    }
  };
  let cancelWait: (() => void) | undefined,
    pendingAbort: AbortController | null = null,
    checked: { snapshot: Snapshot; epoch: number } | null = null;
  /** Bound the quiet wait; interruption retains the original editor. */
  const settle = async (signal: AbortSignal): Promise<Snapshot | null> => {
    if (pendingAbort || !active() || signal.aborted) return null;
    const owner = new AbortController(),
      abort = () => owner.abort();
    pendingAbort = owner;
    checked = null;
    signal.addEventListener("abort", abort, { once: true });
    const ownedSignal = owner.signal;
    try {
      frames = 0;
      const ready = await new Promise<number | null>((resolve) => {
        let done = false;
        const finish = (value: number | null) => {
          if (done) return;
          done = true;
          win.clearTimeout(timer);
          win.cancelAnimationFrame(frame);
          ownedSignal.removeEventListener("abort", cancel);
          if (cancelWait === cancel) cancelWait = undefined;
          resolve(value);
        };
        const cancel = () => finish(null);
        const timer = win.setTimeout(cancel, 1000);
        cancelWait = cancel;
        ownedSignal.addEventListener("abort", cancel, { once: true });
        const tick = () => {
          pending();
          if (
            !active() ||
            ownedSignal.aborted ||
            view.composing ||
            view.compositionStarted ||
            view.state.readOnly
          )
            return finish(null);
          frames++;
          // CM6.43.15 has 50ms pending iOS key/composition timers, and rAF
          // Android deferred flushes. This 100ms + two-frame condition is a
          // conservative candidate to test, not a universal browser guarantee.
          if (frames >= 2 && win.performance.now() - lastActivity >= 100)
            finish(epoch);
          else frame = win.requestAnimationFrame(tick);
        };
        frame = win.requestAnimationFrame(tick);
      });
      if (ready === null || !active() || ownedSignal.aborted) return null;
      // A layout reader can execute this through CM measure(false). The
      // independent quiet/frame condition, not forceFlush, is the prerequisite.
      const snapshot = await measureEditableSource(view, {
        signal: ownedSignal,
        current: () => {
          pending();
          return active() && epoch === ready;
        },
      });
      pending();
      if (!snapshot || !active() || ownedSignal.aborted || epoch !== ready)
        return null;
      checked = { snapshot, epoch };
      return snapshot;
    } finally {
      signal.removeEventListener("abort", abort);
      if (pendingAbort === owner) pendingAbort = null;
    }
  };
  return {
    settle,
    /** Blur while the leaving generation is still owned and projection-held.
     * Native blur can commit input; settle AFTER it. The final guard also proves
     * that nothing inside the editor owns focus at the final guard. Recheck
     * immediately before destruction in the same synchronous turn.
     */
    prepareToDestroy(signal: AbortSignal): Promise<Snapshot | null> {
      if (
        pendingAbort ||
        !active() ||
        signal.aborted ||
        view.composing ||
        view.compositionStarted ||
        view.state.readOnly ||
        !view.state.facet(EditorView.editable)
      )
        return Promise.resolve(null);
      try {
        const focused = view.root.activeElement;
        if (focused && view.dom.contains(focused)) {
          (focused as HTMLElement).blur();
          activity();
        }
      } catch {
        return Promise.resolve(null);
      }
      return settle(signal);
    },
    /** Recheck this immediately during the same-turn physical fence. */
    matches(snapshot: Snapshot): boolean {
      pending();
      return (
        active() && checked?.snapshot === snapshot && checked.epoch === epoch
      );
    },
    /** CM6.43.15 detaches the same public EditContext when editable becomes
     * false. Permit ONLY that null attachment while this exact owner's fence
     * is held; keep observing the original context so synchronous late input
     * still invalidates the settled epoch. Does not establish IME safety.
     */
    guardForFence(fence: { isHeld(state: EditorState): boolean }) {
      return {
        matches(snapshot: Snapshot): boolean {
          pending();
          try {
            return (
              !view.dom.contains(view.root.activeElement) &&
              active(fence.isHeld(view.state)) &&
              checked?.snapshot === snapshot &&
              checked.epoch === epoch
            );
          } catch {
            return false;
          }
        },
      };
    },
    dispose() {
      alive = false;
      pendingAbort?.abort();
      cancelWait?.();
      observer.disconnect();
      for (const event of events)
        view.contentDOM.removeEventListener(event, activity, true);
      for (const event of contextEvents)
        context?.removeEventListener(event, activity);
    },
  };
}
