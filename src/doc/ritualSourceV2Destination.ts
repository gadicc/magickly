import {
  EditorState,
  type Extension,
  Prec,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import { EditorView, ViewPlugin } from "@uiw/react-codemirror";
import {
  ritualSourceIdentityRevision,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import type { RitualSourceV2Editing } from "./ritualSourceV2Editing";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

type Recovery = ReturnType<RitualSourceV2Editing["recovery"]>;
/** Failed refuses reconstruction but retains recovery until explicit close. */
export type RitualSourceV2DestinationPhase =
  | "pending"
  | "active"
  | "failed"
  | "terminal";
/** Physical lifetime follows the configuration, including Activity replacement
 * views. Core keeps this port, never a per-view Ready or prepared lease.
 */
export interface RitualSourceV2DestinationSurface {
  current(): boolean;
  recovery(): Recovery | null;
  /** Focus only after successful Core adoption and destination activation. */
  focus(): boolean;
  /** Real physical close, independent of a consumed preparation's cleanup. */
  dispose(): void;
}
/** Single-view proof. Core must adopt capture BEFORE activate, in the same turn.
 * A failed activation can contain newer input: retain both Source and leaving
 * Visual recovery, never roll back over it. No native input drainage is implied.
 */
export type RitualSourceV2DestinationPreparation =
  | { readonly kind: "busy" | "invalid" | "unavailable" }
  | {
      readonly kind: "prepared";
      readonly document: RitualSemanticDocumentV2;
      readonly recovery: Recovery;
      readonly surface: RitualSourceV2DestinationSurface;
      canActivate(): boolean;
      activate(): boolean;
      /** Release this proof only. Core explicitly closes an abandoned candidate
       * through surface.dispose; preparation cleanup never closes a live view.
       */
      dispose(): void;
    };
/** Trusted SourceEditor binding. retire is synchronous, idempotent and must
 * preserve final capture while destroying the actual view; it never uses React
 * flushSync. This module does not terminate the Core-owned parser worker.
 */
export interface RitualSourceV2DestinationBinding {
  readonly view: EditorView;
  readonly editing: RitualSourceV2Editing;
  readonly mount: HTMLElement;
  /** Attach ordinary active-input boundaries after first native enablement,
   * before revealing/focusing. Reconstructed active views bind them at creation.
   */
  activated(): void;
  /** Refuse active boundaries when first activation failed after enablement. */
  deactivated(): void;
  retire(): void;
}
/** Actual Source destination, opt-in and fixed per configuration. Construction
 * consults phase before creating native input resources. Pending status/errors
 * belong to the caller's candidate scope, not the leaving editor's status.
 */
export interface RitualSourceV2Destination {
  readonly extension: Extension;
  readonly phase: RitualSourceV2DestinationPhase;
  readonly surface: RitualSourceV2DestinationSurface;
  /** Call BEFORE constructing CM. Failed/terminal configurations never create
   * a view. A non-current lifetime is retired; replace its generation rather
   * than toggling that same lifetime back to current.
   */
  prepareMount(mount: HTMLElement): boolean;
  /** Bind only the actual view. Old cleanup cannot detach a successor binding. */
  bind(binding: RitualSourceV2DestinationBinding): () => void;
  prepare(
    expected: RitualSemanticDocumentV2,
    signal: AbortSignal,
  ): Promise<RitualSourceV2DestinationPreparation>;
}

const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );

/** Pure allocation: no DOM or worker until SourceEditor binds. current covers
 * candidate/active lifetime; sourceCurrent is Core's live adopted capture scope.
 * Neither predicate may derive from a parser wrapper token or initial text.
 */
export function createRitualSourceV2Destination(options: {
  current(): boolean;
  sourceCurrent(): boolean;
}): RitualSourceV2Destination {
  let phase: RitualSourceV2DestinationPhase = "pending",
    binding: RitualSourceV2DestinationBinding | null = null,
    cancel: (() => void) | null = null,
    retainedEditing: RitualSourceV2Editing | null = null;
  const setClosed = StateEffect.define<boolean>();
  const closed = StateField.define<boolean>({
    create: () => phase !== "active",
    update(value, transaction) {
      for (const effect of transaction.effects)
        if (effect.is(setClosed)) value = effect.value;
      return value;
    },
  });
  // Public view incarnation and DOM input observations supplement immutable CM
  // proof. They are not a promise about native EditContext/IME drainage.
  const witness = ViewPlugin.fromClass(
    class {
      epoch = 0;
    },
    {
      eventHandlers: Object.fromEntries(
        ["beforeinput", "input", "compositionstart", "compositionend"].map(
          (event) => [
            event,
            function (this: { epoch: number }) {
              this.epoch++;
              return false;
            },
          ],
        ),
      ),
    },
  );
  const lifetimeCurrent = () => {
    try {
      return options.current();
    } catch {
      return false;
    }
  };
  const current = (owned: RitualSourceV2DestinationBinding) => {
    try {
      return (
        (phase === "pending" || phase === "active") &&
        binding === owned &&
        lifetimeCurrent() &&
        owned.view.dom.isConnected &&
        owned.view.dom.parentElement === owned.mount
      );
    } catch {
      return false;
    }
  };
  const sourceCurrent = () => {
    try {
      return options.sourceCurrent();
    } catch {
      return false;
    }
  };
  const remember = (owned: RitualSourceV2DestinationBinding) => {
    owned.editing.remember(owned.view);
    return owned.editing.recovery();
  };
  const surface: RitualSourceV2DestinationSurface = {
    current: () =>
      phase === "active" && !!binding && current(binding) && sourceCurrent(),
    recovery() {
      // Recovery is data, independent of live input authority. The fixed
      // editing owner also sees final destruction blur AFTER unbind.
      if (binding) {
        try {
          remember(binding);
        } catch {
          /* Retain the last immutable capture if the physical view is faulty. */
        }
      }
      return retainedEditing?.recovery() ?? null;
    },
    focus() {
      if (!surface.current() || binding!.mount.hidden || binding!.mount.inert)
        return false;
      binding!.view.focus();
      return binding!.view.hasFocus;
    },
    dispose() {
      if (phase === "terminal") return;
      const owned = binding;
      // Keep SourceSession's independently owned Core capture live for final
      // blur. Only this physical controller becomes terminal here.
      phase = "terminal";
      cancel?.();
      if (!owned) return;
      try {
        remember(owned);
      } finally {
        try {
          owned.retire();
        } finally {
          if (binding === owned) binding = null;
          owned.mount.hidden = true;
          owned.mount.inert = true;
        }
      }
    },
  };
  return {
    get phase() {
      return phase;
    },
    extension: [
      closed,
      witness,
      Prec.highest([
        EditorState.readOnly.computeN([closed], (state) =>
          state.field(closed) ? [true] : [],
        ),
        EditorView.editable.computeN([closed], (state) =>
          state.field(closed) ? [false] : [],
        ),
      ]),
    ],
    surface,
    prepareMount(mount) {
      const permitted =
        (phase === "pending" || phase === "active") && lifetimeCurrent();
      mount.hidden = !permitted || phase !== "active";
      mount.inert = !permitted || phase !== "active";
      return permitted;
    },
    bind(owned) {
      if (phase === "terminal" || phase === "failed") {
        owned.retire();
        return () => {};
      }
      if (binding) throw new Error("Source destination is already bound");
      if (retainedEditing && retainedEditing !== owned.editing)
        throw new Error("Source destination editing owner changed");
      binding = owned;
      retainedEditing = owned.editing;
      return () => {
        if (binding !== owned) return;
        cancel?.();
        binding = null;
      };
    },
    async prepare(expected, signal) {
      const owned = binding;
      if (
        !owned ||
        phase !== "pending" ||
        cancel ||
        signal.aborted ||
        !current(owned)
      )
        return { kind: "busy" };
      const { view, editing, mount } = owned;
      const hold = editing.holdReadonlyProjection(view);
      if (!hold) return { kind: "busy" };
      let open = true,
        consumed = false,
        retained = false;
      const release = () => {
        if (!open) return;
        open = false;
        signal.removeEventListener("abort", release);
        if (cancel === release) cancel = null;
        hold.release();
      };
      cancel = release;
      signal.addEventListener("abort", release, { once: true });
      const instance = view.plugin(witness),
        epoch = instance?.epoch,
        selection = view.state.selection;
      const readonly = () =>
        open &&
        phase === "pending" &&
        !signal.aborted &&
        current(owned) &&
        mount.hidden &&
        mount.inert &&
        !view.composing &&
        !view.compositionStarted &&
        view.plugin(witness) === instance &&
        instance !== null &&
        instance.epoch === epoch &&
        view.state.selection.eq(selection) &&
        view.state.field(closed, false) === true &&
        view.state.readOnly &&
        !view.state.facet(EditorView.editable);
      try {
        if (!readonly()) return { kind: "busy" };
        const result = await hold.check();
        if (!readonly()) return { kind: "busy" };
        if (result.kind !== "prepared") return { kind: result.kind };
        const { document, observed, projection } = result.value;
        if (canonical(document) !== canonical(expected))
          return { kind: "invalid" };
        if (
          view.state.doc !== observed.document ||
          ritualSourceIdentityRevision(view.state) !== observed.ownership
        )
          return { kind: "busy" };
        const seed = seedRitualSourceIdentities(
          projection.sourceIdentities,
          view.state.doc.length,
        );
        view.dispatch({
          effects: seed,
          annotations: Transaction.addToHistory.of(false),
        });
        const unchanged = () =>
          current(owned) &&
          view.state.doc === observed.document &&
          ritualSourceIdentityRevision(view.state) === seed.value &&
          view.state.selection.eq(selection) &&
          view.plugin(witness) === instance &&
          instance?.epoch === epoch &&
          !view.composing &&
          !view.compositionStarted;
        if (!readonly() || !unchanged()) return { kind: "busy" };
        const recovery = remember(owned);
        // Compute guard eligibility and the entire state transition while the
        // leaving editor still exists. Opening cannot override another guard;
        // any intervening state reconfiguration invalidates this transaction.
        const opening = view.state.update({
          effects: setClosed.of(false),
          filter: false,
          annotations: Transaction.addToHistory.of(false),
        });
        if (
          opening.state.readOnly ||
          !opening.state.facet(EditorView.editable) ||
          opening.state.doc !== observed.document ||
          ritualSourceIdentityRevision(opening.state) !== seed.value ||
          !opening.state.selection.eq(selection) ||
          opening.state.field(closed, false) !== false
        )
          return { kind: "busy" };
        // Keep the prepared proof/abort token, but release the data-check hold
        // BEFORE Core promotion. It must not suppress active Source validation.
        hold.release();
        const canActivate = () =>
          readonly() && unchanged() && view.state === opening.startState;
        const prepared: RitualSourceV2DestinationPreparation = {
          kind: "prepared",
          document,
          recovery,
          surface,
          canActivate,
          activate() {
            if (consumed || !canActivate() || !sourceCurrent()) return false;
            consumed = true;
            release();
            phase = "active";
            try {
              view.dispatch(opening);
              owned.activated();
              if (
                unchanged() &&
                sourceCurrent() &&
                !view.state.readOnly &&
                view.state.facet(EditorView.editable) &&
                view.state.field(closed, false) === false
              ) {
                mount.hidden = false;
                mount.inert = false;
                return true;
              }
            } catch {
              /* Preserve latest input; the caller retains both recovery forms. */
            }
            // A trusted callback may synchronously close/unbind during enable.
            // Keep terminal ownership and never touch its destroyed view again.
            if (phase !== "active" || binding !== owned) return false;
            phase = "failed";
            try {
              owned.deactivated();
            } catch {
              /* Freeze and retain recovery even if a boundary failed to close. */
            }
            try {
              view.dispatch({ effects: setClosed.of(true), filter: false });
            } catch {
              /* A failed freeze requires trusted physical disposal by Core. */
            }
            mount.hidden = true;
            mount.inert = true;
            try {
              remember(owned);
            } catch {
              /* Retain the editing owner's latest immutable recovery. */
            }
            return false;
          },
          dispose() {
            if (consumed || !open) return;
            release();
          },
        };
        retained = true;
        return prepared;
      } catch {
        return { kind: "unavailable" };
      } finally {
        // A returned prepared lease keeps the token until consume/abort/dispose.
        // The data hold itself is always released, including on synchronous abort.
        hold.release();
        if (!retained) release();
      }
    },
  };
}
