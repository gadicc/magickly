import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  readHash,
  readManifest2,
  readPermission,
} from "./fixtures/ritualReadV2";
import { RITUAL_BUNDLE_MANIFEST_LIMITS } from "./ritualBundleManifest";
import {
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  RITUAL_CAPABILITIES_HEADER,
} from "./ritualCapabilities";
import {
  fetchRitualAsset,
  fetchRitualCheck,
  fetchRitualDelivery,
  fetchSupportedRitualCheck,
  fetchSupportedRitualDelivery,
  type RitualReadOffer,
  resetRitualCheckSupportForTests,
} from "./ritualClientTransport";

const ORIGIN = "https://synthetic.example",
  PATH = "/api/rituals/permission";
const ALIAS = "0123456789abcdef01234567",
  INVALID = '{"error":"invalid-request"}';
const encoder = new TextEncoder();
beforeEach(() => vi.stubGlobal("location", new URL(ORIGIN)));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetRitualCheckSupportForTests();
});
function fixture(profile: 1 | 2 = 1) {
  const f = readManifest2(),
    request = { ...f.request, version: 1 as const };
  const raw1 = JSON.stringify({
    children: [{ type: "img", src: "/synthetic-participant.svg" }],
  });
  const one = {
    version: 1 as const,
    bundleId: f.manifest.bundleId,
    ritualId: request.ritualId,
    descriptor: {
      ...f.manifest.descriptor,
      contentSha256: readHash(raw1),
      outputFormatVersion: "1" as const,
    },
    title: "Synthetic legacy reading",
    renderedJson: raw1,
    assets: f.manifest.assets,
    occurrences: [{ ...f.manifest.occurrences[0], path: [0] }],
  };
  const manifest = profile === 1 ? one : f.manifest;
  const manifestJson = JSON.stringify(manifest),
    manifestSha256 = readHash(manifestJson);
  function body(version: 1 | 2 | 3 | 4, alias: string | null = null) {
    const permission = readPermission(f.request, profile === 1 ? "1" : "2");
    return {
      version,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      routeAlias: alias,
      permission: {
        ...permission,
        version: version >= 3 ? 2 : 1,
        rendered: { kind: "available", descriptor: manifest.descriptor },
      },
      bundle:
        version === 2 || version === 4
          ? { bundleId: manifest.bundleId, manifestSha256 }
          : { bundleId: manifest.bundleId, manifestJson, manifestSha256 },
    };
  }
  return { request, manifest, manifestJson, manifestSha256, body };
}
function reply(text: string, status = 200, headers: HeadersInit = {}) {
  const response = new Response(text, {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      ...headers,
    },
  });
  Object.defineProperty(response, "url", {
    value: ORIGIN + PATH,
    configurable: true,
  });
  return response;
}
const apis = [
  ["delivery", fetchSupportedRitualDelivery, 3],
  ["check", fetchSupportedRitualCheck, 4],
] as const;
function sent(fetcher: ReturnType<typeof vi.fn>) {
  return fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
}

it.each(apis)(
  "accepts a current %s response without native String.isWellFormed",
  async (_, api, version) => {
    const f = fixture();
    const fetcher = vi.fn(async () => reply(JSON.stringify(f.body(version))));
    const original = Object.getOwnPropertyDescriptor(
      String.prototype,
      "isWellFormed",
    );
    try {
      Reflect.deleteProperty(String.prototype, "isWellFormed");
      const result = await api(
        f.request,
        "current",
        new AbortController().signal,
        fetcher,
      );
      expect(result?.permission.kind).toBe("granted");
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      if (original)
        Object.defineProperty(String.prototype, "isWellFormed", original);
    }
  },
);

