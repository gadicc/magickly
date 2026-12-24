import {
  EditorState,
  type Extension,
  Prec,
  StateEffect,
  StateField,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityRevision,
} from "./ritualSourceIdentities";

type Snapshot = ReturnType<typeof captureRitualSourceIdentitySnapshot>;
type FenceView = Pick<
  EditorView,
  "state" | "composing" | "compositionStarted" | "dom"
> & { dispatch(transaction: TransactionSpec): void };
/** A lock could not be cleared. Retain the pane and refuse suspension/transfer. */
export class RitualSourceV2FenceError extends Error {
  constructor() {
    super("Source fence could not be released");
    this.name = "RitualSourceV2FenceError";
  }
}

/** Independent input observer proof, bound to this snapshot and source generation.
 * Checks must be non-destructive and idempotent: remember observed pending input
 * rather than consuming records and reporting clean on the next call. Account for
 * owner-deferred input too; absence of new DOM records alone proves nothing.
 * A generation guard alone is insufficient. Callback failures refuse the lock.
 */
export interface RitualSourceV2InputGuard {
  matches(snapshot: Snapshot): boolean;
}

/** A single acquisition's cleanup result; false forbids suspension as unlocked. */
export interface RitualSourceV2FenceLease {
  /** True only when this token is verifiably absent, including stale releases.
   * Call outside the editor's update cycle; on false, retain the pane and retry.
   */
  release(): boolean;
}

/**
 * Create one synchronous physical lock per source-editor generation. A caller
 * must settle pending browser input and finish ALL asynchronous preparation
 * before locking, then recheck its destination and transfer in the same turn.
 * This lock neither drains input nor establishes native IME safety.
 *
 * The unlocked state contributes no facet values, preserving independent
 * disabled guards. Each acquisition owns its release token. Keep this extension
 * installed while a lease exists; verify release before retaining a suspended
 * state. An unresolved refusal throws RitualSourceV2FenceError. The lock is an
 * input guard, not a barrier to programmatic source transactions.
 */
export function createRitualSourceV2Fence(): {
  extension: Extension;
  /** Useful before retaining a suspended state; missing extensions are not held. */
  isHeld(state: EditorState): boolean;
  lock(
    view: FenceView,
    snapshot: Snapshot,
    current: () => boolean,
    input: RitualSourceV2InputGuard,
  ): RitualSourceV2FenceLease | null;
} {
  const set = StateEffect.define<symbol | null>(),
    held = StateField.define<symbol | null>({
      create: () => null,
      update(value, transaction) {
        for (const effect of transaction.effects)
          if (effect.is(set)) value = effect.value;
        return value;
      },
    });
  const extension = [
    held,
    Prec.highest([
      EditorState.readOnly.computeN([held], (state) =>
        state.field(held) !== null ? [true] : [],
      ),
      EditorView.editable.computeN([held], (state) =>
        state.field(held) !== null ? [false] : [],
      ),
    ]),
  ];
  return {
    extension,
    isHeld: (state) => state.field(held, false) != null,
    lock(view, snapshot, current, input) {
      const token = Symbol("source fence");
      const exact = () =>
        current() &&
        input.matches(snapshot) &&
        view.dom.isConnected &&
        !view.composing &&
        !view.compositionStarted &&
        view.state.doc === snapshot.document &&
        ritualSourceIdentityRevision(view.state) === snapshot.ownership;
      const release = (): boolean => {
        try {
          if (view.state.field(held, false) !== token) return true;
          try {
            // Effects-only: bypass vetoing filters, preserving text/identities.
            view.dispatch({ effects: set.of(null), filter: false });
          } catch {
            // A wrapper may throw after applying; the resulting state decides.
          }
          return view.state.field(held, false) !== token;
        } catch {
          return false;
        }
      };
      try {
        if (
          !exact() ||
          view.state.readOnly ||
          !view.state.facet(EditorView.editable) ||
          view.state.field(held, false) !== null
        )
          return null;
        view.dispatch({ effects: set.of(token) });
        if (
          !exact() ||
          !view.state.readOnly ||
          view.state.facet(EditorView.editable) ||
          view.state.field(held, false) !== token
        ) {
          if (!release()) throw new RitualSourceV2FenceError();
          return null;
        }
        return { release };
      } catch {
        // A failed dispatch may already have installed the token. Refusal must
        // distinguish a verified cleanup from an unresolved physical guard.
        if (!release()) throw new RitualSourceV2FenceError();
        return null;
      }
    },
  };
}
