import { parseUniqueRitualJson } from "../doc/ritualJson";
import { isWellFormedRitualText } from "../doc/ritualUnicode";
import {
  type CeremonyPayload,
  type CeremonyTombstone,
  ceremonyPayloadMaxBytes,
  readCeremonyPayloadJson,
  readCeremonyTombstoneJson,
} from "../temples/ceremonyPayload";
import {
  CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES,
  type CeremonyContextContentBinding,
  type CeremonyContextRequest,
  type CeremonyContextResponse,
  ceremonyContextResponseMaxBytes,
  parseCeremonyContextRequest,
  readCeremonyContextEnvelope,
} from "./ceremonyContextContract";
import type { PermissionTransportAcceptance } from "./permissionContract";

/** Parsed values are local only; no serialized reply can forge this module's accepted marker. */
export type AcceptedCeremonyContextResponse =
  | Exclude<CeremonyContextResponse, { kind: "available" | "withdrawn" }>
  | (Extract<CeremonyContextResponse, { kind: "available" }> & {
      readonly payload: CeremonyPayload;
    })
  | (Extract<CeremonyContextResponse, { kind: "withdrawn" }> & {
      readonly tombstone: CeremonyTombstone;
    });
const accepted = new WeakSet<object>(),
  utf8 = new TextEncoder();
function mark<T extends AcceptedCeremonyContextResponse>(value: T): T {
  accepted.add(value);
  return Object.freeze(value);
}
/** True only for this module's complete transport/content/hash validation, never a deserialized clone. */
export function isAcceptedCeremonyContextResponse(
  value: unknown,
): value is AcceptedCeremonyContextResponse {
  return value !== null && typeof value === "object" && accepted.has(value);
}
async function sha256(text: string): Promise<string> {
  if (!isWellFormedRitualText(text))
    throw new TypeError("Invalid ceremony context text");
  const bytes = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", utf8.encode(text)),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}
/** Stateless acceptance; the future consumer additionally fences account/epoch/pending identity and terminal withdrawals. */
export async function parseCeremonyContextResponse(
  input: CeremonyContextRequest,
  value: unknown,
  binding: CeremonyContextContentBinding,
  transport: PermissionTransportAcceptance,
): Promise<AcceptedCeremonyContextResponse | null> {
  try {
    const request = parseCeremonyContextRequest(input);
    if (!request) return null;
    if (
      transport.status !== 200 ||
      !transport.sameOrigin ||
      !transport.uncached ||
      binding.contentSha256 !== request.pin.contentSha256
    )
      return null;
    const limit = ceremonyPayloadMaxBytes(binding.schema),
      reply = readCeremonyContextEnvelope(value, request);
    if (!reply) return null;
    if (reply.kind === "available") {
      if (
        reply.source.length > limit ||
        utf8.encode(reply.source).byteLength > limit ||
        (await sha256(reply.source)) !== reply.payloadSha256
      )
        return null;
      const payload = readCeremonyPayloadJson(
        reply.source,
        binding.schema,
        reply.pin,
      );
      return payload ? mark({ ...reply, payload }) : null;
    }
    if (reply.kind === "withdrawn") {
      const tombstone = readCeremonyTombstoneJson(
        reply.tombstoneJson,
        reply.pin,
      );
      return tombstone && tombstone.payloadSha256 === reply.payloadSha256
        ? mark({ ...reply, tombstone })
        : null;
    }
    return mark(reply);
  } catch {
    return null;
  }
}
/** Bounded fatal streaming decode owns no borrowed chunk buffers; all failed/incomplete reads cancel. */
export async function readCeremonyContextResponse(
  response: Pick<Response, "body" | "headers">,
  request: CeremonyContextRequest,
  binding: CeremonyContextContentBinding,
  transport: PermissionTransportAcceptance,
  signal?: AbortSignal,
): Promise<AcceptedCeremonyContextResponse | null> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
    complete = false;
  const abort = () => {
    void reader?.cancel().catch(() => {});
  };
  try {
    if (
      transport.status !== 200 ||
      !transport.sameOrigin ||
      !transport.uncached
    )
      return null;
    const maximum = ceremonyContextResponseMaxBytes(binding.schema),
      length = response.headers.get("content-length");
    if (
      signal?.aborted ||
      (length !== null &&
        (!/^\d+$/.test(length) ||
          !Number.isSafeInteger(Number(length)) ||
          Number(length) > maximum))
    ) {
      await response.body?.cancel();
      return null;
    }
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
      if (bytes > maximum) return null;
      text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();
    const value = parseUniqueRitualJson(text),
      envelope = readCeremonyContextEnvelope(value, request);
    if (
      !envelope ||
      (envelope.kind !== "available" &&
        bytes > CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES)
    )
      return null;
    const reply = await parseCeremonyContextResponse(
      request,
      value,
      binding,
      transport,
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
