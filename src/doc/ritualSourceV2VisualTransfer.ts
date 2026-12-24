import type { EditorView } from "@uiw/react-codemirror";
import { ritualSourceIdentityRevision } from "./ritualSourceIdentities";
import type { RitualSourceIdentity } from "./ritualSourceIdentityContract";
import type { RitualSourceV2Editing } from "./ritualSourceV2Editing";
import {
  createRitualSourceV2Fence,
  RitualSourceV2FenceError,
} from "./ritualSourceV2Fence";
import type { observeRitualSourceV2Input } from "./ritualSourceV2Input";
import type { PreparedRitualVisualV2 } from "./ritualVisualV2Mount";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

type Target = Extract<PreparedRitualVisualV2, { status: "ready" }>;
type Outcome =
  | "activated"
  | "retained"
  | "recreate-source"
  | "blocked"
  | "closed";
type TransferResult =
  | { kind: Exclude<Outcome, "activated" | "recreate-source" | "blocked"> }
  | {
      kind: "activated";
      /** Latest leaving raw data for a same-turn coordinator fallback. */
      recovery: ReturnType<RitualSourceV2Editing["recovery"]>;
    }
  | {
      kind: "blocked";
      recovery: ReturnType<RitualSourceV2Editing["recovery"]>;
    }
  | {
      kind: "recreate-source";
      recovery: ReturnType<RitualSourceV2Editing["recovery"]>;
    };
/** Prepared physical transfer or an explicit refusal/cleanup failure. */
export type RitualSourceV2VisualPreparation =
  | { kind: "busy" | "invalid" | "unavailable" }
  | Extract<TransferResult, { kind: "blocked" }>
  | {
      kind: "prepared";
      document: RitualSemanticDocumentV2;
      /** Original hints the worker observed, before it allocated new IDs. */
      observedIdentities: readonly RitualSourceIdentity[];
      /** Raw CRLF plus the worker's checked LF/UTF16 identities. */
      projection: {
        source: string;
        identities: readonly RitualSourceIdentity[];
      };
      /** No await between this call's lock, destruction and activation. */
      finish(destroyLeaving: () => void): TransferResult;
      /** A reentrant call returns closed; the outer finish owns the outcome. */
      dispose(): TransferResult;
    };
/** Prepare entirely while the leaving source remains generation-owned/editable.
 * The final callback must synchronously remember AND physically destroy the old
 * CM view (a React caller uses flushSync outside a lifecycle). DOM removal is
 * additionally checked; it does not substitute for that trusted ownership port.
 * A recreate-source result carries latest raw recovery, not checked semantic
 * authority. Re-check the caller load nonce before mounting a fresh generation.
 * Blocked keeps the projection hold; the owner must resolve physical cleanup.
 */
