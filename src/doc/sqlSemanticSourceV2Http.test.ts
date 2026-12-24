// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import baseline from "../../tests/fixtures/sqlSemanticSourceV1Refusal.json";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import {
  fetchSqlRitualSource,
  fetchSqlSemanticSourceV2,
} from "./sqlEditorClient";
import { createSqlRitualEditorHttpHandlers } from "./sqlEditorHttp";
import { createSqlRitualSourceDeliveryFromServices } from "./sqlEditorServices";
import { SQL_SEMANTIC_SOURCE_V2_BYTES } from "./sqlSemanticSourceV2Contract";
import { createSqlSemanticSourceV2DeliveryFromServices } from "./sqlSemanticSourceV2Services";

vi.mock("server-only", () => ({}));
function fixture(version: "1" | "2" = "1") {
  const f = semanticSourceFixture(version);
  const permission = vi.fn().mockResolvedValue(f.permission),
    read = vi.fn().mockResolvedValue(f.selected);
  const services = {
    source: vi.fn(createSqlRitualSourceDeliveryFromServices(permission, read)),
    write: vi.fn(),
    creationOptions: vi.fn(async () => null),
  };
  const semantic = vi.fn(
    createSqlSemanticSourceV2DeliveryFromServices(permission, read, {
      enabled: true,
    }),
  );
  return { ...f, permission, read, services, semantic };
}
const url = () => location.origin + "/api/rituals/source";
function request(body: unknown, headers: HeadersInit = {}) {
  return new Request(url(), {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });
}
async function recorded(response: Response) {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
}
function privacy(response: Response) {
  expect(response.headers.get("cache-control")).toBe(
    "private, no-store, max-age=0",
  );
  expect(response.headers.get("vary")).toBe("Cookie");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("pragma")).toBe("no-cache");
  expect(response.headers.get("expires")).toBe("0");
}
it("keeps the captured pre-change protocol2 refusal byte-for-byte without invoking either source service", async () => {
  const f = fixture(),
    http = createSqlRitualEditorHttpHandlers(f.services);
  expect(await recorded(await http.source(request(f.request)))).toEqual(
    baseline.response,
  );
  expect(f.services.source).not.toHaveBeenCalled();
  expect(f.semantic).not.toHaveBeenCalled();
  expect(f.permission).not.toHaveBeenCalled();
  expect(f.read).not.toHaveBeenCalled();
});
it.each([3, "2", null, 0, false])(
  "preserves strict V1 refusal of unsupported versions %j without auth or source IO",
  async (version) => {
    const f = fixture(),
      http = createSqlRitualEditorHttpHandlers(f.services, {
        semanticSourceV2: f.semantic,
      });
    expect((await http.source(request({ ...f.request, version }))).status).toBe(
      400,
    );
    expect(f.semantic).not.toHaveBeenCalled();
    expect(f.permission).not.toHaveBeenCalled();
    expect(f.read).not.toHaveBeenCalled();
  },
);
it.each(["extra", "prototype", "uppercase", "nonce", "array"] as const)(
  "refuses malformed protocol2 %s before capability invocation",
  async (kind) => {
    const f = fixture();
    let body: unknown = f.request;
    if (kind === "extra") body = { ...f.request, source: "not accepted" };
    if (kind === "prototype")
      body = JSON.parse(
        JSON.stringify(f.request).slice(0, -1) + ',"__proto__":{}}',
      );
    if (kind === "uppercase")
      body = {
        ...f.request,
        expectedActorId: "019A0000-0000-7000-8000-000000000001",
      };
    if (kind === "nonce") body = { ...f.request, requestId: "not-a-nonce" };
    if (kind === "array") body = [f.request];
    const http = createSqlRitualEditorHttpHandlers(f.services, {
      semanticSourceV2: f.semantic,
    });
    expect((await http.source(request(body))).status).toBe(400);
    expect(f.semantic).not.toHaveBeenCalled();
    expect(f.permission).not.toHaveBeenCalled();
    expect(f.read).not.toHaveBeenCalled();
  },
);
it("uses the shared method/media/stream bounds before protocol dispatch", async () => {
  const f = fixture(),
    http = createSqlRitualEditorHttpHandlers(f.services, {
      semanticSourceV2: f.semantic,
    });
  expect((await http.source(new Request(url()))).status).toBe(400);
  expect(
    (await http.source(request(f.request, { "content-type": "text/plain" })))
      .status,
  ).toBe(400);
  expect(
    (await http.source(request(f.request, { "content-length": "4097" })))
      .status,
  ).toBe(400);
  expect(
    (
      await http.source(
        new Request(url(), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(f.request) + " ".repeat(4096),
        }),
      )
    ).status,
  ).toBe(400);
  expect(f.semantic).not.toHaveBeenCalled();
  expect(f.services.source).not.toHaveBeenCalled();
});
it("captures a valid request once, preserving exact source and private response headers", async () => {
  const f = fixture(),
    http = createSqlRitualEditorHttpHandlers(f.services, {
      semanticSourceV2: f.semantic,
    });
  const incoming = request(f.request),
    readBody = vi.spyOn(incoming.body!, "getReader");
  const response = await http.source(incoming);
  expect(readBody).toHaveBeenCalledOnce();
  expect(response.status).toBe(200);
  privacy(response);
  expect(await response.json()).toEqual(f.delivery);
  expect(f.semantic).toHaveBeenCalledExactlyOnceWith(f.request);
  expect(Object.isFrozen(f.semantic.mock.calls[0][0])).toBe(true);
  expect(f.services.source).not.toHaveBeenCalled();
  expect(f.permission).toHaveBeenCalledTimes(2);
});
it.each(["null", "throw", "serialization"] as const)(
  "maps %s to an opaque non-denial with private headers",
  async (failure) => {
    const f = fixture();
    if (failure === "null") f.semantic.mockResolvedValueOnce(null);
    if (failure === "throw")
      f.semantic.mockRejectedValueOnce(Error("Private source must not escape"));
    if (failure === "serialization")
      f.semantic.mockResolvedValueOnce({
        ...f.delivery,
        secret: BigInt(1),
      } as never);
    const http = createSqlRitualEditorHttpHandlers(f.services, {
      semanticSourceV2: f.semantic,
    });
    const response = await http.source(request(f.request));
    privacy(response);
    expect(response.status).toBe(failure === "null" ? 400 : 503);
    expect(await response.json()).toEqual({
      error: failure === "null" ? "invalid-request" : "temporarily-unavailable",
    });
    expect(f.services.source).not.toHaveBeenCalled();
  },
);
it.each([null, {}, 2])(
  "refuses malformed capability wiring %j at construction",
  (capability) => {
    const f = fixture();
    expect(() =>
      createSqlRitualEditorHttpHandlers(f.services, {
        semanticSourceV2: capability as never,
      }),
    ).toThrow("Invalid semantic source capability");
  },
);
it("captures capability identity once rather than rereading mutable or proxied options", async () => {
  const f = fixture(),
    replacement = vi.fn();
  let accesses = 0;
  const options = { semanticSourceV2: f.semantic };
  const proxy = new Proxy(options, {
    get(target, key, receiver) {
      if (key === "semanticSourceV2") {
        accesses++;
        if (accesses > 1) throw Error("Options reread");
      }
      return Reflect.get(target, key, receiver);
    },
  });
  const http = createSqlRitualEditorHttpHandlers(f.services, proxy);
  options.semanticSourceV2 = replacement;
  expect((await http.source(request(f.request))).status).toBe(200);
  expect(f.semantic).toHaveBeenCalledOnce();
  expect(replacement).not.toHaveBeenCalled();
  expect(accesses).toBe(1);
  const absent: { semanticSourceV2?: typeof f.semantic } = {};
  const disabled = createSqlRitualEditorHttpHandlers(f.services, absent);
  absent.semanticSourceV2 = f.semantic;
  expect((await disabled.source(request(f.request))).status).toBe(400);
  expect(f.semantic).toHaveBeenCalledOnce();
});
describe("actual semantic client/HTTP/service composition, without provider claims", () => {
  it.each(["1", "2"] as const)(
    "preserves raw format%s bytes through the existing path and keeps V1 separate",
    async (version) => {
      const f = fixture(version);
      const http = createSqlRitualEditorHttpHandlers(f.services, {
        semanticSourceV2: f.semantic,
      });
      const fetcher = vi.fn(async (_path, init) => {
        const response = await http.source(new Request(url(), init));
        Object.defineProperty(response, "url", { value: url() });
        return response;
      });
      const delivery = await fetchSqlSemanticSourceV2(
        f.request,
        new AbortController().signal,
        fetcher,
      );
      expect(delivery?.source?.source).toBe(f.source.source);
      expect(delivery?.source?.sourceFormatVersion).toBe(version);
      expect(f.services.source).not.toHaveBeenCalled();
      const old = await fetchSqlRitualSource(
        { ...f.request, version: 1 },
        new AbortController().signal,
        fetcher,
      );
      expect(old?.permission).toEqual(f.delivery.permission);
      expect(old?.source).toBeNull();
      expect(f.services.source).toHaveBeenCalledOnce();
    },
  );
  it("delivers an escape-dense 4MiB raw source only as Node/client transport evidence", async () => {
    const f = fixture();
    const raw = "\u0001".repeat(SQL_SEMANTIC_SOURCE_V2_BYTES);
    f.selected.revision.source = raw;
    f.selected.ritual.title = "x".repeat(501);
    const http = createSqlRitualEditorHttpHandlers(f.services, {
      semanticSourceV2: f.semantic,
    });
    const fetcher = vi.fn(async (_path, init) => {
      const response = await http.source(new Request(url(), init));
      Object.defineProperty(response, "url", { value: url() });
      return response;
    });
    const delivery = await fetchSqlSemanticSourceV2(
      f.request,
      new AbortController().signal,
      fetcher,
    );
    expect(delivery?.source?.source).toBe(raw);
    expect(delivery?.source?.title).toBeNull();
    expect(f.permission).toHaveBeenCalledTimes(2);
  });
});

