import { observeRitualSourceV2Input } from "./ritualSourceV2Input";
import { prepareRitualSourceV2VisualTransfer } from "./ritualSourceV2VisualTransfer";

type TransferOptions = Parameters<
  typeof prepareRitualSourceV2VisualTransfer
>[0];
type Result = Awaited<ReturnType<typeof prepareRitualSourceV2VisualTransfer>>;
type Prepared = Extract<Result, { kind: "prepared" }>;
/** Attach to one committed Source view/configuration, before first input.
 * Source capture ownership is separate: keep it owned until actual destruction.
 * The destination lifetime callback belongs to its pending/active surface nonce,
 * never this boundary's `alive` flag. A successful departure destroys this owner.
 */
export function attachRitualSourceV2VisualBoundary(
  options: Pick<TransferOptions, "view" | "editing" | "fence"> & {
    sourceCurrent(): boolean;
  },
) {
  const { view, editing, fence } = options;
  let alive = true,
    retiring = false,
    pending: AbortController | null = null;
  const quiet = observeRitualSourceV2Input(
    view,
    () => alive && options.sourceCurrent(),
  );
  return {
    /** Consume or dispose every prepared lease in the caller's finally.
     * Target current must use its parent load/target nonce, not Source lifetime.
     */
    async prepare(
      transfer: Pick<TransferOptions, "signal" | "current" | "prepare">,
    ): Promise<Result> {
      if (
        !alive ||
        pending ||
        transfer.signal.aborted ||
        !options.sourceCurrent()
      )
        return { kind: "busy" };
      const operation = new AbortController();
      const cancel = () => operation.abort();
      pending = operation;
      transfer.signal.addEventListener("abort", cancel, { once: true });
      const cleanup = () => {
        transfer.signal.removeEventListener("abort", cancel);
        if (pending === operation) pending = null;
      };
      let result: Result;
      try {
        result = await prepareRitualSourceV2VisualTransfer({
          view,
          editing,
          fence,
          quiet,
          signal: operation.signal,
          current: transfer.current,
          prepare: transfer.prepare,
        });
      } catch {
        cleanup();
        return { kind: "unavailable" };
      }
      if (result.kind !== "prepared") {
        cleanup();
        return result;
      }
      const prepared = result;
      if (!alive || operation.signal.aborted || !options.sourceCurrent()) {
        const disposed = prepared.dispose();
        cleanup();
        return disposed.kind === "blocked" ? disposed : { kind: "busy" };
      }
      let finished = false,
        finishing = false;
      const finish: Prepared["finish"] = (destroyLeaving) => {
        if (finished || finishing) return { kind: "closed" };
        if (!alive || !options.sourceCurrent()) {
          operation.abort();
          const disposed = prepared.dispose();
          finished = true;
          cleanup();
          return disposed.kind === "blocked" ? disposed : { kind: "closed" };
        }
        finishing = true;
        try {
          return prepared.finish(() => {
            retiring = true;
            try {
              destroyLeaving();
            } finally {
              retiring = false;
            }
          });
        } finally {
          finishing = false;
          finished = true;
          cleanup();
        }
      };
      return {
        ...prepared,
        finish,
        dispose() {
          if (finished) return { kind: "closed" };
          // The inner finalizer records abandonment; let the outer attempt
          // decide physical lifetime and release its operation exactly once.
          if (finishing) return prepared.dispose();
          finished = true;
          try {
            return prepared.dispose();
          } finally {
            cleanup();
          }
        },
      };
    },
    dispose() {
      if (!alive) return;
      alive = false;
      // React unmount cleanup is synchronous INSIDE our own finalizer. Expected
      // retirement stops Source observation, but must not cancel its destination.
      try {
        if (!retiring) pending?.abort();
      } finally {
        quiet.dispose();
      }
    },
  };
}