it.each(apis)(
  "sends %s with CURRENT by default offer and exact owned identity",
  async (_, api, version) => {
    const f = fixture(),
      controller = new AbortController();
    const fetcher = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        reply(JSON.stringify(f.body(version, ALIAS))),
    );
    const result = await api(
      f.request,
      "current",
      controller.signal,
      fetcher,
      ALIAS,
    );
    expect(result?.permission.kind).toBe("granted");
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(PATH, {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        [RITUAL_CAPABILITIES_HEADER]: CURRENT_RITUAL_CAPABILITIES_HEADER,
        "X-Magickli-Ritual-Alias": ALIAS,
      },
      body: JSON.stringify({ ...f.request, version }),
    });
  },
);
it("keeps fixed legacy APIs' request bytes and result versions", async () => {
  const f = fixture(),
    controller = new AbortController();
  for (const [api, version] of [
    [fetchRitualDelivery, 1],
    [fetchRitualCheck, 2],
  ] as const) {
    const fetcher = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        reply(JSON.stringify(f.body(version, ALIAS))),
    );
    const result = await api(f.request, controller.signal, fetcher, ALIAS);
    expect(result?.permission.version).toBe(1);
    const init = fetcher.mock.calls[0]?.[1];
    if (!init) throw new Error("Missing expected request options");
    expect(init.body).toBe(JSON.stringify({ ...f.request, version }));
    expect(JSON.stringify(init.headers)).toBe(
      JSON.stringify({
        Accept: "application/json",
        "Content-Type": "application/json",
        [RITUAL_CAPABILITIES_HEADER]: CURRENT_RITUAL_CAPABILITIES_HEADER,
        "X-Magickli-Ritual-Alias": ALIAS,
      }),
    );
  }
});
it.each(apis)(
  "accepts explicit reader-v2 %s without personalizing raw content",
  async (_, api, version) => {
    const f = fixture(2),
      fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
        reply(JSON.stringify(f.body(version))),
      );
    const result = await api(
      f.request,
      "reader-v2",
      new AbortController().signal,
      fetcher,
    );
    expect(result?.permission.version).toBe(2);
    expect(result?.permission.kind).toBe("granted");
    const header = JSON.parse(
      new Headers(fetcher.mock.calls[0]?.[1]?.headers).get(
        RITUAL_CAPABILITIES_HEADER,
      )!,
    );
    expect(header.contracts).toEqual([
      ...JSON.parse(CURRENT_RITUAL_CAPABILITIES_HEADER).contracts,
      "json-rich-text/2",
      "magickli-ritual-runtime/2",
    ]);
    expect(result?.bundle).toMatchObject({
      bundleId: f.manifest.bundleId,
      manifestSha256: f.manifestSha256,
    });
    if (version === 3) {
      if (!result?.bundle || !("manifest" in result.bundle))
        throw new Error("Missing offered strict manifest");
      expect(result.bundle.manifestJson).toBe(f.manifestJson);
      expect(result.bundle.manifest.renderedJson).toContain('"type":"person"');
      expect(Object.isFrozen(result.bundle.manifest)).toBe(true);
    }
  },
);
it.each(apis)(
  "withholds unoffered available2 in %s, with or without a bundle",
  async (_, api, version) => {
    for (const includeBundle of [true, false]) {
      const f = fixture(2),
        body = {
          ...f.body(version),
          ...(includeBundle ? {} : { bundle: null }),
        };
      const fetcher = vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          reply(JSON.stringify(body)),
      );
      const result = await api(
        f.request,
        "current",
        new AbortController().signal,
        fetcher,
      );
      expect(result?.permission.kind).toBe("temporarily-unavailable");
      expect(result?.bundle).toBeNull();
      expect(fetcher).toHaveBeenCalledOnce();
    }
  },
);
it.each(apis)(
  "preserves valid unavailable rendering and non-grants in %s without fallback",
  async (_, api, version) => {
    const f = fixture();
    const unavailable = {
      ...f.body(version),
      bundle: null,
      permission: {
        ...f.body(version).permission,
        rendered: { kind: "temporarily-unavailable" },
      },
    };
    const fetcher = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        reply(JSON.stringify(unavailable)),
    );
    expect(
      (await api(f.request, "current", new AbortController().signal, fetcher))
        ?.permission.kind,
    ).toBe("granted");
    for (const kind of [
      "denied",
      "authentication-required",
      "temporarily-unavailable",
    ] as const) {
      const body = {
        ...f.body(version),
        bundle: null,
        permission: {
          version: 2,
          requestId: f.request.requestId,
          ownerId: f.request.expectedActorId,
          ritualId: f.request.ritualId,
          kind,
        },
      };
      const once = vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          reply(JSON.stringify(body)),
      );
      expect(
        (await api(f.request, "current", new AbortController().signal, once))
          ?.permission.kind,
      ).toBe(kind);
      expect(once).toHaveBeenCalledOnce();
    }
  },
);
it.each(apis)(
  "rejects invalid %s input or offer before any request",
  async (_, api) => {
    const f = fixture(),
      fetcher = vi.fn();
    for (const bad of [null, 2, "", undefined])
      expect(
        await api(
          f.request,
          bad as unknown as RitualReadOffer,
          new AbortController().signal,
          fetcher,
        ),
      ).toBeNull();
    expect(
      await api(
        { ...f.request, ritualId: "invalid" },
        "current",
        new AbortController().signal,
        fetcher,
      ),
    ).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it.each(apis)(
  "bounds exact %s fallback and retains legacy DTO and request binding",
  async (_, api, version) => {
    const f = fixture(),
      fetcher = vi.fn(async (_input, init) => {
        const request = JSON.parse(String(init?.body));
        return request.version === version
          ? reply(INVALID, 400)
          : reply(JSON.stringify(f.body(request.version, ALIAS)));
      });
    const result = await api(
      f.request,
      "reader-v2",
      new AbortController().signal,
      fetcher,
      ALIAS,
    );
    expect(result?.permission.version).toBe(1);
    expect(result?.permission.kind).toBe("granted");
    expect(sent(fetcher).map((x) => x.version)).toEqual(
      version === 3 ? [3, 1] : [4, 2],
    );
    expect(
      sent(fetcher).every((x) => x.requestId === f.request.requestId),
    ).toBe(true);
    expect(
      fetcher.mock.calls
        .slice(1)
        .map(([, init]) =>
          new Headers(init?.headers).get(RITUAL_CAPABILITIES_HEADER),
        ),
    ).toEqual([CURRENT_RITUAL_CAPABILITIES_HEADER]);
    expect(
      fetcher.mock.calls.every(
        ([, init]) =>
          new Headers(init.headers).get("X-Magickli-Ritual-Alias") === ALIAS,
      ),
    ).toBe(true);
  },
);
it("bounds 4-to-2-to-1 and still probes4 after the legacy sticky optimization", async () => {
  const f = fixture(),
    fetcher = vi.fn(async (_input, init) => {
      const version = JSON.parse(String(init?.body)).version;
      return version === 1
        ? reply(JSON.stringify(f.body(1)))
        : reply(INVALID, 400);
    });
  const signal = new AbortController().signal;
  expect(
    (await fetchSupportedRitualCheck(f.request, "current", signal, fetcher))
      ?.permission.version,
  ).toBe(1);
  expect(sent(fetcher).map((x) => x.version)).toEqual([4, 2, 1]);
  fetcher.mockClear();
  await fetchSupportedRitualCheck(f.request, "current", signal, fetcher);
  expect(sent(fetcher).map((x) => x.version)).toEqual([4, 1]);
  fetcher.mockImplementation(async () => reply(JSON.stringify(f.body(4))));
  fetcher.mockClear();
  expect(
    (await fetchSupportedRitualCheck(f.request, "current", signal, fetcher))
      ?.permission.version,
  ).toBe(2);
  expect(sent(fetcher).map((x) => x.version)).toEqual([4]);
});
const faults = [
  "whitespace",
  "extra",
  "bom",
  "mime",
  "cache",
  "origin",
  "query",
  "path",
  "redirect",
  "401",
  "403",
  "404",
  "500",
  "503",
  "malformed",
  "network",
  "missing-body",
  "invalid-length",
  "aborted",
  "abort-during-body",
] as const;
it.each(apis)(
  "never broadens %s fallback on a non-qualifying reply",
  async (_, api, version) => {
    const f = fixture();
    for (const fault of faults) {
      const controller = new AbortController();
      const fetcher = vi.fn(async (_input, init) => {
        const req = JSON.parse(String(init?.body));
        if (req.version !== version)
          return reply(JSON.stringify(f.body(req.version)));
        if (fault === "network")
          throw new TypeError("Synthetic network failure");
        if (fault === "aborted") controller.abort();
        let text = INVALID,
          status = 400;
        if (fault === "whitespace") text += " ";
        if (fault === "extra")
          text = '{"error":"invalid-request","extra":true}';
        if (fault === "bom") text = "\ufeff" + text;
        if (/^\d+$/.test(fault)) status = Number(fault);
        if (fault === "malformed") {
          status = 200;
          text = "{";
        }
        const response = reply(text, status, {
          ...(fault === "mime" ? { "Content-Type": "text/plain" } : {}),
          ...(fault === "cache" ? { "Cache-Control": "private" } : {}),
          ...(fault === "invalid-length" ? { "Content-Length": "-1" } : {}),
        });
        if (["origin", "query", "path"].includes(fault))
          Object.defineProperty(response, "url", {
            value:
              fault === "origin"
                ? "https://other.example" + PATH
                : ORIGIN + (fault === "path" ? "/wrong" : PATH + "?x=1"),
          });
        if (fault === "redirect")
          Object.defineProperty(response, "redirected", { value: true });
        if (fault === "missing-body")
          Object.defineProperty(response, "body", { value: null });
        if (fault === "abort-during-body") {
          const reader = response.body!.getReader();
          Object.defineProperty(response, "body", {
            value: {
              getReader: () => ({
                read: async () => {
                  const next = await reader.read();
                  controller.abort();
                  return next;
                },
                releaseLock: () => reader.releaseLock(),
              }),
            },
          });
        }
        return response;
      });
      const result = await api(
        f.request,
        "current",
        controller.signal,
        fetcher,
      );
      expect(result?.permission.kind, fault).toBe("temporarily-unavailable");
      expect(fetcher, fault).toHaveBeenCalledOnce();
    }
  },
);

function paddedReply(body: object, total: number, declared: boolean) {
  const prefix = encoder.encode(JSON.stringify(body)),
    spaces = new Uint8Array(64 * 1024).fill(32);
  let first = true,
    remaining = total - prefix.length,
    pulls = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls++;
        if (first) {
          first = false;
          controller.enqueue(prefix);
        } else if (remaining) {
          const n = Math.min(remaining, spaces.length);
          remaining -= n;
          controller.enqueue(spaces.subarray(0, n));
        } else controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const response = new Response(stream, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      ...(declared ? { "Content-Length": String(total) } : {}),
    },
  });
  Object.defineProperty(response, "url", {
    value: ORIGIN + PATH,
    configurable: true,
  });
  return { response, pulls: () => pulls };
}
it.each([true, false])(
  "accepts the full supported encoded envelope bound and rejects one byte over (declared=%s)",
  async (declared) => {
    const f = fixture(),
      limit = 2 * RITUAL_BUNDLE_MANIFEST_LIMITS.manifestBytes + 64 * 1024;
    for (const extra of [0, 1]) {
      const p = paddedReply(f.body(3), limit + extra, declared),
        fetcher = vi.fn(
          async (_input: RequestInfo | URL, _init?: RequestInit) => p.response,
        );
      const result = await fetchSupportedRitualDelivery(
        f.request,
        "current",
        new AbortController().signal,
        fetcher,
      );
      expect(result?.permission.kind).toBe(
        extra ? "temporarily-unavailable" : "granted",
      );
      if (declared && extra) expect(p.pulls()).toBe(0);
    }
  },
);
it("retains the smaller check/error body bound", async () => {
  const f = fixture();
  for (const extra of [0, 1]) {
    const p = paddedReply(f.body(4), 64 * 1024 + extra, false);
    expect(
      (
        await fetchSupportedRitualCheck(
          f.request,
          "current",
          new AbortController().signal,
          async () => p.response,
        )
      )?.permission.kind,
    ).toBe(extra ? "temporarily-unavailable" : "granted");
  }
  const p = paddedReply({}, 512 * 1024, false);
  Object.defineProperty(p.response, "status", { value: 400 });
  await fetchSupportedRitualDelivery(
    f.request,
    "current",
    new AbortController().signal,
    async () => p.response,
  );
  expect(p.pulls()).toBeLessThanOrEqual(3);
});
it("records the 2x escaping arithmetic without claiming the synthetic string is a manifest", () => {
  const synthetic = '\\"'.repeat(
    RITUAL_BUNDLE_MANIFEST_LIMITS.manifestBytes / 2,
  );
  expect(encoder.encode(synthetic).length).toBe(
    RITUAL_BUNDLE_MANIFEST_LIMITS.manifestBytes,
  );
  const wire = encoder.encode(JSON.stringify({ manifestJson: synthetic }));
  expect(wire.length).toBeLessThanOrEqual(
    2 * RITUAL_BUNDLE_MANIFEST_LIMITS.manifestBytes + 64 * 1024,
  );
  expect(wire.length).toBeGreaterThan(17 * 1024 * 1024);
});

