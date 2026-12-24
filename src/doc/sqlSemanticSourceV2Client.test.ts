// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import {
  fetchSqlRitualSource,
  fetchSqlSemanticSourceV2,
} from "./sqlEditorClient";
import {
  SQL_SEMANTIC_SOURCE_V2_BYTES,
  SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES,
} from "./sqlSemanticSourceV2Contract";

function response(body: unknown, headers: HeadersInit = {}) {
  const result = new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
      ...headers,
    },
  });
  Object.defineProperty(result, "url", {
    value: location.origin + "/api/rituals/source",
  });
  return result;
}
const signal = () => new AbortController().signal;

describe("separate semantic-source client", () => {
  it("posts only captured protocol2 identity through exact same-origin no-store transport", async () => {
    const f = semanticSourceFixture();
    const fetcher = vi.fn().mockResolvedValue(response(f.delivery));
    expect(
      await fetchSqlSemanticSourceV2(f.request, signal(), fetcher),
    ).toEqual({ permission: f.permission, source: f.source });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/rituals/source",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        body: JSON.stringify(f.request),
      }),
    );
    expect(
      await fetchSqlSemanticSourceV2(
        { ...f.request, version: 1 } as unknown as typeof f.request,
        signal(),
        fetcher,
      ),
    ).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("accepts escape-dense raw source at 4 MiB under its serialized envelope cap", async () => {
    const f = semanticSourceFixture();
    const source = {
      ...f.source,
      source: "\u0001".repeat(SQL_SEMANTIC_SOURCE_V2_BYTES),
      title: "\u0002".repeat(2000),
    };
    const body = { ...f.delivery, source };
    const bytes = new TextEncoder().encode(JSON.stringify(body)).byteLength;
    expect(bytes).toBeGreaterThan(6 * SQL_SEMANTIC_SOURCE_V2_BYTES);
    expect(bytes).toBeLessThan(SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES);
    const parsed = await fetchSqlSemanticSourceV2(
      f.request,
      signal(),
      vi
        .fn()
        .mockResolvedValue(response(body, { "content-length": String(bytes) })),
    );
    expect(parsed?.source?.source).toBe(source.source);
    expect(parsed?.source?.title).toBeNull();
  });

  it("delivers exact source with a required null title for read-only recovery", async () => {
    const f = semanticSourceFixture();
    const source = { ...f.source, title: null };
    expect(
      await fetchSqlSemanticSourceV2(
        f.request,
        signal(),
        vi.fn().mockResolvedValue(response({ ...f.delivery, source })),
      ),
    ).toEqual({ permission: f.permission, source });
  });

  it("does not widen the existing Pug client's source/response limits", async () => {
    const f = semanticSourceFixture();
    const source = " ".repeat(2 * 1024 * 1024) + f.source.source;
    expect(
      (
        await fetchSqlSemanticSourceV2(
          f.request,
          signal(),
          vi
            .fn()
            .mockResolvedValue(
              response({ ...f.delivery, source: { ...f.source, source } }),
            ),
        )
      )?.source?.source,
    ).toBe(source);
    const old = {
      ...f.delivery,
      version: 1,
      source: {
        title: f.source.title,
        revisionId: f.source.revisionId,
        parentVersion: 4,
        source,
      },
    };
    const small = {
      ...old,
      source: { ...old.source, source: "p Synthetic source" },
    };
    expect(
      (
        await fetchSqlRitualSource(
          { ...f.request, version: 1 },
          signal(),
          vi.fn().mockResolvedValue(response(small)),
        )
      )?.source,
    ).toEqual(small.source);
    expect(
      (
        await fetchSqlRitualSource(
          { ...f.request, version: 1 },
          signal(),
          vi.fn().mockResolvedValue(response(old)),
        )
      )?.source,
    ).toBeNull();
  });

  it("cancels over-limit declared and streamed responses without inventing a denial", async () => {
    const f = semanticSourceFixture();
    for (const declared of [true, false]) {
      const cancel = vi.fn();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (!declared)
            controller.enqueue(
              new Uint8Array(SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES + 1),
            );
        },
        cancel,
      });
      const result = new Response(stream, {
        headers: {
          "content-type": "application/json",
          "cache-control": "private, no-store",
          ...(declared
            ? {
                "content-length": String(
                  SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES + 1,
                ),
              }
            : {}),
        },
      });
      Object.defineProperty(result, "url", {
        value: location.origin + "/api/rituals/source",
      });
      const parsed = await fetchSqlSemanticSourceV2(
        f.request,
        signal(),
        vi.fn().mockResolvedValue(result),
      );
      expect(parsed?.source).toBeNull();
      expect(parsed?.permission.kind).toBe("temporarily-unavailable");
      expect(cancel).toHaveBeenCalledTimes(1);
    }
  });

  it("refuses stale transport and respects abort even when a test fetcher ignores its signal", async () => {
    const f = semanticSourceFixture();
    const aborted = new AbortController();
    aborted.abort();
    const never = vi.fn();
    expect(
      await fetchSqlSemanticSourceV2(f.request, aborted.signal, never),
    ).toBeNull();
    expect(never).not.toHaveBeenCalled();
    const late = new AbortController();
    expect(
      await fetchSqlSemanticSourceV2(
        f.request,
        late.signal,
        vi.fn().mockImplementation(async () => {
          late.abort();
          return response(f.delivery);
        }),
      ),
    ).toBeNull();
    const rejectedHeaders: HeadersInit[] = [
      { "cache-control": "private" },
      { "content-type": "text/plain" },
    ];
    for (const headers of rejectedHeaders) {
      const parsed = await fetchSqlSemanticSourceV2(
        f.request,
        signal(),
        vi.fn().mockResolvedValue(response(f.delivery, headers)),
      );
      expect(parsed?.source).toBeNull();
      expect(parsed?.permission.kind).toBe("temporarily-unavailable");
    }
  });
});
