import "server-only";

/** One bounded private-JSON body policy; callers separately authenticate and validate their exact DTO. */
export const PRIVATE_RITUAL_REQUEST_MAX_BYTES = 4096;
export const PRIVATE_RITUAL_RESPONSE_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
});

/** Count actual UTF8 stream bytes, decode fatally and always release the reader lock. */
export async function readPrivateRitualJson(
  request: Request,
  parse: (source: string) => unknown = JSON.parse,
): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (
    length !== null &&
    (!/^\d+$/.test(length) || Number(length) > PRIVATE_RITUAL_REQUEST_MAX_BYTES)
  )
    throw new Error("invalid");
  if (!request.body) throw new Error("invalid");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > PRIVATE_RITUAL_REQUEST_MAX_BYTES) throw new Error("invalid");
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
}

/** Exact existing no-store headers for every private success or error response; this confers no authority. */
export function privateRitualJson(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: PRIVATE_RITUAL_RESPONSE_HEADERS,
  });
}

/** Already serialized JSON; caller measures its actual UTF8 size before selecting these headers. */
export function privateRitualJsonText(text: string, status = 200): Response {
  return new Response(text, {
    status,
    headers: {
      ...PRIVATE_RITUAL_RESPONSE_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
