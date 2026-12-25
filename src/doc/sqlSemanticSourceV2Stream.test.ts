// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import baseline from "../../tests/fixtures/sqlSourceStreamingBaseline.json";
import { usableRitualTitleV2 } from "./ritualTitleV2";
import { fetchSqlSemanticSourceV2 } from "./sqlEditorClient";
import type { SqlRitualSourceDeliveryV1 } from "./sqlEditorContract";
import { createSqlRitualEditorHttpHandlers } from "./sqlEditorHttp";
import {
  SQL_SEMANTIC_SOURCE_V2_BYTES,
  SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES,
  type SqlSemanticSourceDeliveryV2,
} from "./sqlSemanticSourceV2Contract";
import { createSqlSemanticSourceV2DeliveryFromServices } from "./sqlSemanticSourceV2Services";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const endpoint = "https://synthetic.test/api/rituals/source";
const encoder = new TextEncoder();
const services = () => ({
  source: vi.fn(async () => baseline.deliveryV1 as SqlRitualSourceDeliveryV1),
  write: vi.fn(),
  creationOptions: vi.fn(async () => null),
});
const request = (value: unknown, signal?: AbortSignal) =>
  new Request(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
    signal,
  });
const httpFor = (value: SqlSemanticSourceDeliveryV2) =>
  createSqlRitualEditorHttpHandlers(services(), {
    semanticSourceV2: async () => value,
  });
function withSource(value: SqlSemanticSourceDeliveryV2, source: string) {
  if (!value.source) throw Error("Expected synthetic source");
  return { ...value, source: { ...value.source, source } };
}
async function recorded(response: Response) {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
}
function boundUrl(response: Response) {
  Object.defineProperty(response, "url", { value: endpoint });
  return response;
}

it("preserves the captured pre-change V1 success and V2 success/error bytes and headers", async () => {
  const s = services();
  const disabled = createSqlRitualEditorHttpHandlers(s);
  const enabled = httpFor(baseline.deliveryV2 as SqlSemanticSourceDeliveryV2);
  const missing = createSqlRitualEditorHttpHandlers(s, {
    semanticSourceV2: async () => null,
  });
  const broken = createSqlRitualEditorHttpHandlers(s, {
    semanticSourceV2: async () => {
      throw Error("Synthetic private failure");
    },
  });
  const undefinedJson = createSqlRitualEditorHttpHandlers(s, {
    semanticSourceV2: async () => ({ toJSON: () => undefined }) as never,
  });
  expect(
    await recorded(await disabled.source(request(baseline.requestV1))),
  ).toEqual(baseline.response.v1);
  expect(
    await recorded(await enabled.source(request(baseline.requestV2))),
  ).toEqual(baseline.response.v2);
  expect(
    await recorded(await disabled.source(request(baseline.requestV2))),
  ).toEqual(baseline.response.disabled);
  expect(
    await recorded(await missing.source(request(baseline.requestV2))),
  ).toEqual(baseline.response.missing);
  expect(
    await recorded(await broken.source(request(baseline.requestV2))),
  ).toEqual(baseline.response.broken);
  expect(
    await recorded(await undefinedJson.source(request(baseline.requestV2))),
  ).toEqual(baseline.response.undefinedJson);
});

it("uses Response.json for V1/errors but the explicit stream for all V2 success DTOs", async () => {
  const json = vi.spyOn(Response, "json");
  const s = services();
  const disabled = createSqlRitualEditorHttpHandlers(s);
  await (await disabled.source(request(baseline.requestV1))).text();
  expect(json).toHaveBeenCalledOnce();
  json.mockClear();
  for (const permission of [
    baseline.deliveryV2.permission,
    {
      version: 1,
      requestId: baseline.requestV2.requestId,
      ownerId: baseline.requestV2.expectedActorId,
      ritualId: baseline.requestV2.ritualId,
      kind: "denied",
    },
  ]) {
    const dto = {
      ...baseline.deliveryV2,
      permission,
      source: permission.kind === "denied" ? null : baseline.deliveryV2.source,
    } as SqlSemanticSourceDeliveryV2;
    const response = await httpFor(dto).source(request(baseline.requestV2));
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.has("content-length")).toBe(false);
    expect(await response.json()).toEqual(dto);
  }
  expect(json).not.toHaveBeenCalled();
  await disabled.source(request(baseline.requestV2));
  expect(json).toHaveBeenCalledOnce();
  json.mockClear();
  const broken = createSqlRitualEditorHttpHandlers(s, {
    semanticSourceV2: async () => {
      throw Error("Synthetic");
    },
  });
  await broken.source(request(baseline.requestV2));
  expect(json).toHaveBeenCalledOnce();
});

