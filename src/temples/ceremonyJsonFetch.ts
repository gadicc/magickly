import { CEREMONY_EDITOR_ACK_MAX_BYTES } from "./ceremonyEditorContract";
/** Fixed app-owned endpoints only; request parsers return canonical owned commands. */
export interface CeremonyJsonFetchDescriptor {
  readonly path: "draft" | "save" | "publish" | "office-defaults";
  readonly parse: (input: unknown) => object | null;
  readonly requestMax: number;
  readonly okReplyMax: number;
}
/** In-memory same-origin transport options; no content is persisted. */
export interface PrivateCeremonyJsonFetchOptions {
  readonly origin: string;
  readonly fetcher?: typeof fetch;
  readonly signal?: AbortSignal;
}
function tokens(value: string | null) {
  return (value ?? "")
    .toLowerCase()
    .split(",")
    .map((t) => t.trim());
}
/** Null means protocol/network uncertainty. A parsed body still needs its operation-specific closed reply validator. */
export async function fetchPrivateCeremonyJsonReply(
  descriptor: CeremonyJsonFetchDescriptor,
  input: unknown,
  options: PrivateCeremonyJsonFetchOptions,
): Promise<{ readonly status: number; readonly value: unknown } | null> {
  let removeAbort: (() => void) | undefined;
  let response: Response | undefined,
    reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const base = new URL(options.origin);
    if (
      base.origin !== options.origin ||
      !["https:", "http:"].includes(base.protocol)
    )
      return null;
    if (
      !["draft", "save", "publish", "office-defaults"].includes(descriptor.path)
    )
      return null;
    const command = descriptor.parse(input);
    if (!command) return null;
    const body = JSON.stringify(command),
      maximumRequest = descriptor.requestMax;
    if (new TextEncoder().encode(body).byteLength > maximumRequest) return null;
    const endpoint = `${options.origin}/api/temples/ceremonies/${descriptor.path}`;
    response = await (options.fetcher ?? fetch)(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: options.signal,
    });
    if (
      response.url !== endpoint ||
      response.redirected ||
      !/^application\/json(?:\s*;|$)/i.test(
        response.headers.get("content-type") ?? "",
      ) ||
      !tokens(response.headers.get("cache-control")).includes("no-store") ||
      !tokens(response.headers.get("cache-control")).includes("private") ||
      !tokens(response.headers.get("vary")).includes("cookie") ||
      response.headers.get("x-content-type-options")?.toLowerCase() !==
        "nosniff"
    ) {
      await response.body?.cancel();
      return null;
    }
    const maximum =
      response.status === 200
        ? descriptor.okReplyMax
        : CEREMONY_EDITOR_ACK_MAX_BYTES;
    const length = response.headers.get("content-length");
    if (
      length !== null &&
      (!/^[0-9]+$/.test(length) ||
        !Number.isSafeInteger(Number(length)) ||
        Number(length) > maximum)
    ) {
      await response.body?.cancel();
      return null;
    }
    if (!response.body) return null;
    reader = response.body.getReader();
    const onAbort = () => {
      void reader?.cancel().catch(() => {});
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    removeAbort = () => options.signal?.removeEventListener("abort", onAbort);
    if (options.signal?.aborted) {
      await reader.cancel();
      return null;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (options.signal?.aborted) {
        await reader.cancel();
        return null;
      }
      if (chunk.done) break;
      if (
        !(chunk.value instanceof Uint8Array) ||
        (size += chunk.value.byteLength) > maximum
      ) {
        await reader.cancel();
        return null;
      }
      chunks.push(chunk.value.slice());
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return Object.freeze({
      status: response.status,
      value: JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      ) as unknown,
    });
  } catch {
    try {
      if (reader) await reader.cancel();
      else await response?.body?.cancel();
    } catch {}
    return null;
  } finally {
    removeAbort?.();
    reader?.releaseLock();
  }
}
