import {
  isBoundedRitualSourceV2,
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";
import type {
  RitualSourceV2Result,
  RitualSourceV2Work,
} from "./ritualSourceV2Work";
import { isWellFormedRitualText } from "./ritualUnicode";

type WorkerPort = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror"
>;
interface Pending {
  work: RitualSourceV2Work;
  resolve(result: RitualSourceV2Result): void;
  reject(reason: Error): void;
  ignored: boolean;
}
const superseded = () =>
  new DOMException("Source check superseded", "AbortError");
const unavailable = () => new Error("Ritual source worker unavailable");

/**
 * One in-flight parse and one latest snapshot. Superseded promises reject with
 * AbortError; their replies never reach the host. Own one client per mounted
 * account/editor generation and dispose it on change, including worker failure.
 */
export class RitualSourceV2Client {
  private sequence = 0;
  private active: Pending | null = null;
  private pending: Pending | null = null;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly worker: WorkerPort) {
    worker.onmessage = (event: MessageEvent<RitualSourceV2Result>) => {
      const active = this.active,
        result = event.data;
      if (
        !active ||
        !result ||
        result.id !== active.work.id ||
        typeof result.ok !== "boolean" ||
        (result.ok &&
          (result.projection?.baseSource !== active.work.source ||
            !isBoundedRitualSourceV2(result.projection.documentJson) ||
            !isWellFormedRitualText(result.projection.documentJson) ||
            Object.hasOwn(result.projection, "document")))
      ) {
        this.stop(unavailable());
        return;
      }
      clearTimeout(this.timer);
      this.active = null;
      if (!active.ignored) active.resolve(result);
      const next = this.pending;
      this.pending = null;
      if (next) this.start(next);
    };
    worker.onerror = worker.onmessageerror = () => this.stop(unavailable());
  }

  /** Request the latest exact CodeMirror buffer, with its LF/UTF16 ownership map. */
  request(
    source: string,
    identities: readonly RitualSourceIdentity[],
  ): Promise<RitualSourceV2Result> {
    if (this.stopped) return Promise.reject(unavailable());
    if (!isBoundedRitualSourceV2(source))
      return Promise.reject(new TypeError("Invalid ritual source buffer"));
    const owned = readRitualSourceIdentities(identities, source.length);
    if (!owned)
      return Promise.reject(new TypeError("Invalid source identity snapshot"));
    this.invalidate();
    return new Promise((resolve, reject) => {
      const item: Pending = {
        work: { id: ++this.sequence, source, identities: owned },
        resolve,
        reject,
        ignored: false,
      };
      if (this.active) this.pending = item;
      else this.start(item);
    });
  }

  /** Invalidate replies at composition start or any host state change. */
  invalidate(): void {
    if (this.active && !this.active.ignored) {
      this.active.ignored = true;
      this.active.reject(superseded());
    }
    if (this.pending) this.pending.reject(superseded());
    this.pending = null;
  }

  /** Terminate this editor's worker and settle every outstanding request. */
  dispose(): void {
    this.stop(superseded());
  }

  private start(item: Pending) {
    this.active = item;
    // A load failure or hung parse must not leave Save waiting forever. Failure
    // is terminal for this client; the source buffer remains owned by the host.
    this.timer = setTimeout(() => this.stop(unavailable()), 30_000);
    try {
      this.worker.postMessage(item.work);
    } catch {
      this.stop(unavailable());
    }
  }

  private stop(reason: Error) {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.onmessageerror = null;
    this.worker.terminate();
    this.active?.reject(reason);
    this.pending?.reject(reason);
    this.active = this.pending = null;
  }
}

/** Same-origin static module worker; called only from a mounted browser editor. */
export function createRitualSourceV2Client(): RitualSourceV2Client {
  return new RitualSourceV2Client(
    new Worker(new URL("./ritualSourceV2.worker.ts", import.meta.url), {
      type: "module",
    }),
  );
}