it("does not pull before reading, emits bounded independent chunks, and cannot corrupt later bytes by transferring one chunk", async () => {
  const dto = withSource(
    baseline.deliveryV2 as SqlSemanticSourceDeliveryV2,
    "x".repeat(200_000),
  );
  const expected = new Uint8Array(await Response.json(dto).arrayBuffer());
  // Node 24.24 also pulls the request body. Count only response pulls.
  const incoming = request(baseline.requestV2);
  let pulls = 0;
  const Native = ReadableStream;
  vi.stubGlobal(
    "ReadableStream",
    class extends Native<Uint8Array> {
      constructor(
        source: UnderlyingDefaultSource<Uint8Array>,
        strategy?: QueuingStrategy<Uint8Array>,
      ) {
        super(
          {
            ...source,
            pull(controller) {
              pulls++;
              return source.pull?.call(source, controller);
            },
          },
          strategy,
        );
      }
    },
  );
  const response = await httpFor(dto).source(incoming);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(pulls).toBe(0);
  const reader = response.body!.getReader();
  const chunks: Uint8Array[] = [];
  const buffers = new Set<ArrayBufferLike>();
  let length = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    expect(next.value.byteLength).toBeGreaterThan(0);
    expect(next.value.byteLength).toBeLessThanOrEqual(64 * 1024);
    expect(buffers.has(next.value.buffer)).toBe(false);
    buffers.add(next.value.buffer);
    chunks.push(next.value.slice());
    length += next.value.byteLength;
    // Deliberately detach the delivered chunk, never the private remainder.
    structuredClone(next.value, {
      transfer: [next.value.buffer as ArrayBuffer],
    });
  }
  expect(pulls).toBe(chunks.length);
  const actual = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    actual.set(chunk, offset);
    offset += chunk.byteLength;
  }
  expect(actual).toEqual(expected);
});

it.each(["complete", "cancel", "abort"] as const)(
  "removes its abort listener and stops delivery after %s",
  async (mode) => {
    const owner = new AbortController();
    const incoming = request(baseline.requestV2, owner.signal);
    const add = vi.spyOn(incoming.signal, "addEventListener");
    const remove = vi.spyOn(incoming.signal, "removeEventListener");
    const dto = withSource(
      baseline.deliveryV2 as SqlSemanticSourceDeliveryV2,
      "x".repeat(200_000),
    );
    const response = await httpFor(dto).source(incoming);
    const handler = add.mock.calls.find(([type]) => type === "abort")![1];
    const reader = response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    if (mode === "complete")
      while (!(await reader.read()).done) {
        /* drain */
      }
    else if (mode === "cancel") await reader.cancel();
    else owner.abort();
    expect(remove).toHaveBeenCalledWith("abort", handler);
    if (mode === "abort")
      await expect(reader.read()).rejects.toMatchObject({ name: "AbortError" });
    else expect((await reader.read()).done).toBe(true);
    owner.abort(); // Finished streams tolerate a later response/socket abort.
  },
);

