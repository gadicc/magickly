/** Narrow Web Locks boundary: never queue behind another tab and never steal. */
export interface RitualDraftLockManager {
  request(
    name: string,
    options: { mode: "exclusive"; ifAvailable: true },
    callback: (lock: object | null) => Promise<void>,
  ): Promise<unknown>;
}
export type RitualDraftWriterOutcome =
  | "writer"
  | "occupied"
  | "unsupported"
  | "unavailable"
  | "disposed";
export type RitualDraftWriterEnd =
  | Exclude<RitualDraftWriterOutcome, "writer">
  | "lost";
export type RitualDraftWriterFailure =
  | "AbortError"
  | "SecurityError"
  | "InvalidStateError"
  | "NotSupportedError"
  | "UnknownError"
  | "Error";
/** A late caller belongs to an inactive generation, rather than a failed write. */
export class RitualDraftWriterInactiveError extends Error {
  constructor() {
    super("Draft writer is inactive");
    this.name = "RitualDraftWriterInactiveError";
  }
}
/** Ownership ended unexpectedly; jobs not started must stay unexecuted. */
export class RitualDraftWriterLostError extends Error {
  constructor() {
    super("Draft writer lost ownership");
    this.name = "RitualDraftWriterLostError";
  }
}
interface Reservation {
  disposing: boolean;
  release: Promise<void>;
}
const owners = new Map<string, Reservation>();
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function failureName(cause: unknown): RitualDraftWriterFailure {
  try {
    const name = (cause as { name?: unknown } | null)?.name;
    if (
      typeof name === "string" &&
      [
        "AbortError",
        "SecurityError",
        "InvalidStateError",
        "NotSupportedError",
        "UnknownError",
      ].includes(name)
    )
      return name as RitualDraftWriterFailure;
  } catch {}
  return "Error";
}

/**
 * Local-only queue under a versioned account/ritual Web Lock. Construct in a
 * committed effect, never during render: construction reserves ownership.
 * Capture immutable local operations before run(); handle each returned promise.
 * Accepted work drains during disposal. Never put network waits in this queue,
 * or await run()/dispose()/ended or a same-key successor inside a queued job.
 * Fire-and-forget disposal
 * inside a job is permitted. Drop late HTTP results after disposal; pending
 * stays durable for replay. Unexpected lock loss cancels jobs not yet started;
 * already-running operations cannot be aborted and are drained before handoff.
 */
export class RitualDraftWriterV2 {
  readonly ready: Promise<RitualDraftWriterOutcome>;
  /** Loss is reported before drain; await dispose() before constructing a replacement.
   * Never await this lifecycle signal inside a queued job. */
  readonly ended: Promise<RitualDraftWriterEnd>;
  private phase: RitualDraftWriterOutcome | "checking" = "checking";
  private disposed = false;
  private lost = false;
  private failureValue: RitualDraftWriterFailure | undefined;
  private queue: Promise<void> = Promise.resolve();
  private readonly held = deferred<void>();
  private readonly cancel = deferred<void>();
  private readonly released = deferred<void>();
  private readonly end = deferred<RitualDraftWriterEnd>();
  private readonly reservation: Reservation = {
    disposing: false,
    release: this.released.promise,
  };
  private finished: Promise<void>;
  constructor(name: string, manager: RitualDraftLockManager | null) {
    const ready = deferred<RitualDraftWriterOutcome>();
    this.ready = ready.promise;
    this.ended = this.end.promise;
    const previous = owners.get(name);
    const cleanup = () => {
      if (owners.get(name) === this.reservation) owners.delete(name);
      this.released.resolve();
    };
    if (!manager || (previous && !previous.disposing)) {
      this.phase = manager ? "occupied" : "unsupported";
      ready.resolve(this.phase);
      this.end.resolve(this.phase);
      this.released.resolve();
      this.finished = Promise.resolve();
      return;
    }
    owners.set(name, this.reservation);
    this.finished = (async () => {
      const cancelled = previous
        ? await Promise.race([
            previous.release.then(() => false),
            this.cancel.promise.then(() => true),
          ])
        : false;
      if (this.disposed) {
        ready.resolve("disposed");
        this.end.resolve("disposed");
        // Disposal of a waiting successor must not await another owner's hung job,
        // but its release barrier must still keep that predecessor in the chain.
        if (cancelled && previous) void previous.release.then(cleanup);
        else cleanup();
        return;
      }
      let acquired = false;
      try {
        await manager.request(
          name,
          { mode: "exclusive", ifAvailable: true },
          async (lock) => {
            if (this.disposed) {
              ready.resolve("disposed");
              return;
            }
            if (!lock) {
              this.phase = "occupied";
              ready.resolve("occupied");
              return;
            }
            acquired = true;
            this.phase = "writer";
            ready.resolve("writer");
            await this.held.promise;
          },
        );
      } catch (cause) {
        this.failureValue = failureName(cause);
        if (acquired) {
          this.lost = true;
          this.end.resolve("lost");
          this.held.resolve();
        }
        if (!this.disposed) this.phase = "unavailable";
        ready.resolve(this.disposed ? "disposed" : "unavailable");
      } finally {
        if (this.phase === "checking") {
          this.phase = this.disposed ? "disposed" : "unavailable";
          ready.resolve(this.phase);
        }
        // Native rejection can end ownership while a local operation is running.
        // New jobs are already blocked; queued jobs check lost before starting.
        await this.queue;
        this.held.resolve();
        cleanup();
        this.end.resolve(
          this.lost
            ? "lost"
            : this.disposed
              ? "disposed"
              : this.phase === "occupied"
                ? "occupied"
                : "unavailable",
        );
      }
    })();
  }
  /** Live ownership guard; also bind late responses to the host generation. */
  get active() {
    return !this.disposed && !this.lost && this.phase === "writer";
  }
  /** Safe diagnostic name only; arbitrary messages and lock/account names are excluded. */
  get failure() {
    return this.failureValue;
  }
  /** Serialize already-captured local work; normal disposal drains accepted jobs. */
  run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.lost) return Promise.reject(new RitualDraftWriterLostError());
    if (!this.active)
      return Promise.reject(new RitualDraftWriterInactiveError());
    const job = this.queue.then(() => {
      if (this.lost) throw new RitualDraftWriterLostError();
      return operation();
    });
    // The queue handles its own failures to keep draining. Forward a separate
    // public promise so a caller that ignores a rejected write still gets the
    // normal unhandled-rejection signal; attach it before advancing the queue.
    const result = job.then((value) => value);
    this.queue = job.then(
      () => {},
      () => {},
    );
    return result;
  }
  /** Stop accepting work immediately. Waiting non-owners cancel without waiting for predecessors. */
  async dispose(): Promise<void> {
    if (!this.disposed) {
      this.disposed = true;
      this.phase = "disposed";
      this.reservation.disposing = true;
      this.cancel.resolve();
      await this.queue;
      this.held.resolve();
    }
    await this.finished;
  }
}