export async function prepareRitualSourceV2VisualTransfer(options: {
  view: EditorView;
  editing: RitualSourceV2Editing;
  quiet: ReturnType<typeof observeRitualSourceV2Input>;
  fence: ReturnType<typeof createRitualSourceV2Fence>;
  signal: AbortSignal;
  /** Load/transfer scope, kept current until physical destruction has finished. */
  current(): boolean;
  prepare(
    document: RitualSemanticDocumentV2,
    signal: AbortSignal,
    current: () => boolean,
  ): Promise<Target | null>;
}): Promise<RitualSourceV2VisualPreparation> {
  const { view, editing, quiet, fence, signal } = options;
  const current = () => !signal.aborted && options.current();
  if (!current()) return { kind: "busy" };
  const hold = editing.holdProjection(view);
  if (!hold) return { kind: "busy" };
  const node = view.dom,
    root = view.root;
  const wasFocused = node.contains(root.activeElement);
  let target: Target | null = null,
    open = true,
    transferred = false,
    activated = false,
    finishing = false,
    abandoned = false,
    cleanupFailed = false;
  const discardTarget = () => {
    try {
      target?.dispose();
    } catch {}
    target = null;
  };
  const cleanup = (releaseHold = true): boolean => {
    if (finishing) {
      abandoned = true;
      return false;
    }
    if (!open) return !cleanupFailed;
    open = false;
    signal.removeEventListener("abort", onAbort);
    // After physical destruction the plugin already destroyed its session. An
    // ambiguous teardown/fence failure keeps projection frozen for owner cleanup.
    if (releaseHold) {
      try {
        hold.release();
      } catch {
        cleanupFailed = true;
      }
    }
    if (!activated) discardTarget();
    return !cleanupFailed;
  };
  const onAbort = () => {
    cleanup();
  };
  const refocus = () => {
    try {
      if (!wasFocused || !options.current() || !node.isConnected) return;
      const active = root.activeElement;
      if (!active || active === node.ownerDocument.body) view.focus();
    } catch {}
  };
  const sameIdentities = (
    a: readonly RitualSourceIdentity[],
    b: readonly RitualSourceIdentity[],
  ) =>
    a.length === b.length &&
    a.every(
      (entry, index) => entry.at === b[index].at && entry.id === b[index].id,
    );
  signal.addEventListener("abort", onAbort, { once: true });
  const blocked = (): Extract<TransferResult, { kind: "blocked" }> => ({
    kind: "blocked",
    recovery: editing.recovery(),
  });
  const prepare = async (): Promise<RitualSourceV2VisualPreparation> => {
    try {
      const initial = await quiet.prepareToDestroy(signal);
      if (!initial || !current()) return { kind: "busy" };
      const checked = await hold.check();
      if (checked.kind !== "prepared") return { kind: checked.kind };
      const proof = checked.value;
      if (
        !current() ||
        initial.document !== proof.observed.document ||
        initial.ownership !== proof.observed.ownership
      )
        return { kind: "busy" };
      const prepared = await options.prepare(proof.document, signal, current);
      if (!open || !current() || !node.isConnected) {
        try {
          prepared?.dispose();
        } catch {}
        return { kind: "busy" };
      }
      target = prepared;
      if (!target) return { kind: "unavailable" };
      // Re-entering source during slow preparation means the user resumed it.
      // Refuse rather than blurring the newly reacquired focus a second time.
      if (node.contains(root.activeElement)) return { kind: "busy" };
      const final = await quiet.prepareToDestroy(signal);
      if (
        !final ||
        !current() ||
        final.document !== proof.observed.document ||
        final.ownership !== proof.observed.ownership
      )
        return { kind: "busy" };
      const recovery = editing.recovery();
      if (
        recovery.source.replace(/\r\n?/g, "\n") !==
          proof.projection.sourceBuffer ||
        !sameIdentities(recovery.identities, final.sourceIdentities) ||
        !sameIdentities(proof.observed.sourceIdentities, final.sourceIdentities)
      )
        return { kind: "busy" };
      const guard = quiet.guardForFence(fence);
      const exact = () =>
        open &&
        !abandoned &&
        current() &&
        node.isConnected &&
        view.state.doc === final.document &&
        ritualSourceIdentityRevision(view.state) === final.ownership &&
        guard.matches(final);
      const result = {
        kind: "prepared" as const,
        document: proof.document,
        observedIdentities: proof.observed.sourceIdentities,
        projection: {
          source: recovery.source,
          identities: proof.projection.sourceIdentities,
        },
        finish(destroyLeaving: () => void): TransferResult {
          if (!open) return cleanupFailed ? blocked() : { kind: "closed" };
          if (finishing) return { kind: "closed" };
          finishing = true;
          const destination = target;
          const acquired: { lease: ReturnType<typeof fence.lock> } = {
            lease: null,
          };
          let teardownAttempted = false;
          let outcome: Outcome = "retained";
          const attempt = (): Outcome => {
            if (!destination?.canActivate() || !exact()) return "retained";
            acquired.lease = fence.lock(
              view,
              final,
              () => !abandoned && current(),
              guard,
            );
            if (!acquired.lease) return "retained";
            // A destination guard may synchronously run host code. Recheck
            // leaving authority AFTER it, before destructive physical teardown.
            if (!destination.canActivate() || !exact()) return "retained";
            teardownAttempted = true;
            destroyLeaving();
            if (node.isConnected) return "blocked";
            // Physical cleanup can synchronously capture one last source edit.
            // Read only the adapter's retained data after destruction, never CM.
            const latest = editing.recovery();
            if (
              latest.source !== recovery.source ||
              !sameIdentities(latest.identities, final.sourceIdentities)
            )
              return "recreate-source";
            if (
              abandoned ||
              !current() ||
              !destination.activate() ||
              abandoned ||
              !current()
            )
              return "recreate-source";
            activated = true;
            return "activated";
          };
          try {
            outcome = attempt();
          } catch (error) {
            outcome = teardownAttempted
              ? node.isConnected
                ? "blocked"
                : "recreate-source"
              : error instanceof RitualSourceV2FenceError
                ? "blocked"
                : "retained";
          }
          // Never touch a destroyed view. A throwing teardown with a remaining
          // node has unknown lifetime, so its caller must resolve cleanup.
          if (!teardownAttempted && acquired.lease) {
            try {
              if (!acquired.lease.release()) outcome = "blocked";
            } catch {
              outcome = "blocked";
            }
          }
          if (outcome === "blocked") cleanupFailed = true;
          finishing = false;
          if (!cleanup(outcome !== "blocked" && !teardownAttempted))
            outcome = "blocked";
          if (outcome === "retained") refocus();
          return outcome === "activated" ||
            outcome === "recreate-source" ||
            outcome === "blocked"
            ? { kind: outcome, recovery: editing.recovery() }
            : { kind: outcome };
        },
        dispose(): TransferResult {
          if (!open) return cleanupFailed ? blocked() : { kind: "closed" };
          if (finishing) {
            abandoned = true;
            return { kind: "closed" };
          }
          if (!cleanup())
            return { kind: "blocked", recovery: editing.recovery() };
          refocus();
          return { kind: "retained" };
        },
      };
      transferred = true; // Transfer cleanup ownership to the returned object.
      return result;
    } catch {
      return { kind: "unavailable" };
    }
  };
  const result = await prepare();
  if (!transferred) {
    if (!cleanup()) return blocked();
    refocus();
  }
  return result;
}
