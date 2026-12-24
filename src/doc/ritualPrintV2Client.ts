import type {
  RitualPrintV2FailureCode,
  RitualPrintV2Work,
} from "./ritualPrintV2Protocol";
import { isBoundedRitualSourceV2 } from "./ritualSourceIdentityContract";
import { isWellFormedRitualText } from "./ritualUnicode";

type Port = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror"
>;
/** Fixed transport codes; worker exception text never becomes a user diagnostic. */
export class RitualPrintV2Error extends Error {
  constructor(readonly code: RitualPrintV2FailureCode) {
    super("Ritual source projection could not be printed");
    this.name = "RitualPrintV2Error";
  }
}
/** Browser-only projection options; factory injection supports isolated synthetic tests. */
export interface RitualPrintV2Options {
  /** Cancel on account/load replacement, editor disposal or a newer visual document. */
  readonly signal?: AbortSignal;
  /** Called lazily after bounds checks; defaults to the same-origin module worker. */
  readonly createWorker?: () => Port;
  /** Positive finite integer milliseconds; defaults to 30 seconds. */
  readonly timeoutMs?: number;
}
/** One bounded worker request; every completion/abort/error terminates the worker. */
export function printRitualSourceV2(
  documentJson: string,
  options: RitualPrintV2Options = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  )
    return Promise.reject(new RitualPrintV2Error("unavailable"));
  if (options.signal?.aborted)
    return Promise.reject(new DOMException("Print superseded", "AbortError"));
  // Shared predicate is strictly a UTF8 byte bound: no line count/length restriction.
  if (
    !isBoundedRitualSourceV2(documentJson) ||
    !isWellFormedRitualText(documentJson)
  )
    return Promise.reject(new RitualPrintV2Error("invalid-document"));
  let worker: Port;
  try {
    worker = options.createWorker
      ? options.createWorker()
      : new Worker(new URL("./ritualPrintV2.worker.ts", import.meta.url), {
          type: "module",
        });
  } catch {
    return Promise.reject(new RitualPrintV2Error("unavailable"));
  }
  return new Promise((resolve, reject) => {
    const work: RitualPrintV2Work = { id: 1, documentJson };
    let done = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (result: { source: string } | { error: Error }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      try {
        worker.terminate();
      } catch {}
      if ("source" in result) resolve(result.source);
      else reject(result.error);
    };
    const abort = () =>
      settle({ error: new DOMException("Print superseded", "AbortError") });
    worker.onmessage = (event: MessageEvent<unknown>) => {
      try {
        const data = event.data;
        if (!data || typeof data !== "object" || Array.isArray(data))
          return settle({ error: new RitualPrintV2Error("unavailable") });
        const result = data as Record<string, unknown>;
        if (result.id !== work.id || typeof result.ok !== "boolean")
          return settle({ error: new RitualPrintV2Error("unavailable") });
        if (!result.ok)
          return settle({
            error: new RitualPrintV2Error(
              result.code === "invalid-document" ||
                result.code === "output-limit"
                ? result.code
                : "unavailable",
            ),
          });
        if (
          typeof result.documentJson !== "string" ||
          result.documentJson !== documentJson ||
          typeof result.source !== "string" ||
          !isBoundedRitualSourceV2(result.source) ||
          !isWellFormedRitualText(result.source)
        )
          return settle({ error: new RitualPrintV2Error("unavailable") });
        settle({ source: result.source });
      } catch {
        settle({ error: new RitualPrintV2Error("unavailable") });
      }
    };
    worker.onerror = (event) => {
      event?.preventDefault();
      settle({ error: new RitualPrintV2Error("unavailable") });
    };
    worker.onmessageerror = () =>
      settle({ error: new RitualPrintV2Error("unavailable") });
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) return abort();
    timer = setTimeout(
      () => settle({ error: new RitualPrintV2Error("unavailable") }),
      timeoutMs,
    );
    try {
      worker.postMessage(work);
    } catch {
      settle({ error: new RitualPrintV2Error("unavailable") });
    }
  });
}