it.each([0, 1])(
  "enforces the exact encoded envelope cap (overflow=%s)",
  async (overflow) => {
    const initial = withSource(
      baseline.deliveryV2 as SqlSemanticSourceDeliveryV2,
      "",
    );
    const framingBytes = (await Response.json(initial).arrayBuffer())
      .byteLength;
    const dto = withSource(
      initial,
      "x".repeat(
        SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES - framingBytes + overflow,
      ),
    );
    const response = await httpFor(dto).source(request(baseline.requestV2));
    if (overflow)
      expect(await recorded(response)).toEqual(baseline.response.broken);
    else {
      expect(response.status).toBe(200);
      expect((await response.arrayBuffer()).byteLength).toBe(
        SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES,
      );
    }
  },
);

it("starts an already-aborted Source2 stream in an errored state and removes its listener", async () => {
  const owner = new AbortController();
  const incoming = request(baseline.requestV2, owner.signal);
  const add = vi.spyOn(incoming.signal, "addEventListener");
  const remove = vi.spyOn(incoming.signal, "removeEventListener");
  const http = createSqlRitualEditorHttpHandlers(services(), {
    semanticSourceV2: async () => {
      owner.abort();
      return baseline.deliveryV2 as SqlSemanticSourceDeliveryV2;
    },
  });
  const response = await http.source(incoming);
  const handler = add.mock.calls.find(([type]) => type === "abort")![1];
  await expect(response.body!.getReader().read()).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(remove).toHaveBeenCalledWith("abort", handler);
});

it("fits maximal escaped source/title and bounded permission metadata through the actual Source2 service without extra grant polling", async () => {
  const f = semanticSourceFixture();
  if (f.permission.kind !== "granted") throw Error("Expected synthetic grant");
  const max = Number.MAX_SAFE_INTEGER;
  f.permission.grant.checkedAtMs = max - 3;
  f.permission.grant.respondedAtMs = max - 2;
  f.permission.grant.expiresAtMs = max - 1;
  f.permission.editor!.parentVersion = max;
  f.permission.rendered = {
    kind: "available",
    descriptor: {
      descriptorSha256: "f".repeat(64),
      contentSha256: "e".repeat(64),
      outputFormat: "json-rich-text",
      outputFormatVersion: "1",
    },
  };
  f.selected.version = max;
  f.selected.ritual.title = "\u0001".repeat(500);
  expect(usableRitualTitleV2(f.selected.ritual.title)).toBe(true);
  expect(usableRitualTitleV2(f.selected.ritual.title + "\u0001")).toBe(false);
  f.selected.revision.source = "\u0001".repeat(SQL_SEMANTIC_SOURCE_V2_BYTES);
  const permission = vi.fn(async () => f.permission);
  const semantic = createSqlSemanticSourceV2DeliveryFromServices(
    permission,
    async () => f.selected,
    { enabled: true },
  );
  const referenceDto = await semantic(f.request);
  expect(permission).toHaveBeenCalledTimes(2);
  permission.mockClear();
  const reference = new Uint8Array(
    await Response.json(referenceDto).arrayBuffer(),
  );
  const http = createSqlRitualEditorHttpHandlers(services(), {
    semanticSourceV2: semantic,
  });
  const response = await http.source(request(f.request));
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(Buffer.compare(bytes, reference)).toBe(0);
  expect(bytes.byteLength).toBeGreaterThan(6 * SQL_SEMANTIC_SOURCE_V2_BYTES);
  expect(bytes.byteLength).toBeLessThanOrEqual(
    SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES,
  );
  const parsed = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  expect(parsed.source.title).toBe(f.selected.ritual.title);
  expect(parsed.source.source).toBe(f.selected.revision.source);
  expect(parsed.permission).toEqual(f.permission);
  expect(permission).toHaveBeenCalledTimes(2);
});