it("preserves the fixed legacy BOM fallback while new protocols compare it exactly", async () => {
  const f = fixture();
  const fetcher = vi.fn(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      const version = JSON.parse(String(init?.body)).version;
      return version === 1
        ? reply(JSON.stringify(f.body(1)))
        : reply("\ufeff" + INVALID, 400);
    },
  );
  expect(
    (await fetchRitualCheck(f.request, new AbortController().signal, fetcher))
      ?.permission.kind,
  ).toBe("granted");
  expect(sent(fetcher).map((r) => r.version)).toEqual([2, 1]);
  fetcher.mockClear();
  expect(
    (
      await fetchSupportedRitualCheck(
        f.request,
        "current",
        new AbortController().signal,
        fetcher,
      )
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(sent(fetcher).map((r) => r.version)).toEqual([4]);
});

it("keeps fixed legacy delivery failures temporary", async () => {
  const f = fixture(),
    fetcher = vi.fn(async () => {
      throw new TypeError("Synthetic failure");
    });
  expect(
    (
      await fetchRitualDelivery(
        f.request,
        new AbortController().signal,
        fetcher,
      )
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(fetcher).toHaveBeenCalledOnce();
});
it.each(["owner", "key", "header", "bytes", "network"] as const)(
  "protects common asset delivery from %s faults",
  async (fault) => {
    const f = fixture(),
      entry = f.manifest.assets[0];
    const path = `/api/rituals/assets/${f.request.ritualId}/${f.manifest.bundleId}/${entry.key}`;
    const fetcher = vi.fn(async () => {
      if (fault === "network") throw new TypeError("Synthetic asset failure");
      const response = new Response(fault === "bytes" ? "<svx/>" : "<svg/>", {
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": entry.mime,
          "Content-Length": String(entry.bytes),
          "x-content-sha256":
            fault === "header" ? "0".repeat(64) : entry.sha256,
        },
      });
      Object.defineProperty(response, "url", { value: ORIGIN + path });
      return response;
    });
    expect(
      await fetchRitualAsset(
        fault === "owner" ? "invalid" : f.request.expectedActorId,
        f.request.ritualId,
        f.manifest.bundleId,
        fault === "key" ? { ...entry, key: "invalid" } : entry,
        new AbortController().signal,
        fetcher,
      ),
    ).toBeNull();
    if (fault === "owner" || fault === "key")
      expect(fetcher).not.toHaveBeenCalled();
    else expect(fetcher).toHaveBeenCalledOnce();
  },
);
