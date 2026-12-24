import type { Extension } from "@codemirror/state";
import {
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@uiw/react-codemirror";
import {
  captureRitualSourceIdentitySnapshot,
  initializeRitualSourceIdentities,
  ritualSourceIdentityHistory,
} from "./ritualSourceIdentities";
import {
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";
import {
  ritualSourceV2Folding,
  setRitualSourceV2IdsFolded,
} from "./ritualSourceV2Folding";
import {
  type RitualSourceV2Flush,
  type RitualSourceV2ProjectionHold,
  RitualSourceV2Session,
  type RitualSourceV2SessionOptions,
} from "./ritualSourceV2Session";

/** Recovery hints use LF offsets; source retains the owner's exact raw bytes. */
export interface RitualSourceV2Initial {
  readonly source: string;
  readonly identities: readonly RitualSourceIdentity[];
}

/** One generation's extensions and imperative Save/guard boundary. */
export interface RitualSourceV2Editing {
  readonly extension: Extension;
  flush(view: EditorView): Promise<RitualSourceV2Flush>;
  /** Hold projection for this exact live view/plugin, preserving input capture. */
  holdProjection(view: EditorView): RitualSourceV2ProjectionHold | null;
  /** Staging-only data check; readonly remains readonly and Save stays blocked. */
  holdReadonlyProjection(view: EditorView): RitualSourceV2ProjectionHold | null;
  refresh(view: EditorView): void;
  setFolded(view: EditorView, folded: boolean): void;
  recovery(): RitualSourceV2Initial;
  /** Also accepts the final immutable state retained across physical destroy. */
  remember(view: Pick<EditorView, "state">): void;
}

/**
 * Create once per load, keyed by a per-load nonce that is never reused.
 * A new generation replaces the view's state, even for identical source.
 * Owns its worker/session; metadata-only updates never trigger source parsing.
 */
export function createRitualSourceV2Editing(
  options: RitualSourceV2SessionOptions,
  initial?: RitualSourceV2Initial,
): RitualSourceV2Editing {
  const source = initial?.source.replace(/\r\n?/g, "\n");
  const identities = initial
    ? readRitualSourceIdentities(initial.identities, source!.length)
    : undefined;
  if (initial && !identities)
    throw new TypeError("Invalid initial source identities");
  let recovery: RitualSourceV2Initial = Object.freeze({
    source: initial?.source ?? "",
    identities: identities ?? [],
  });
  const retain = (
    snapshot: ReturnType<typeof captureRitualSourceIdentitySnapshot>,
  ) => {
    recovery = Object.freeze({
      source:
        recovery.source.replace(/\r\n?/g, "\n") === snapshot.sourceBuffer
          ? recovery.source
          : snapshot.sourceBuffer,
      identities: snapshot.sourceIdentities,
    });
  };
  const remember = (view: Pick<EditorView, "state">) =>
    retain(captureRitualSourceIdentitySnapshot(view.state));
  const observed: RitualSourceV2SessionOptions = {
    ...options,
    onSnapshot(snapshot, changed) {
      retain(snapshot);
      options.onSnapshot(snapshot, changed);
    },
  };
  const plugin = ViewPlugin.fromClass(
    class {
      readonly session: RitualSourceV2Session;
      destroyed = false;

      constructor(readonly view: EditorView) {
        remember(view);
        this.session = new RitualSourceV2Session(view, observed);
        // Initial ownership is already in EditorState. Only background parsing
        // waits until view construction has finished; no seeding race remains.
        queueMicrotask(() => {
          if (this.destroyed || !options.current()) return;
          this.session.refresh();
        });
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          const history = update.transactions.some(
            (transaction) =>
              transaction.docChanged &&
              (transaction.isUserEvent("undo") ||
                transaction.isUserEvent("redo")),
          );
          this.session.changed(history);
        }
        if (update.startState.readOnly !== update.state.readOnly)
          this.session.refresh();
        else if (
          !update.docChanged &&
          (update.selectionSet || update.focusChanged)
        )
          this.session.selectionChanged();
        if (!update.view.compositionStarted)
          this.session.reconcileComposition();
      }

      destroy() {
        this.destroyed = true;
        this.session.destroy();
      }
    },
    {
      eventHandlers: {
        compositionstart() {
          this.session.compositionChanged(true);
          return false;
        },
        compositionend() {
          this.session.compositionChanged(false);
          return false;
        },
        blur() {
          queueMicrotask(() => {
            if (this.destroyed) return;
            this.session.reconcileComposition();
            this.session.selectionChanged();
          });
          return false;
        },
      },
    },
  );
  return Object.freeze({
    extension: [
      ritualSourceIdentityHistory,
      initializeRitualSourceIdentities(() => recovery),
      ritualSourceV2Folding(),
      plugin,
    ],
    flush: (view: EditorView) => {
      const session = view.plugin(plugin)?.session;
      if (session) return session.flush();
      if (options.current()) options.onStatus("unavailable");
      return Promise.resolve({ kind: "unavailable" as const });
    },
    holdProjection: (view: EditorView) => {
      const instance = view.plugin(plugin);
      return instance && !instance.destroyed
        ? instance.session.holdProjection()
        : null;
    },
    holdReadonlyProjection: (view: EditorView) => {
      const instance = view.plugin(plugin);
      return instance && !instance.destroyed
        ? instance.session.holdReadonlyProjection()
        : null;
    },
    refresh: (view: EditorView) => {
      view.plugin(plugin)?.session.refresh();
    },
    setFolded: (view: EditorView, folded: boolean) => {
      view.dispatch({ effects: setRitualSourceV2IdsFolded(folded) });
    },
    recovery: () => recovery,
    remember,
  });
}
