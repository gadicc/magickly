import { parseUniqueRitualJson } from "../doc/ritualJson";
import {
  type CeremonyTempleRequest,
  type CeremonyTempleResponse,
  readCeremonyTempleResponse,
} from "./ceremonyTempleContract";
import type { PermissionTransportAcceptance } from "./permissionContract";
import { TEMPLE_CONTEXT_PICKER_MAX_BYTES } from "./templeContextContract";

/** Bounded metadata only. Even a valid page grants no reading or context access. */
export async function readCeremonyTemplePage(
  response: Pick<Response, "body" | "headers">,
  request: CeremonyTempleRequest,
  transport: PermissionTransportAcceptance,
  signal?: AbortSignal,
): Promise<CeremonyTempleResponse | null> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
    complete = false;
  const abort = () => {
    void reader?.cancel().catch(() => {});
  };
  try {
    if (
      transport.status !== 200 ||
      !transport.sameOrigin ||
      !transport.uncached ||
      signal?.aborted
    )
      return null;
    const length = response.headers.get("content-length");
    if (
      length !== null &&
      (!/^\d+$/.test(length) ||
        !Number.isSafeInteger(Number(length)) ||
        Number(length) > TEMPLE_CONTEXT_PICKER_MAX_BYTES)
    )
      return null;
    if (!response.body) return null;
    reader = response.body.getReader();
    signal?.addEventListener("abort", abort, { once: true });
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0,
      text = "";
    for (;;) {
      if (signal?.aborted) return null;
      const next = await reader.read();
      if (signal?.aborted) return null;
      if (next.done) {
        complete = true;
        break;
      }
      if (!(next.value instanceof Uint8Array)) return null;
      bytes += next.value.byteLength;
      if (bytes > TEMPLE_CONTEXT_PICKER_MAX_BYTES) return null;
      text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();
    const reply = readCeremonyTempleResponse(
      parseUniqueRitualJson(text),
      request,
    );
    return signal?.aborted ? null : reply;
  } catch {
    return null;
  } finally {
    signal?.removeEventListener("abort", abort);
    if (!complete) {
      try {
        if (reader) await reader.cancel();
        else await response.body?.cancel();
      } catch {
        /* Already aborted. */
      }
    }
    reader?.releaseLock();
  }
}
