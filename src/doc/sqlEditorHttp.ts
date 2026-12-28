import "server-only";

import type {
  SqlRitualCreationOptionsV1,
  SqlRitualSourceDeliveryV1,
} from "./sqlEditorContract";
import {
  parseSqlSemanticSourceRequestV2,
  SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES,
  type SqlSemanticSourceDeliveryV2,
  type SqlSemanticSourceRequestV2,
} from "./sqlSemanticSourceV2Contract";
import {
  SQL_RITUAL_WRITE_MESSAGES,
  type SqlRitualWriteResult,
} from "./sqlWriteContract";

import {
  SQL_V4_WRITE_HEADER,
  SQL_V4_WRITE_REQUEST_BYTES,
} from "./sqlWriteTransportV4";

const SOURCE_REQUEST_BYTES = 4096;
const WRITE_REQUEST_BYTES = 1024 * 1024 + 16 * 1024;
const privateHeaders = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
});

interface SqlRitualEditorHttpServices {
  source(input: unknown): Promise<SqlRitualSourceDeliveryV1 | null>;
  write(input: unknown): Promise<SqlRitualWriteResult>;
  creationOptions(): Promise<SqlRitualCreationOptionsV1 | null>;
}

async function cancelBody(request: Request) {
  try {
    await request.body?.cancel();
  } catch {
    /* Already consumed or unavailable. */
  }
}

async function boundedJson(request: Request, maxBytes: number) {
  const mediaType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (mediaType !== "application/json" || !request.body) return null;
  const length = request.headers.get("content-length");
  if (
    length !== null &&
    (!/^\d+$/.test(length) || Number(length) < 1 || Number(length) > maxBytes)
  ) {
    await cancelBody(request);
    return null;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(next.value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
  if (size === 0) return null;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: privateHeaders });

/** Explicit Source2 response stream; complete serialization still precedes headers.
 * This only bounds our producer queue, not buffering by Next, Node or a provider. */
function streamSourceV2Json(
  value: SqlSemanticSourceDeliveryV2,
  signal: AbortSignal,
) {
  const serialized = JSON.stringify(value);
  if (typeof serialized !== "string")
    throw new TypeError("Invalid source serialization");
  let bytes: Uint8Array | null = new TextEncoder().encode(serialized);
  if (bytes.byteLength > SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES)
    throw new RangeError("Source response exceeds its contract");
  let offset = 0;
  let abort: (() => void) | null = null;
  const release = () => {
    bytes = null;
    if (abort) signal.removeEventListener("abort", abort);
    abort = null;
  };
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        abort = () => {
          if (!bytes) return;
          release();
          controller.error(new DOMException("Request aborted", "AbortError"));
        };
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      },
      pull(controller) {
        if (!bytes) return;
        if (signal.aborted) {
          abort?.();
          return;
        }
        try {
          // Copy: a downstream consumer may mutate/transfer the chunk's buffer.
          // A view would retain the whole response and could damage future bytes.
          const chunk = bytes.slice(
            offset,
            Math.min(offset + 64 * 1024, bytes.byteLength),
          );
          offset += chunk.byteLength;
          controller.enqueue(chunk);
          if (offset === bytes.byteLength) {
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
  return new Response(body, {
    headers: { ...privateHeaders, "Content-Type": "application/json" },
  });
}

export function createSqlRitualEditorHttpHandlers(
  services: SqlRitualEditorHttpServices,
  options: {
    /** Supply only with the same captured SQL4 activation config as the writer.
     * Invoked once per header4 request, with no body argument. Check verified
     * session presence without consuming the stream before its larger budget.
     * The write service independently supplies full authorization and CAS. */
    allowSemanticV2Write?: () => Promise<boolean>;
    /** Explicit captured source capability. Session/actor verification remains in
     * the same service closure used by the existing source boundary. A null result
     * is never converted into an authoritative permission denial. */
    semanticSourceV2?: (
      request: Readonly<SqlSemanticSourceRequestV2>,
    ) => Promise<SqlSemanticSourceDeliveryV2 | null>;
  } = {},
) {
  const allowSemanticV2Write = options.allowSemanticV2Write;
  const semanticSourceV2 = options.semanticSourceV2;
  if (semanticSourceV2 !== undefined && typeof semanticSourceV2 !== "function")
    throw new TypeError("Invalid semantic source capability");
  return {
    async source(request: Request) {
      if (request.method !== "POST")
        return json({ error: "invalid-request" }, 400);
      const input = await boundedJson(request, SOURCE_REQUEST_BYTES);
      if (input === null) return json({ error: "invalid-request" }, 400);
      try {
        if (
          typeof input === "object" &&
          !Array.isArray(input) &&
          Object.getPrototypeOf(input) === Object.prototype &&
          Object.hasOwn(input, "version") &&
          (input as { version: unknown }).version === 2
        ) {
          const captured = parseSqlSemanticSourceRequestV2(input);
          if (!captured || !semanticSourceV2)
            return json({ error: "invalid-request" }, 400);
          const result = await semanticSourceV2(captured);
          return result
            ? streamSourceV2Json(result, request.signal)
            : json({ error: "invalid-request" }, 400);
        }
        const result = await services.source(input);
        return result ? json(result) : json({ error: "invalid-request" }, 400);
      } catch {
        return json({ error: "temporarily-unavailable" }, 503);
      }
    },
    async write(request: Request) {
      if (request.method !== "POST")
        return json({ error: "invalid-request" }, 400);
      const transport = request.headers.get(SQL_V4_WRITE_HEADER);
      if (transport !== null && transport !== "4") {
        await cancelBody(request);
        return json({ error: "invalid-request" }, 400);
      }
      if (transport === "4") {
        try {
          if (!allowSemanticV2Write || !(await allowSemanticV2Write())) {
            await cancelBody(request);
            return json({ error: "invalid-request" }, 400);
          }
        } catch {
          await cancelBody(request);
          return json({ error: "temporarily-unavailable" }, 503);
        }
      }
      const input = await boundedJson(
        request,
        transport === "4" ? SQL_V4_WRITE_REQUEST_BYTES : WRITE_REQUEST_BYTES,
      );
      if (
        input === null ||
        (transport === "4") !==
          (typeof input === "object" &&
            !Array.isArray(input) &&
            input.version === 4)
      )
        return json({ error: "invalid-request" }, 400);
      try {
        return json(await services.write(input));
      } catch {
        return json({
          ok: false,
          code: "UNAVAILABLE",
          message: SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
          retryable: true,
        } satisfies SqlRitualWriteResult);
      }
    },
    async creationOptions(request: Request) {
      if (request.method !== "GET" || new URL(request.url).search !== "")
        return json({ error: "invalid-request" }, 400);
      try {
        return json(await services.creationOptions());
      } catch {
        return json({ error: "temporarily-unavailable" }, 503);
      }
    },
  };
}