it("preserves Unicode split across a chunk boundary through the actual composed client", async () => {
  vi.stubGlobal("location", new URL(endpoint));
  const f = semanticSourceFixture();
  const initial = withSource(f.delivery, "🌍");
  const serialized = JSON.stringify(initial);
  const prefixBytes = encoder.encode(
    serialized.slice(0, serialized.lastIndexOf("🌍")),
  ).byteLength;
  const dto = withSource(
    initial,
    "x".repeat(64 * 1024 - 1 - prefixBytes) + "🌍 שלום",
  );
  const http = httpFor(dto);
  let observedWire: Promise<ArrayBuffer> | undefined;
  const fetcher = vi.fn(async (_path, init) => {
    const response = await http.source(new Request(endpoint, init));
    observedWire = response.clone().arrayBuffer();
    return boundUrl(response);
  });
  const delivery = await fetchSqlSemanticSourceV2(
    f.request,
    new AbortController().signal,
    fetcher,
  );
  expect(delivery?.source?.source).toBe(dto.source!.source);
  expect(delivery?.permission.kind).toBe("granted");
  expect(observedWire).toBeDefined();
  expect(
    Buffer.compare(
      new Uint8Array(await observedWire!),
      new Uint8Array(await Response.json(dto).arrayBuffer()),
    ),
  ).toBe(0);
});

it.each([true, false])(
  "accepts a valid denial prefix only with clean stream completion (clean=%s)",
  async (clean) => {
    vi.stubGlobal("location", new URL(endpoint));
    const f = semanticSourceFixture();
    const dto: SqlSemanticSourceDeliveryV2 = {
      ...f.delivery,
      source: null,
      permission: {
        version: 1,
        requestId: f.request.requestId,
        ownerId: f.request.expectedActorId,
        ritualId: f.request.ritualId,
        kind: "denied",
      },
    };
    const http = httpFor(dto);
    let prefix: Uint8Array | undefined;
    let cleanEndObserved = false;
    const fetcher = vi.fn(async (_path, init) => {
      const response = await http.source(new Request(endpoint, init));
      const reader = response.body!.getReader();
      let delivered = false;
      return boundUrl(
        new Response(
          new ReadableStream<Uint8Array>(
            {
              async pull(controller) {
                if (delivered && !clean) {
                  controller.error(Error("Synthetic interrupted wire"));
                  await reader.cancel();
                  reader.releaseLock();
                  return;
                }
                const next = await reader.read();
                if (next.done) {
                  cleanEndObserved = true;
                  reader.releaseLock();
                  controller.close();
                  return;
                }
                prefix = next.value.slice();
                delivered = true;
                controller.enqueue(next.value);
              },
            },
            { highWaterMark: 0 },
          ),
          { headers: response.headers },
        ),
      );
    });
    const delivery = await fetchSqlSemanticSourceV2(
      f.request,
      new AbortController().signal,
      fetcher,
    );
    // Assertions stay outside the fetcher: post() intentionally catches transport errors.
    expect(prefix).toBeDefined();
    expect(prefix).toEqual(
      new Uint8Array(await Response.json(dto).arrayBuffer()),
    );
    expect(JSON.parse(new TextDecoder().decode(prefix))).toEqual(dto);
    expect(cleanEndObserved).toBe(clean);
    expect(delivery).toMatchObject({
      source: null,
      permission: { kind: clean ? "denied" : "temporarily-unavailable" },
    });
  },
);

it("returns no authority after caller abort through the composed request signal", async () => {
  vi.stubGlobal("location", new URL(endpoint));
  const f = semanticSourceFixture();
  const http = httpFor(withSource(f.delivery, "x".repeat(200_000)));
  const owner = new AbortController();
  let firstChunkBytes = 0;
  let readAfterAbort: ReadableStreamReadResult<Uint8Array> | undefined;
  let abortError: unknown;
  const fetcher = vi.fn(async (_path, init) => {
    const response = await http.source(new Request(endpoint, init));
    const reader = response.body!.getReader();
    firstChunkBytes = (await reader.read()).value?.byteLength ?? 0;
    owner.abort();
    try {
      readAfterAbort = await reader.read();
    } catch (error) {
      abortError = error;
    } finally {
      reader.releaseLock();
    }
    return boundUrl(response);
  });
  expect(
    await fetchSqlSemanticSourceV2(f.request, owner.signal, fetcher),
  ).toBeNull();
  expect(firstChunkBytes).toBeGreaterThan(0);
  expect(readAfterAbort).toBeUndefined();
  expect(abortError).toMatchObject({ name: "AbortError" });
});
