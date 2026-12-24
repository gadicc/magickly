/** Captures already-held editor bytes privately. Persistence must use the original owner and local CAS. */
export interface LockedRecoveryHandle {
  persist(): Promise<void>;
}
/** A retained obligation needs explicit authorized recovery, not another IO retry. */
export class RecoveryBlockedError extends Error {
  constructor() {
    super("Recovery requires explicit resolution");
    this.name = "RecoveryBlockedError";
  }
}
export interface LockedRecoveryState {
  pending: number;
  saving: number;
  /** Includes terminal blocks, which remain protected but are not retried. */
  failed: number;
}

/**
 * This queue must outlive a route/coordinator. It holds only opaque persistence closures,
 * exposes no source/export method, and releases a handle only after durable success.
 */
export class LockedRecoveryQueue {
  private readonly pending = new Map<
    LockedRecoveryHandle,
    "pending" | "saving" | "failed" | "blocked"
  >();
  private readonly subscribers = new Set<
    (state: LockedRecoveryState) => void
  >();
  private readonly running = new Map<LockedRecoveryHandle, Promise<void>>();
  get state(): LockedRecoveryState {
    const values = [...this.pending.values()];
    return {
      pending: values.length,
      saving: values.filter((value) => value === "saving").length,
      failed: values.filter(
        (value) => value === "failed" || value === "blocked",
      ).length,
    };
  }
  /** Observe pending work for a later beforeunload/recovery UI; no bytes or handles are returned. */
  subscribe(listener: (state: LockedRecoveryState) => void): () => void {
    this.subscribers.add(listener);
    try {
      listener(this.state);
    } catch {
      /* An observer cannot discard recovery. */
    }
    return () => this.subscribers.delete(listener);
  }
  private notify() {
    for (const listener of this.subscribers) {
      try {
        listener(this.state);
      } catch {
        /* An observer cannot discard recovery. */
      }
    }
  }
  add(handle: LockedRecoveryHandle): void {
    if (this.pending.has(handle)) return;
    this.pending.set(handle, "pending");
    this.notify();
    void this.persist(handle);
  }
  private persist(handle: LockedRecoveryHandle): Promise<void> {
    const running = this.running.get(handle);
    if (running) return running;
    this.pending.set(handle, "saving");
    const attempt = Promise.resolve()
      .then(() => handle.persist())
      .then(
        () => {
          this.pending.delete(handle);
        },
        (error: unknown) => {
          this.pending.set(
            handle,
            error instanceof RecoveryBlockedError ? "blocked" : "failed",
          );
        },
      )
      .finally(() => {
        this.running.delete(handle);
        this.notify();
      });
    this.running.set(handle, attempt);
    // Observers may call retry() synchronously; they must find this same attempt.
    this.notify();
    return attempt;
  }
  /** Recheck a known handle after its owner explicitly resolves held recovery.
   * Wait the prior attempt before starting anew; unresolved blocks stay blocked.
   * This grants no source access and never deletes an arbitrary pending entry. */
  async recheckResolved(handle: LockedRecoveryHandle): Promise<boolean> {
    await this.running.get(handle)?.catch(() => {});
    if (!this.pending.has(handle)) return true;
    await this.persist(handle);
    return !this.pending.has(handle);
  }
  /** Retrying writes is allowed while locked; retrying never grants source/export capability. */
  async retry(): Promise<void> {
    await Promise.all(
      [...this.pending.entries()]
        .filter(([, state]) => state !== "blocked")
        .map(([handle]) => this.persist(handle)),
    );
  }
}

/** Warn only while opaque recovery is not durable, including after an editor unmounts. */
export function watchRecoveryDeparture(
  queue: LockedRecoveryQueue,
  target: EventTarget,
): () => void {
  let listening = false;
  const unload = (event: Event) => {
    if (!queue.state.pending) return;
    event.preventDefault();
    (event as BeforeUnloadEvent).returnValue = "";
    void queue.retry();
  };
  const remove = queue.subscribe(({ pending }) => {
    if (pending > 0 && !listening) {
      listening = true;
      target.addEventListener("beforeunload", unload);
    } else if (pending === 0 && listening) {
      listening = false;
      target.removeEventListener("beforeunload", unload);
    }
  });
  return () => {
    remove();
    target.removeEventListener("beforeunload", unload);
  };
}