it("preserves an explicit service-verified denial rather than manufacturing one from transport failure", async () => {
  const f = fixture();
  const denied = {
    version: 1 as const,
    requestId: f.request.requestId,
    ownerId: f.request.expectedActorId,
    ritualId: f.request.ritualId,
    kind: "denied" as const,
  };
  f.permission.mockResolvedValueOnce(denied);
  const http = createSqlRitualEditorHttpHandlers(f.services, {
    semanticSourceV2: f.semantic,
  });
  const response = await http.source(request(f.request));
  privacy(response);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ...f.delivery,
    permission: denied,
    source: null,
  });
  expect(f.read).not.toHaveBeenCalled();
});

it.each(["null", "throw", "denied"] as const)(
  "keeps composed client %s results distinct from local revocation or persistence",
  async (outcome) => {
    const f = fixture();
    const denied = {
      version: 1 as const,
      requestId: f.request.requestId,
      ownerId: f.request.expectedActorId,
      ritualId: f.request.ritualId,
      kind: "denied" as const,
    };
    if (outcome === "null") f.permission.mockResolvedValueOnce(null);
    if (outcome === "throw")
      f.permission.mockRejectedValueOnce(
        Error("Synthetic unavailable checker"),
      );
    if (outcome === "denied") f.permission.mockResolvedValueOnce(denied);
    const http = createSqlRitualEditorHttpHandlers(f.services, {
      semanticSourceV2: f.semantic,
    });
    const open = vi.spyOn(indexedDB, "open"),
      remove = vi.spyOn(indexedDB, "deleteDatabase");
    const put = vi.spyOn(Storage.prototype, "setItem"),
      drop = vi.spyOn(Storage.prototype, "removeItem"),
      clear = vi.spyOn(Storage.prototype, "clear");
    let status = 0;
    const fetcher = vi.fn(async (_path, init) => {
      const response = await http.source(new Request(url(), init));
      status = response.status;
      Object.defineProperty(response, "url", { value: url() });
      return response;
    });
    try {
      const delivered = await fetchSqlSemanticSourceV2(
        f.request,
        new AbortController().signal,
        fetcher,
      );
      expect(status).toBe(
        outcome === "null" ? 400 : outcome === "throw" ? 503 : 200,
      );
      if (outcome === "denied")
        expect(delivered).toEqual({ permission: denied, source: null });
      else
        expect(delivered).toEqual({
          permission: {
            version: 1,
            requestId: f.request.requestId,
            ownerId: f.request.expectedActorId,
            ritualId: f.request.ritualId,
            kind: "temporarily-unavailable",
          },
          source: null,
        });
      expect(open).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
      expect(drop).not.toHaveBeenCalled();
      expect(clear).not.toHaveBeenCalled();
      expect(f.services.write).not.toHaveBeenCalled();
      expect(f.read).not.toHaveBeenCalled();
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      open.mockRestore();
      remove.mockRestore();
      put.mockRestore();
      drop.mockRestore();
      clear.mockRestore();
    }
  },
);
