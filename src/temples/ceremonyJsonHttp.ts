import "server-only";
import { isParticipantSettingsId } from "./participantSettings";

/** Shared guards only; each domain supplies its own closed failure/status vocabulary. */
export type CeremonyJsonGuardFailure =
  | "INVALID_REQUEST"
  | "INVALID_ORIGIN"
  | "INVALID_MEDIA_TYPE"
  | "BODY_TOO_LARGE"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "UNAVAILABLE";
export type CeremonyJsonStatusTable = Readonly<
  Record<CeremonyJsonGuardFailure, number> & Record<string, number>
>;

const headers = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
});
async function cancel(request: Request) {
  try {
    await request.body?.cancel();
  } catch {
    /* Already consumed or aborted. */
  }
}
function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return (
    request.headers.get("origin") === new URL(request.url).origin &&
    (site === null || site === "same-origin")
  );
}
function lengthRefusal(
  request: Request,
  maximum: number,
): CeremonyJsonGuardFailure | null {
  const length = request.headers.get("content-length");
  if (length === null) return null;
  if (!/^[0-9]+$/.test(length)) return "INVALID_REQUEST";
  const bytes = Number(length);
  return !Number.isSafeInteger(bytes) || bytes > maximum
    ? "BODY_TOO_LARGE"
    : null;
}
async function boundedJson(
  request: Request,
  maximum: number,
): Promise<
  | { readonly ok: true; readonly input: unknown }
  | { readonly ok: false; readonly code: "INVALID_REQUEST" | "BODY_TOO_LARGE" }
> {
  if (!request.body || request.signal.aborted) {
    await cancel(request);
    return { ok: false, code: "INVALID_REQUEST" };
  }
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  request.signal.addEventListener("abort", onAbort, { once: true });
  let length = 0;
  try {
    if (request.signal.aborted) {
      onAbort();
      return { ok: false, code: "INVALID_REQUEST" };
    }
    for (;;) {
      const next = await reader.read();
      if (request.signal.aborted) return { ok: false, code: "INVALID_REQUEST" };
      if (next.done) break;
      if (!(next.value instanceof Uint8Array)) {
        await reader.cancel().catch(() => {});
        return { ok: false, code: "INVALID_REQUEST" };
      }
      length += next.value.byteLength;
      if (length > maximum) {
        await reader.cancel().catch(() => {});
        return { ok: false, code: "BODY_TOO_LARGE" };
      }
      chunks.push(next.value.slice());
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    // The closed command parser is the sole semantic consumer. Receipts use
    // owned command fields, never raw JSON spellings or duplicate-key aliases.
    return {
      ok: true,
      input: JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      ) as unknown,
    };
  } catch {
    await reader.cancel().catch(() => {});
    return { ok: false, code: "INVALID_REQUEST" };
  } finally {
    request.signal.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
function serialized(value: unknown, maximum: number) {
  const text = JSON.stringify(value);
  if (typeof text !== "string")
    throw new TypeError("Invalid ceremony delivery");
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength > maximum)
    throw new RangeError("Ceremony delivery exceeds its bound");
  return bytes;
}
/** Bound before headers; cancellation releases the complete buffer and abort listener. */
function streamed(bytes: Uint8Array, signal: AbortSignal) {
  let pending: Uint8Array | null = bytes,
    offset = 0,
    onAbort: (() => void) | null = null;
  const release = () => {
    pending = null;
    if (onAbort) signal.removeEventListener("abort", onAbort);
    onAbort = null;
  };
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        onAbort = () => {
          if (!pending) return;
          release();
          controller.error(new DOMException("Request aborted", "AbortError"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
        if (signal.aborted) onAbort();
      },
      pull(controller) {
        if (!pending) return;
        try {
          // Copy each chunk; a downstream reader may mutate or transfer it.
          const next = pending.slice(
            offset,
            Math.min(offset + 64 * 1024, pending.byteLength),
          );
          offset += next.byteLength;
          controller.enqueue(next);
          if (offset === pending.byteLength) {
            release();
            controller.close();
          }
        } catch (error) {
          release();
          throw error;
        }
      },
      cancel: release,
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { headers });
}

/** Internal protected POST primitives; domain work still owns its fresh SQL authority and output projection. */
export function createPrivateCeremonyHttp(
  getVerifiedActorId: () => Promise<string | null>,
  statuses: CeremonyJsonStatusTable,
) {
  function refusal(code: unknown) {
    const safe =
      typeof code === "string" && Object.hasOwn(statuses, code)
        ? code
        : "UNAVAILABLE";
    return Response.json(
      { ok: false, code: safe },
      { status: statuses[safe], headers },
    );
  }
  async function reject(request: Request, code: CeremonyJsonGuardFailure) {
    await cancel(request);
    return refusal(code);
  }
  async function run<T extends { readonly expectedActorId: string }>(
    request: Request,
    maximum: number,
    parse: (value: unknown) => T | null,
    work: (value: T) => Promise<Response>,
  ): Promise<Response> {
    try {
      if (request.method !== "POST") return reject(request, "INVALID_REQUEST");
      if (!sameOrigin(request)) return reject(request, "INVALID_ORIGIN");
      const mediaType = request.headers
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase();
      if (mediaType !== "application/json")
        return reject(request, "INVALID_MEDIA_TYPE");
      const invalidLength = lengthRefusal(request, maximum);
      if (invalidLength) return reject(request, invalidLength);
      // Refuse guests before buffering; the kernel still obtains its own fresh
      // actor and verifies the expectedActorId after strict command parsing.
      const actor = await getVerifiedActorId();
      if (!isParticipantSettingsId(actor))
        return reject(request, "NOT_AUTHENTICATED");
      const body = await boundedJson(request, maximum);
      if (!body.ok) return refusal(body.code);
      const command = parse(body.input);
      if (!command) return refusal("INVALID_REQUEST");
      if (command.expectedActorId !== actor) return refusal("ACCOUNT_CHANGED");
      return await work(command);
    } catch {
      await cancel(request);
      return refusal("UNAVAILABLE");
    }
  }

  return {
    run,
    refusal,
    reply(value: unknown, maximum: number, signal?: AbortSignal) {
      const bytes = serialized(value, maximum);
      return signal
        ? streamed(bytes, signal)
        : new Response(bytes, { headers });
    },
  };
}
