import { createHash } from "node:crypto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { readManifest2 } from "./fixtures/ritualReadV2";
import {
  type OfflineAccount,
  OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW,
} from "./lease";
import {
  OfflineLifecycleCoordinator,
  type OfflineLifecycleState,
} from "./lifecycle";
import { LockedRecoveryQueue } from "./recovery";
import { OfflineRitualRepository } from "./repository";
import { RITUAL_CAPABILITIES_HEADER } from "./ritualCapabilities";
import {
  type RitualReadOffer,
  resetRitualCheckSupportForTests,
} from "./ritualClientTransport";
import {
  fetchOfflineRituals,
  type OfflineFetchReport,
  recheckOfflineRitual,
  refreshOfflineRitual,
} from "./ritualDownload";
import { RitualOfflineDatabase, type StoredBundleAnyV } from "./storage";

const A = "019af015-0000-7000-8000-000000000001",
  R = "019af015-0000-7000-8000-000000000010",
  R2 = "019af015-0000-7000-8000-000000000011";
const L = "019af015-0000-7000-8000-000000000020",
  START = 2_000_000_000_000,
  ORIGIN = "https://synthetic.example";
const SECOND_REPAIR_SVG = '<svg id="second"/>';
const cleanups: (() => void)[] = [];
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetRitualCheckSupportForTests();
});
async function setup(
  offer?: RitualReadOffer,
  seed?: OfflineAccount,
  storage = {
    indexedDB: new IDBFactory(),
    name: "supported-download-" + createUuidV7(),
  },
) {
  vi.stubGlobal("location", new URL(ORIGIN));
  const db = new RitualOfflineDatabase(storage.name, {
    indexedDB: storage.indexedDB,
    IDBKeyRange,
  });
  const clock = { now: START },
    repository = new OfflineRitualRepository(db, () => clock.now);
  if (seed)
    await db.device.put({ key: "active", account: seed, cleanupOwnerId: null });
  const account = await repository.activateAccount(A),
    listeners = new Set<(s: OfflineLifecycleState) => void>(),
    posts: unknown[] = [];
  let subscriber: ((v: unknown) => void) | undefined;
  const recovery = new LockedRecoveryQueue();
  const coordinator = new OfflineLifecycleCoordinator(
    repository,
    {
      document: new EventTarget(),
      window: new EventTarget(),
      visible: () => true,
      now: () => clock.now,
      setTimer: () => 1,
      clearTimer: () => {},
      createObjectURL: () => "blob:synthetic",
      revokeObjectURL: () => {},
      messages: {
        post: (v) => posts.push(v),
        subscribe: (fn) => {
          subscriber = fn;
          return () => {
            subscriber = undefined;
          };
        },
      },
    },
    recovery,
    {
      state: (s) => {
        for (const listener of listeners) listener(s);
      },
    },
  );
  await coordinator.start();
  const registration = coordinator.register({
    ritualId: R,
    capability: "read",
    hide: () => {},
    available: () => {},
  });
  const runtime = {
    repository,
    coordinator,
    ritualOffer: offer,
    subscribeState: (listener: (s: OfflineLifecycleState) => void) => {
      listeners.add(listener);
      listener(coordinator.state);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  cleanups.push(() => {
    registration.dispose();
    coordinator.dispose();
    db.close();
  });
  return {
    db,
    clock,
    account,
    repository,
    recovery,
    coordinator,
    registration,
    runtime,
    posts,
    receive: (v: unknown) => {
      if (!subscriber) throw Error("Missing actual message subscriber");
      subscriber(v);
    },
  };
}
type Fixture = Awaited<ReturnType<typeof setup>>;
function release(profile: 1 | 2, ritualId = R) {
  const two = readManifest2({
    version: 3,
    requestId: createUuidV7(),
    expectedActorId: A,
    ritualId,
  });
  const renderedJson = JSON.stringify({
    children: [{ type: "img", src: "/synthetic-participant.svg" }],
  });
  const one = {
    version: 1 as const,
    bundleId: two.manifest.bundleId,
    ritualId,
    title: "Synthetic supported download",
    renderedJson,
    descriptor: {
      descriptorSha256: "a".repeat(64),
      contentSha256: hash(renderedJson),
      outputFormat: "json-rich-text" as const,
      outputFormatVersion: "1" as const,
    },
    assets: two.manifest.assets,
    occurrences: [{ ...two.manifest.occurrences[0], path: [0] }],
  };
  const manifest = profile === 1 ? one : two.manifest,
    manifestJson = JSON.stringify(manifest);
  return { manifest, manifestJson, manifestSha256: hash(manifestJson) };
}
type Release = ReturnType<typeof release>;
function response(
  body: BodyInit,
  path: string,
  mime = "application/json",
  status = 200,
) {
  const result = new Response(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "Content-Type": mime },
  });
  Object.defineProperty(result, "url", { value: ORIGIN + path });
  return result;
}
function server(
  f: Fixture,
  data: Release | ReadonlyMap<string, Release>,
  options: {
    legacy?: boolean;
    unavailable?: boolean;
    denied?: boolean;
    mismatch?: "profile" | "content";
    badManifest?: boolean;
    sourceEdit?: boolean;
    assetFailure?: "bad-hash" | "second-500";
    assetHook?: (signal: AbortSignal | null | undefined) => Promise<void>;
  } = {},
) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/rituals/permission") {
      const r = JSON.parse(String(init?.body)),
        current = "manifest" in data ? data : data.get(r.ritualId);
      if (!current) throw Error("Missing synthetic release");
      if (options.legacy && r.version >= 3)
        return response(
          '{"error":"invalid-request"}',
          path,
          "application/json",
          400,
        );
      const descriptor = {
        ...current.manifest.descriptor,
        ...(options.mismatch === "profile" && r.version === 4
          ? { outputFormatVersion: "1" as const }
          : {}),
        ...(options.mismatch === "content" && r.version === 4
          ? { contentSha256: hash("other content") }
          : {}),
      };
      const head = {
        version: r.version >= 3 ? 2 : 1,
        requestId: r.requestId,
        ownerId: A,
        ritualId: r.ritualId,
      };
      const permission = options.denied
        ? { ...head, kind: "denied" }
        : {
            ...head,
            kind: "granted",
            editor: options.sourceEdit
              ? { currentRevisionId: L, parentVersion: 4 }
              : null,
            rendered: options.unavailable
              ? { kind: "temporarily-unavailable" }
              : { kind: "available", descriptor },
            grant: {
              version: 1,
              leaseId: L,
              ownerId: A,
              ritualId: r.ritualId,
              checkedAtMs: f.clock.now,
              respondedAtMs: f.clock.now,
              expiresAtMs: f.clock.now + WINDOW,
              sourceEdit: options.sourceEdit ?? false,
            },
          };
      const bundle =
        options.denied || options.unavailable
          ? null
          : r.version === 2 || r.version === 4
            ? {
                bundleId: current.manifest.bundleId,
                manifestSha256: current.manifestSha256,
              }
            : {
                bundleId: current.manifest.bundleId,
                manifestSha256: current.manifestSha256,
                manifestJson:
                  current.manifestJson + (options.badManifest ? " " : ""),
              };
      return response(
        JSON.stringify({
          version: r.version,
          requestId: r.requestId,
          ownerId: A,
          ritualId: r.ritualId,
          routeAlias: new Headers(init?.headers).get("X-Magickli-Ritual-Alias"),
          permission,
          bundle,
        }),
        path,
      );
    }
    const all = "manifest" in data ? [data] : [...data.values()];
    const current = all.find((d) => path.includes(d.manifest.bundleId));
    if (!current) throw Error("Unexpected synthetic asset path");
    const entry = current.manifest.assets.find((asset) =>
      path.endsWith(`/${asset.key}`),
    );
    if (!entry) throw Error("Unexpected synthetic asset key");
    expect(path).toBe(
      `/api/rituals/assets/${current.manifest.ritualId}/${current.manifest.bundleId}/${entry.key}`,
    );
    await options.assetHook?.(init?.signal);
    if (
      options.assetFailure === "second-500" &&
      current.manifest.assets.indexOf(entry) === 1
    )
      return response("Synthetic asset failure", path, entry.mime, 500);
    const result = response(
      options.assetFailure === "bad-hash"
        ? "<bad/>"
        : entry.reference === "/synthetic-second.svg"
          ? SECOND_REPAIR_SVG
          : "<svg/>",
      path,
      entry.mime,
    );
    result.headers.set("x-content-sha256", entry.sha256);
    result.headers.set("content-length", String(entry.bytes));
    return result;
  });
}
function versions(fetcher: ReturnType<typeof server>) {
  return fetcher.mock.calls
    .filter(([path]) => String(path) === "/api/rituals/permission")
    .map(([, init]) => JSON.parse(String(init?.body)).version);
}
function assetCount(fetcher: ReturnType<typeof server>) {
  return fetcher.mock.calls.filter(([path]) =>
    String(path).includes("/assets/"),
  ).length;
}
const report = (): OfflineFetchReport => ({
  outcome: null,
  broadcastOwed: false,
  broadcast: false,
});

it.each(["current", "reader-v2"] as const)(
  "leaves a not-started %s replacement report and interruption callback untouched",
  async (offer) => {
    const f = await setup(offer),
      fetcher = vi.fn(),
      interrupted = vi.fn(),
      state = report(),
      before = structuredClone(state);
    vi.spyOn(f.registration, "beginPermissionCheck").mockReturnValue(null);
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        replaceFor: f.account,
        report: state,
        onInterrupted: interrupted,
        fetcher,
      }),
    ).toBe(false);
    expect(state).toEqual(before);
    expect(interrupted).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    expect(await f.db.checks.get([A, R])).toBeUndefined();
  },
);

it("installs raw2, pins its check and renews only a matching held2 without fetching bytes again", async () => {
  const f = await setup("reader-v2"),
    data = release(2),
    fetcher = server(f, data),
    state = report();
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      report: state,
    }),
  ).toBe(true);
  expect(state.outcome).toBe("downloaded");
  expect(versions(fetcher)).toEqual([3]);
  expect(assetCount(fetcher)).toBe(1);
  const held = await f.repository.readSupportedBundle(f.account, R);
  expect(held?.version).toBe(2);
  expect(held?.renderedJson).toBe(data.manifest.renderedJson);
  expect(held?.renderedJson).toContain('"type":"person"');
  expect(
    (await f.repository.readAsset(f.account, R, data.manifest.assets[0].key))
      ?.size,
  ).toBe(6);
  expect(await f.repository.readBundle(f.account, R)).toBeNull();
  const auth = await f.db.authorizations.get([A, R]),
    bundle = await f.db.bundles.get([A, R]);
  expect((await f.db.checks.get([A, R]))?.outputFormatVersion).toBe("2");
  expect(auth).not.toHaveProperty("outputFormatVersion");
  expect(bundle).not.toHaveProperty("outputFormatVersion");
  f.clock.now += 1000;
  fetcher.mockClear();
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      report: state,
    }),
  ).toBe(true);
  expect(state.outcome).toBe("current");
  expect(versions(fetcher)).toEqual([4]);
  expect(assetCount(fetcher)).toBe(0);
  expect((await f.db.bundles.get([A, R]))?.authorization.localDeadlineMs).toBe(
    START + 1000 + WINDOW,
  );
});
it("opens a newer download in a second cached v1-offer client without renewing or discarding it", async () => {
  const storage = {
    indexedDB: new IDBFactory(),
    name: "shared-" + createUuidV7(),
  };
  const old = await setup(undefined, undefined, storage);
  const next = await setup("reader-v2", undefined, storage);
  expect(next.account).toEqual(old.account);
  const data = release(2);
  expect(
    await refreshOfflineRitual(next.runtime, next.registration, R, {
      fetcher: server(next, data),
    }),
  ).toBe(true);
  const held = await old.repository.readSupportedBundle(old.account, R);
  expect(held?.version).toBe(2);
  expect(await old.repository.readBundle(old.account, R)).toBeNull();
  old.clock.now += 7 * 3600_000;
  const fetcher = server(old, data, { unavailable: true });
  expect(
    await recheckOfflineRitual(old.runtime, old.registration, R, {
      fetcher,
      now: () => old.clock.now,
    }),
  ).toBe("granted");
  expect(versions(fetcher)).toEqual([4]);
  expect(
    (await old.db.bundles.get([A, R]))?.authorization.localDeadlineMs,
  ).toBe(START + WINDOW);
  expect(
    (await old.repository.readSupportedBundle(old.account, R))?.renderedJson,
  ).toBe(data.manifest.renderedJson);
  expect(await old.db.assets.count()).toBe(1);
  expect(
    await recheckOfflineRitual(old.runtime, old.registration, R, {
      fetcher: server(old, data, { denied: true }),
      now: () => old.clock.now + 7 * 3600_000,
    }),
  ).toBe("denied");
  expect(await next.db.bundles.count()).toBe(0);
  expect(await next.db.assets.count()).toBe(0);
});

it.each([false, true])(
  "checks access but leaves the open version until consent (legacy %s)",
  async (legacy) => {
    const f = await setup("reader-v2");
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, release(2)),
    });
    const prior = await f.db.bundles.get([A, R]);
    f.clock.now += 1000;
    const fetcher = server(f, release(1), { legacy });
    const state = report();
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      report: state,
      deferUpdate: () => true,
    });
    expect(state.outcome).toBe("deferred");
    expect(assetCount(fetcher)).toBe(0);
    expect(await f.db.bundles.get([A, R])).toMatchObject({
      manifestSha256: prior!.manifestSha256,
      authorization: { localDeadlineMs: prior!.authorization.localDeadlineMs },
    });
    expect(
      (await f.repository.readSupportedBundle(f.account, R))?.version,
    ).toBe(2);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      report: state,
      deferUpdate: () => false,
    });
    expect(state.outcome).toBe("downloaded");
    expect(
      (await f.repository.readSupportedBundle(f.account, R))?.version,
    ).toBe(1);
  },
);
it("converges from1 to2 with one check and delivery and no new retry trigger", async () => {
  const f = await setup("reader-v2");
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, release(1)),
    }),
  ).toBe(true);
  const data = release(2),
    fetcher = server(f, data),
    onInterrupted = vi.fn(),
    state = report();
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      onInterrupted,
      report: state,
    }),
  ).toBe(true);
  expect(versions(fetcher)).toEqual([4, 3]);
  expect(assetCount(fetcher)).toBe(1);
  expect(onInterrupted).not.toHaveBeenCalled();
  fetcher.mockClear();
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher,
    onInterrupted,
    report: state,
  });
  expect(versions(fetcher)).toEqual([4]);
  expect(assetCount(fetcher)).toBe(0);
  expect(state.outcome).toBe("current");
});
it.each(["profile", "content"] as const)(
  "does not bind a check naming held2 under a different %s",
  async (mismatch) => {
    const f = await setup("reader-v2"),
      data = release(2);
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher: server(f, data),
      }),
    ).toBe(true);
    const prior = await f.db.bundles.get([A, R]),
      authorization = await f.db.authorizations.get([A, R]);
    if (!prior || !authorization)
      throw new Error("Missing positively installed copy");
    f.clock.now += 1000;
    const fetcher = server(f, data, { mismatch }),
      onInterrupted = vi.fn(),
      state = report();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher,
        onInterrupted,
        report: state,
      }),
    ).toBe(false);
    expect(state.outcome).toBe("unavailable");
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(versions(fetcher)).toEqual([4]);
    expect(await f.db.bundles.get([A, R])).toEqual({
      ...prior,
      authorization: { ...prior.authorization, lastObservedAtMs: f.clock.now },
    });
    expect(await f.db.authorizations.get([A, R])).toEqual({
      ...authorization,
      lastObservedAtMs: f.clock.now,
    });
  },
);
it("pauses an unoffered2 grant and a malformed manifest without installing or renewing", async () => {
  for (const malformed of [false, true]) {
    const f = await setup(malformed ? "reader-v2" : "current"),
      fetcher = server(f, release(2), { badManifest: malformed });
    const accepted = vi.spyOn(f.repository, "acceptPermission"),
      state = report(),
      onInterrupted = vi.fn();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher,
        report: state,
        onInterrupted,
      }),
    ).toBe(false);
    expect(accepted).toHaveBeenCalledOnce();
    await expect(accepted.mock.results[0].value).resolves.toBe("paused");
    expect(await f.db.authorizations.count()).toBe(0);
    expect(await f.db.bundles.count()).toBe(0);
    expect(await f.db.assets.count()).toBe(0);
    expect(state.outcome).toBe("unavailable");
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(assetCount(fetcher)).toBe(0);
  }
});
it("valid grant with unavailable output renews global permission without extending held2", async () => {
  const f = await setup("reader-v2"),
    data = release(2);
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data),
    }),
  ).toBe(true);
  f.clock.now += 1000;
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data, { unavailable: true }),
    }),
  ).toBe(true);
  expect((await f.db.authorizations.get([A, R]))?.localDeadlineMs).toBe(
    START + 1000 + WINDOW,
  );
  expect((await f.db.bundles.get([A, R]))?.authorization.localDeadlineMs).toBe(
    START + WINDOW,
  );
});
it("a strict legacy fallback cannot extend held2 and can replace it with verified1", async () => {
  const f = await setup("reader-v2"),
    two = release(2);
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, two),
    }),
  ).toBe(true);
  f.clock.now += 1000;
  const one = release(1),
    fetcher = server(f, one, { legacy: true }),
    observed: (number | null | undefined)[] = [];
  const accept = f.repository.acceptPermission.bind(f.repository);
  vi.spyOn(f.repository, "acceptPermission").mockImplementation(
    async (...args) => {
      const out = await accept(...args);
      observed.push(
        (await f.db.bundles.get([A, R]))?.authorization.localDeadlineMs,
      );
      return out;
    },
  );
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, { fetcher }),
  ).toBe(true);
  expect(versions(fetcher)).toEqual([4, 2, 3, 1]);
  expect(observed).toEqual([START + WINDOW, START + WINDOW]);
  expect((await f.repository.readSupportedBundle(f.account, R))?.version).toBe(
    1,
  );
  expect(await f.db.assets.count()).toBe(1);
  expect(await f.db.checks.get([A, R])).not.toHaveProperty(
    "outputFormatVersion",
  );
});
it.each(["refresh", "recheck", "bulk"] as const)(
  "rejects an invalid runtime offer before %s writes or starts operations",
  async (method) => {
    for (const invalid of [null, "future", 2]) {
      const f = await setup();
      Object.defineProperty(f.runtime, "ritualOffer", { value: invalid });
      const begin = vi.spyOn(f.registration, "beginPermissionCheck"),
        check = vi.spyOn(f.repository, "beginCheck"),
        fetcher = server(f, release(1));
      if (method === "refresh")
        await refreshOfflineRitual(f.runtime, f.registration, R, { fetcher });
      if (method === "recheck")
        await recheckOfflineRitual(f.runtime, f.registration, R, { fetcher });
      if (method === "bulk")
        await fetchOfflineRituals(
          f.runtime,
          [{ ritualId: R, registration: f.registration }],
          { fetcher, signal: new AbortController().signal },
        );
      expect(begin).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
      expect(await f.db.checks.count()).toBe(0);
    }
  },
);
it("snapshots the offer across a refresh's second permission operation", async () => {
  const f = await setup("reader-v2");
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, release(1)),
    }),
  ).toBe(true);
  let reads = 0;
  Object.defineProperty(f.runtime, "ritualOffer", {
    get: () => (++reads === 1 ? "reader-v2" : "current"),
  });
  const fetcher = server(f, release(2));
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, { fetcher }),
  ).toBe(true);
  expect(reads).toBe(1);
  expect(versions(fetcher)).toEqual([4, 3]);
  expect(
    fetcher.mock.calls
      .filter(([path]) => String(path).includes("/permission"))
      .every(([, init]) =>
        JSON.parse(
          new Headers(init?.headers).get(RITUAL_CAPABILITIES_HEADER)!,
        ).contracts.includes("json-rich-text/2"),
      ),
  ).toBe(true);
});
it("snapshots the offer once for the entire bulk round", async () => {
  const f = await setup("reader-v2"),
    other = f.coordinator.register({
      ritualId: R2,
      capability: "read",
      hide: () => {},
      available: () => {},
    });
  cleanups.push(() => other.dispose());
  let reads = 0;
  Object.defineProperty(f.runtime, "ritualOffer", {
    get: () => (++reads === 1 ? "reader-v2" : "current"),
  });
  const fetcher = server(
      f,
      new Map([
        [R, release(2)],
        [R2, release(2, R2)],
      ]),
    ),
    outcomes: string[] = [];
  await fetchOfflineRituals(
    f.runtime,
    [
      { ritualId: R, registration: f.registration },
      { ritualId: R2, registration: other },
    ],
    {
      fetcher,
      signal: new AbortController().signal,
      onOutcome: (_id, o) => {
        outcomes.push(o);
      },
    },
  );
  expect(reads).toBe(1);
  expect(outcomes).toEqual(["downloaded", "downloaded"]);
  expect(assetCount(fetcher)).toBe(2);
});
it("a real foreign changed message during asset IO causes one unavailable bulk attempt", async () => {
  const f = await setup("reader-v2");
  await f.coordinator.changed();
  const template = f.posts.at(-1);
  if (!template || typeof template !== "object")
    throw Error("Missing actual emitted message");
  const observedSignals: boolean[] = [];
  const fetcher = server(f, release(2), {
      assetHook: async (signal) => {
        f.receive({ ...template, sender: createUuidV7(), id: createUuidV7() });
        await Promise.resolve();
        observedSignals.push(signal?.aborted === true);
      },
    }),
    outcomes: string[] = [];
  await fetchOfflineRituals(
    f.runtime,
    [{ ritualId: R, registration: f.registration }],
    {
      fetcher,
      signal: new AbortController().signal,
      onOutcome: (_id, o) => {
        outcomes.push(o);
      },
    },
  );
  expect(observedSignals).toEqual([true]);
  expect(outcomes).toEqual(["unavailable"]);
  expect(versions(fetcher)).toEqual([3]);
  expect(assetCount(fetcher)).toBe(1);
  expect(await f.db.bundles.count()).toBe(0);
});
it("purges held2 and broadcasts a check denial without fetching assets", async () => {
  const f = await setup("reader-v2"),
    data = release(2);
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data),
    }),
  ).toBe(true);
  const changed = vi.spyOn(f.coordinator, "changed"),
    fetcher = server(f, data, { denied: true });
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, { fetcher }),
  ).toBe(true);
  expect(changed).toHaveBeenCalledOnce();
  expect(assetCount(fetcher)).toBe(0);
  expect(await f.db.bundles.count()).toBe(0);
  expect(await f.db.assets.count()).toBe(0);
});
function ordered(value: unknown): unknown {
  if (value === undefined) return { undefined: true };
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(ordered);
  return Reflect.ownKeys(value).map((k) => [
    String(k),
    k === "requestId" ? "generated-request-id" : ordered(Reflect.get(value, k)),
  ]);
}
it("preserves complete installed and renewed V1 rows for legacy and permission2 grants", async () => {
  const seed = await setup(),
    data = release(1);
  async function collect(legacy: boolean) {
    const f = await setup("current", seed.account),
      fetcher = server(f, data, { legacy });
    const accept = vi.spyOn(f.repository, "acceptPermission");
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, { fetcher }),
    ).toBe(true);
    async function snapshot() {
      const assets = (await f.db.assets.toArray()).map(
        ({ blob, ...meta }) => meta,
      );
      return ordered({
        authorization: await f.db.authorizations.get([A, R]),
        check: await f.db.checks.get([A, R]),
        bundle: await f.db.bundles.get([A, R]),
        assets,
      });
    }
    const initial = await snapshot();
    f.clock.now += 1000;
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, { fetcher }),
    ).toBe(true);
    expect(versions(fetcher)).toEqual(legacy ? [3, 1, 4, 2] : [3, 4]);
    expect(
      accept.mock.calls.map(([, permission]) =>
        Reflect.get(permission, "version"),
      ),
    ).toEqual(legacy ? [1, 1] : [2, 2]);
    const check = await f.db.checks.get([A, R]);
    expect(check).not.toHaveProperty("outputFormatVersion");
    return { initial, renewed: await snapshot() };
  }
  expect(await collect(false)).toEqual(await collect(true));
});

it("bulk fetching without an active account never starts permission requests", async () => {
  const f = await setup();
  await f.coordinator.signOut();
  expect(f.coordinator.state.account).toBeNull();
  const fetcher = server(f, release(1));
  for (const aborted of [false, true]) {
    const controller = new AbortController();
    if (aborted) controller.abort();
    const outcomes: string[] = [];
    await fetchOfflineRituals(
      f.runtime,
      [{ ritualId: R, registration: f.registration }],
      {
        fetcher,
        signal: controller.signal,
        onOutcome: (_id, value) => {
          outcomes.push(value);
        },
      },
    );
    expect(outcomes).toEqual(aborted ? [] : ["interrupted"]);
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(await f.db.checks.count()).toBe(0);
});

it("broadcasts an accepted2 delivery before its first asset request", async () => {
  const f = await setup("reader-v2"),
    fetcher = server(f, release(2));
  const changed = vi.spyOn(f.coordinator, "changed");
  await expect(
    refreshOfflineRitual(f.runtime, f.registration, R, { fetcher }),
  ).resolves.toBe(true);
  const firstAsset = fetcher.mock.calls.findIndex(([path]) =>
    String(path).includes("/assets/"),
  );
  expect(firstAsset).toBeGreaterThan(0);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(changed.mock.invocationCallOrder[0]).toBeLessThan(
    fetcher.mock.invocationCallOrder[firstAsset],
  );
});

/** Same MIME/size, different digest; metadata still describes the authentic bytes. */
async function corruptStoredAssets(f: Fixture) {
  for (const row of await f.db.assets.toArray())
    await f.db.assets.put({
      ...row,
      blob: new Blob(["X".repeat(row.bytes)], { type: row.mime }),
    });
}
async function storedAssetDigests(f: Fixture) {
  return Promise.all(
    (await f.db.assets.toArray())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(async ({ blob, ...row }) => ({
        ...row,
        actualSha256: createHash("sha256")
          .update(new Uint8Array(await blob.arrayBuffer()))
          .digest("hex"),
      })),
  );
}
function twoAssetRelease(data: Release): Release {
  const content = JSON.parse(data.manifest.renderedJson);
  const second = {
    ...data.manifest.assets[0],
    key: createUuidV7(),
    reference: "/synthetic-second.svg",
    sha256: hash(SECOND_REPAIR_SVG),
    bytes: new TextEncoder().encode(SECOND_REPAIR_SVG).byteLength,
  };
  content.children.push({ type: "img", src: second.reference });
  const renderedJson = JSON.stringify(content);
  const manifest = {
    ...data.manifest,
    renderedJson,
    descriptor: {
      ...data.manifest.descriptor,
      contentSha256: hash(renderedJson),
    },
    assets: [...data.manifest.assets, second],
    occurrences: [
      ...data.manifest.occurrences,
      {
        path: [content.children.length - 1],
        src: second.reference,
        displayFragment: "",
        assetKey: second.key,
      },
    ],
  } as Release["manifest"];
  const manifestJson = JSON.stringify(manifest);
  return { manifest, manifestJson, manifestSha256: hash(manifestJson) };
}
function deferredRepair() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function bundlePayload(row: StoredBundleAnyV | undefined) {
  if (!row) throw Error("Missing positively installed cache");
  const {
    authorization: _authorization,
    routeAliases: _aliases,
    ...payload
  } = row;
  return payload;
}

it.each([1, 2] as const)(
  "replaces corrupt equal-identity format %s only for explicit account-bound intent",
  async (profile) => {
    const f = await setup(profile === 2 ? "reader-v2" : "current"),
      data = twoAssetRelease(release(profile));
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher: server(f, data),
        routeAlias: "507f1f77bcf86cd799439011",
      }),
    ).toBe(true);
    const authentic = await storedAssetDigests(f);
    await corruptStoredAssets(f);
    const corrupt = await storedAssetDigests(f),
      before = await f.db.bundles.get([A, R]);
    expect(corrupt).toHaveLength(2);
    expect(corrupt.every((row) => row.actualSha256 !== row.sha256)).toBe(true);
    const ordinary = server(f, data),
      status = report();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher: ordinary,
        report: status,
      }),
    ).toBe(true);
    expect(versions(ordinary)).toEqual([4]);
    expect(assetCount(ordinary)).toBe(0);
    expect(status.outcome).toBe("current");
    expect(await storedAssetDigests(f)).toEqual(corrupt);
    const changed = vi.spyOn(f.coordinator, "changed");
    let broadcastsAtFirstAsset: number | undefined;
    const repair = server(f, data, {
      assetHook: async () => {
        broadcastsAtFirstAsset ??= changed.mock.calls.length;
      },
    });
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher: repair,
        replaceFor: f.account,
        report: status,
      }),
    ).toBe(true);
    expect(versions(repair)).toEqual([3]);
    expect(assetCount(repair)).toBe(2);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(broadcastsAtFirstAsset).toBe(1);
    expect(status.outcome).toBe("downloaded");
    expect(
      (await storedAssetDigests(f)).every(
        (row) => row.actualSha256 === row.sha256,
      ),
    ).toBe(true);
    const after = await f.db.bundles.get([A, R]);
    expect(bundlePayload(after)).toEqual(bundlePayload(before));
    expect(after?.routeAliases).toEqual(before?.routeAliases);
    expect(await storedAssetDigests(f)).toEqual(authentic);
    expect((await f.db.checks.get([A, R]))?.outputFormatVersion).toBe(
      profile === 2 ? "2" : undefined,
    );
  },
);

it.each(["owner", "epoch"] as const)(
  "downgrades a replace pin for a different %s to the ordinary check",
  async (field) => {
    const f = await setup("reader-v2"),
      data = release(2);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data),
    });
    await corruptStoredAssets(f);
    const before = await storedAssetDigests(f),
      fetcher = server(f, data),
      state = report();
    const replaceFor = {
      ...f.account,
      ...(field === "owner"
        ? { ownerId: createUuidV7() }
        : { epoch: createUuidV7() }),
    };
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher,
        replaceFor,
        report: state,
      }),
    ).toBe(true);
    expect(versions(fetcher)).toEqual([4]);
    expect(assetCount(fetcher)).toBe(0);
    expect(state.outcome).toBe("current");
    expect(await storedAssetDigests(f)).toEqual(before);
  },
);

it("snapshots the replace pin before the first await", async () => {
  const f = await setup("reader-v2"),
    data = release(2);
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, data),
  });
  await corruptStoredAssets(f);
  const replaceFor = { ...f.account },
    fetcher = server(f, data),
    state = report();
  const options = { replaceFor, fetcher, report: state };
  const pending = refreshOfflineRitual(f.runtime, f.registration, R, options);
  replaceFor.epoch = createUuidV7();
  options.replaceFor = { ownerId: createUuidV7(), epoch: createUuidV7() };
  expect(await pending).toBe(true);
  expect(versions(fetcher)).toEqual([3]);
  expect(state.outcome).toBe("downloaded");
});

it("retains the exact bounded legacy fallback during explicit same-ID replacement", async () => {
  const f = await setup("current"),
    data = release(1);
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, data),
  });
  await corruptStoredAssets(f);
  const fetcher = server(f, data, { legacy: true }),
    state = report();
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      replaceFor: f.account,
      report: state,
    }),
  ).toBe(true);
  expect(versions(fetcher)).toEqual([3, 1]);
  expect(state.outcome).toBe("downloaded");
  expect(
    (await storedAssetDigests(f)).every(
      (row) => row.actualSha256 === row.sha256,
    ),
  ).toBe(true);
});

it("never replaces a held corrupt format-1 copy with unoffered format 2", async () => {
  const f = await setup("current");
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, release(1)),
  });
  await corruptStoredAssets(f);
  f.clock.now += 1000;
  // Observe the clock through the legitimate read gate before snapshotting;
  // an invalid delivery must still not renew the grant or bundle deadline.
  await f.repository.readSupportedBundle(f.account, R);
  const before = await f.db.bundles.get([A, R]),
    auth = await f.db.authorizations.get([A, R]),
    assets = await storedAssetDigests(f);
  const fetcher = server(f, release(2)),
    state = report();
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher,
      replaceFor: f.account,
      report: state,
    }),
  ).toBe(false);
  expect(versions(fetcher)).toEqual([3]);
  expect(assetCount(fetcher)).toBe(0);
  expect(state.outcome).toBe("unavailable");
  expect(await f.db.bundles.get([A, R])).toEqual(before);
  expect(await f.db.authorizations.get([A, R])).toEqual(auth);
  expect(await storedAssetDigests(f)).toEqual(assets);
  const check = await f.db.checks.get([A, R]);
  expect(check).toBeDefined();
  expect(check).not.toHaveProperty("acceptedLeaseId");
  expect(check).not.toHaveProperty("bundleId");
});

it.each(["bad-hash", "second-500", "changed", "superseded"] as const)(
  "keeps corrupt bytes atomically after accepted repair fails: %s",
  async (fault) => {
    const f = await setup("reader-v2"),
      data = twoAssetRelease(release(2));
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data),
    });
    await corruptStoredAssets(f);
    const originalAssets = await storedAssetDigests(f),
      before = await f.db.bundles.get([A, R]);
    f.clock.now += 1000;
    let hookCalls = 0,
      acceptedBundle: typeof before,
      acceptedRequest: string | undefined,
      competitorOutcome: string | undefined,
      foreignAborted = false;
    const fetcher = server(f, data, {
        ...(fault === "bad-hash" || fault === "second-500"
          ? { assetFailure: fault }
          : {}),
        assetHook: async (signal) => {
          if (++hookCalls !== 1) return;
          acceptedBundle = await f.db.bundles.get([A, R]);
          acceptedRequest = (await f.db.checks.get([A, R]))?.requestId;
          if (fault === "changed") {
            const template = f.posts.at(-1);
            if (!template || typeof template !== "object")
              throw Error("Missing actual changed broadcast");
            f.receive({
              ...template,
              sender: createUuidV7(),
              id: createUuidV7(),
            });
            foreignAborted = signal?.aborted === true;
          }
          if (fault === "superseded") {
            // A peer can commit its identical binding before its broadcast
            // arrives. All other predicates match: requestId must fence it.
            const competing = await f.repository.beginCheck(f.account, R);
            competitorOutcome = await f.repository.acceptPermission(
              competing,
              {
                requestId: competing.requestId,
                ownerId: A,
                ritualId: R,
                kind: "granted",
                grant: {
                  version: 1,
                  leaseId: L,
                  ownerId: A,
                  ritualId: R,
                  checkedAtMs: f.clock.now,
                  respondedAtMs: f.clock.now,
                  expiresAtMs: f.clock.now + WINDOW,
                  sourceEdit: false,
                },
              },
              {
                bundleId: data.manifest.bundleId,
                manifestSha256: data.manifestSha256,
                outputFormatVersion: "2",
              },
            );
          }
        },
      }),
      state = report(),
      onInterrupted = vi.fn();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher,
        replaceFor: f.account,
        report: state,
        onInterrupted,
      }),
    ).toBe(false);
    expect(state.outcome).toBe("unavailable");
    expect(assetCount(fetcher)).toBe(
      fault === "second-500" || fault === "superseded" ? 2 : 1,
    );
    expect(hookCalls).toBe(assetCount(fetcher));
    if (fault === "changed") expect(foreignAborted).toBe(true);
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(await storedAssetDigests(f)).toEqual(originalAssets);
    const after = await f.db.bundles.get([A, R]);
    expect(bundlePayload(after)).toEqual(bundlePayload(before));
    expect(after?.authorization).toEqual(acceptedBundle?.authorization);
    expect(after?.authorization.localDeadlineMs).toBe(START + 1000 + WINDOW);
    const check = await f.db.checks.get([A, R]);
    if (fault === "superseded") {
      expect(competitorOutcome).toBe("accepted");
      expect(check?.requestId).not.toBe(acceptedRequest);
      expect(check).toMatchObject({
        bundleId: data.manifest.bundleId,
        manifestSha256: data.manifestSha256,
        outputFormatVersion: "2",
      });
    } else
      expect(check).toMatchObject({
        requestId: acceptedRequest,
        bundleId: data.manifest.bundleId,
        manifestSha256: data.manifestSha256,
        outputFormatVersion: "2",
      });
    if (fault === "changed")
      await vi.waitFor(() => expect(f.coordinator.state.phase).toBe("ready"));
    const ordinary = server(f, data);
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher: ordinary,
        report: state,
      }),
    ).toBe(true);
    expect(versions(ordinary)).toEqual([4]);
    expect(assetCount(ordinary)).toBe(0);
    expect(state.outcome).toBe("current");
    expect(await storedAssetDigests(f)).toEqual(originalAssets);
  },
);

it.each(["owner", "epoch"] as const)(
  "does not resurrect a replaced %s cache after repair asset I/O",
  async (change) => {
    const f = await setup("reader-v2"),
      data = release(2);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data),
    });
    await corruptStoredAssets(f);
    const fetcher = server(f, data, {
        assetHook: async () => {
          if (change === "epoch") await f.coordinator.signOut();
          await f.coordinator.activateVerifiedAccount(
            change === "epoch" ? A : R2,
          );
        },
      }),
      state = report(),
      onInterrupted = vi.fn();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher,
        replaceFor: f.account,
        report: state,
        onInterrupted,
      }),
    ).toBe(false);
    expect(state.outcome).toBe("unavailable");
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(await f.db.bundles.count()).toBe(0);
    expect(await f.db.assets.count()).toBe(0);
    expect(f.coordinator.state.account?.ownerId).toBe(
      change === "epoch" ? A : R2,
    );
    expect(f.coordinator.state.account?.epoch).not.toBe(f.account.epoch);
  },
);

it("lets the latest interleaved same-ID replacement win without purging either observed copy", async () => {
  const f = await setup("reader-v2"),
    data = release(2);
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, data),
  });
  await corruptStoredAssets(f);
  const entered = deferredRepair(),
    resume = deferredRepair(),
    firstState = report(),
    secondState = report();
  const first = refreshOfflineRitual(f.runtime, f.registration, R, {
    replaceFor: f.account,
    report: firstState,
    fetcher: server(f, data, {
      assetHook: async () => {
        entered.resolve();
        await resume.promise;
      },
    }),
  });
  await entered.promise;
  try {
    expect((await f.db.bundles.get([A, R]))?.bundleId).toBe(
      data.manifest.bundleId,
    );
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        replaceFor: f.account,
        report: secondState,
        fetcher: server(f, data),
      }),
    ).toBe(true);
    expect(secondState.outcome).toBe("downloaded");
    expect((await f.db.bundles.get([A, R]))?.bundleId).toBe(
      data.manifest.bundleId,
    );
  } finally {
    resume.resolve();
  }
  expect(await first).toBe(false);
  expect(firstState.outcome).toBe("unavailable");
  expect(
    (await storedAssetDigests(f)).every(
      (row) => row.actualSha256 === row.sha256,
    ),
  ).toBe(true);
});

it.each([false, true])(
  "keeps denial/unavailable authority during replace (denied: %s)",
  async (denied) => {
    const f = await setup("reader-v2"),
      data = release(2);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data),
    });
    await corruptStoredAssets(f);
    const before = await f.db.bundles.get([A, R]),
      original = await storedAssetDigests(f);
    f.clock.now += 1000;
    const changed = vi.spyOn(f.coordinator, "changed"),
      fetcher = server(f, data, { denied, unavailable: !denied }),
      state = report();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        replaceFor: f.account,
        fetcher,
        report: state,
      }),
    ).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
    expect(assetCount(fetcher)).toBe(0);
    expect(state.outcome).toBe(denied ? "denied" : "unavailable");
    if (denied) {
      expect(await f.db.bundles.count()).toBe(0);
      expect(await f.db.assets.count()).toBe(0);
    } else {
      expect(
        (await f.db.bundles.get([A, R]))?.authorization.localDeadlineMs,
      ).toBe(before?.authorization.localDeadlineMs);
      expect(await storedAssetDigests(f)).toEqual(original);
    }
  },
);

it.each([1, 2] as const)(
  "pauses a source-purpose manifest before replacement for profile %s",
  async (profile) => {
    const f = await setup(profile === 2 ? "reader-v2" : "current"),
      data = release(profile);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data, { sourceEdit: true }),
    });
    await corruptStoredAssets(f);
    f.clock.now += 1000;
    await f.repository.readSupportedBundle(f.account, R);
    const before = await f.db.bundles.get([A, R]),
      original = await storedAssetDigests(f),
      authorization = await f.db.authorizations.get([A, R]);
    const manifest = {
      ...data.manifest,
      assets: data.manifest.assets.map((row) => ({
        ...row,
        purpose: "source",
      })),
    };
    const manifestJson = JSON.stringify(manifest);
    // Deliberately untrusted wire DTO; actual production parser must reject it.
    const bad = {
      manifest,
      manifestJson,
      manifestSha256: hash(manifestJson),
    } as unknown as Release;
    const fetcher = server(f, bad, { sourceEdit: true }),
      state = report();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        replaceFor: f.account,
        fetcher,
        report: state,
      }),
    ).toBe(false);
    expect(state.outcome).toBe("unavailable");
    expect(assetCount(fetcher)).toBe(0);
    expect(await f.db.bundles.get([A, R])).toEqual(before);
    expect(await storedAssetDigests(f)).toEqual(original);
    expect(await f.db.authorizations.get([A, R])).toEqual(authorization);
    const check = await f.db.checks.get([A, R]);
    expect(check).toBeDefined();
    expect(check).not.toHaveProperty("acceptedLeaseId");
    expect(check).not.toHaveProperty("bundleId");
  },
);

async function bindProtectedRepairSource(f: Fixture, data: Release) {
  const pending = await f.repository.beginCheck(f.account, R);
  const revision = L,
    parentVersion = 4;
  const reply = {
    requestId: pending.requestId,
    ownerId: A,
    ritualId: R,
    kind: "granted" as const,
    editor: { currentRevisionId: revision, parentVersion },
    grant: {
      version: 1 as const,
      leaseId: createUuidV7(),
      ownerId: A,
      ritualId: R,
      checkedAtMs: f.clock.now,
      respondedAtMs: f.clock.now,
      expiresAtMs: f.clock.now + WINDOW,
      sourceEdit: true,
    },
  };
  expect(
    await f.repository.acceptPermission(
      pending,
      reply,
      {
        bundleId: data.manifest.bundleId,
        manifestSha256: data.manifestSha256,
        outputFormatVersion: "2",
      },
      { revisionId: revision, parentVersion },
    ),
  ).toBe("accepted");
  return pending;
}
async function seedProtectedRepairWork(f: Fixture, data: Release) {
  const pending = await bindProtectedRepairSource(f, data);
  const revision = L,
    parentVersion = 4;
  const source = {
    ownerId: A,
    ritualId: R,
    revisionId: revision,
    parentVersion,
    title: "Synthetic editor source",
    source: "\uFEFFSynthetic exact source e\u0301 שלום\r\n",
  };
  expect(await f.repository.installSource(pending, source)).toBe(true);
  expect(await f.repository.readSource(f.account, R, revision)).toEqual(source);
  const draft = {
    ownerId: A,
    ritualId: R,
    id: createUuidV7(),
    source: source.source + "unfinished",
    savedSource: source.source,
    expectedRevisionId: revision,
    expectedVersion: parentVersion,
    updatedAtMs: f.clock.now,
  };
  await f.repository.preserveDraft(draft, null);
  expect(await f.repository.exportDraft(f.account, R, draft.id)).toMatchObject(
    draft,
  );
  const operationId = createUuidV7();
  await f.repository.enqueueSave(f.account, {
    version: 2,
    kind: "save",
    operationId,
    expectedActorId: A,
    ritualId: R,
    expectedRevisionId: revision,
    expectedVersion: parentVersion,
    source: draft.source,
  });
  return { source, draft, operationId };
}
async function protectedRepairRows(f: Fixture) {
  return {
    sources: await f.db.sources.toArray(),
    drafts: await f.db.drafts.toArray(),
    outbox: await f.db.outbox.toArray(),
  };
}

it.each([false, true])(
  "preserves real editor source, drafts, queued writes and opaque recovery across replacement (failure: %s)",
  async (failure) => {
    const f = await setup("reader-v2"),
      data = twoAssetRelease(release(2));
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data, { sourceEdit: true }),
    });
    const work = await seedProtectedRepairWork(f, data),
      before = await protectedRepairRows(f),
      held = deferredRepair();
    const persist = vi.fn(() => held.promise);
    f.recovery.add({ persist });
    await Promise.resolve();
    expect(before.sources).toHaveLength(1);
    expect(before.drafts).toHaveLength(1);
    expect(before.outbox).toHaveLength(1);
    expect(f.recovery.state).toEqual({ pending: 1, saving: 1, failed: 0 });
    try {
      await corruptStoredAssets(f);
      const corrupt = await storedAssetDigests(f),
        state = report();
      const fetcher = server(f, data, {
        sourceEdit: true,
        ...(failure ? { assetFailure: "second-500" as const } : {}),
      });
      expect(
        await refreshOfflineRitual(f.runtime, f.registration, R, {
          replaceFor: f.account,
          fetcher,
          report: state,
        }),
      ).toBe(!failure);
      expect(state.outcome).toBe(failure ? "unavailable" : "downloaded");
      expect(await protectedRepairRows(f)).toEqual(before);
      // Read grants do not renew the separate source-snapshot binding, on
      // either ordinary checks or replacements. Bytes survive behind that gate.
      expect(await f.repository.readSource(f.account, R, L)).toBeNull();
      await bindProtectedRepairSource(f, data);
      expect(await f.repository.readSource(f.account, R, L)).toEqual(
        work.source,
      );
      expect(
        await f.repository.exportDraft(f.account, R, work.draft.id),
      ).toMatchObject(work.draft);
      expect(f.recovery.state).toEqual({ pending: 1, saving: 1, failed: 0 });
      expect(persist).toHaveBeenCalledOnce();
      if (failure) expect(await storedAssetDigests(f)).toEqual(corrupt);
      else
        expect(
          (await storedAssetDigests(f)).every(
            (row) => row.actualSha256 === row.sha256,
          ),
        ).toBe(true);
    } finally {
      held.resolve();
      await f.recovery.retry();
    }
    expect(f.recovery.state.pending).toBe(0);
  },
);

it.each([false, true])(
  "keeps authentication-required write renewal as an ordinary grant side effect (replace: %s)",
  async (replace) => {
    const f = await setup("reader-v2"),
      data = release(2);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data, { sourceEdit: true }),
    });
    const { operationId } = await seedProtectedRepairWork(f, data);
    await f.db.outbox.update([A, operationId], {
      status: "authentication-required",
    });
    const before = (await f.db.outbox.get([A, operationId]))!,
      fetcher = server(f, data, { sourceEdit: true });
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        fetcher,
        ...(replace ? { replaceFor: f.account } : {}),
      }),
    ).toBe(true);
    expect(versions(fetcher)).toEqual([replace ? 3 : 4]);
    expect(await f.repository.readSource(f.account, R, L)).toBeNull();
    expect(await f.db.outbox.get([A, operationId])).toEqual({
      ...before,
      status: "queued",
    });
  },
);

it.each([false, true])(
  "retains normal source-rights downgrade cleanup (replace: %s)",
  async (replace) => {
    const f = await setup("reader-v2"),
      data = release(2);
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      fetcher: server(f, data, { sourceEdit: true }),
    });
    await seedProtectedRepairWork(f, data);
    const before = await protectedRepairRows(f),
      fetcher = server(f, data),
      state = report();
    expect(
      await refreshOfflineRitual(f.runtime, f.registration, R, {
        ...(replace ? { replaceFor: f.account } : {}),
        fetcher,
        report: state,
      }),
    ).toBe(true);
    expect(versions(fetcher)).toEqual([replace ? 3 : 4]);
    expect(state.outcome).toBe(replace ? "downloaded" : "current");
    expect(await f.db.sources.count()).toBe(0);
    expect(await f.db.drafts.toArray()).toEqual(before.drafts);
    expect(await f.db.outbox.toArray()).toEqual(before.outbox);
    expect(
      await f.repository.exportDraft(f.account, R, before.drafts[0].id),
    ).toBeNull();
  },
);

it("keeps bulk fetch and recheck on the light path after explicit replacement was available", async () => {
  const f = await setup("reader-v2"),
    data = release(2);
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, data),
  });
  await corruptStoredAssets(f);
  const before = await storedAssetDigests(f),
    bulk = server(f, data);
  await fetchOfflineRituals(
    f.runtime,
    [{ ritualId: R, registration: f.registration }],
    { fetcher: bulk, signal: new AbortController().signal },
  );
  expect(versions(bulk)).toEqual([4]);
  expect(assetCount(bulk)).toBe(0);
  const check = server(f, data);
  expect(
    await recheckOfflineRitual(f.runtime, f.registration, R, {
      fetcher: check,
      now: () => f.clock.now + WINDOW,
    }),
  ).toBe("granted");
  expect(versions(check)).toEqual([4]);
  expect(assetCount(check)).toBe(0);
  expect(await storedAssetDigests(f)).toEqual(before);
});

it("reports exactly one pre-acceptance interruption of explicit replacement", async () => {
  const f = await setup("reader-v2"),
    data = release(2);
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, data),
  });
  await corruptStoredAssets(f);
  const before = await f.db.bundles.get([A, R]),
    authorization = await f.db.authorizations.get([A, R]),
    assets = await storedAssetDigests(f);
  const entered = deferredRepair(),
    resume = deferredRepair(),
    base = server(f, data),
    state = report(),
    onInterrupted = vi.fn();
  const fetcher: typeof fetch = async (input, init) => {
    const response = await base(input, init);
    entered.resolve();
    await resume.promise;
    return response;
  };
  const pending = refreshOfflineRitual(f.runtime, f.registration, R, {
    replaceFor: f.account,
    fetcher,
    report: state,
    onInterrupted,
  });
  await entered.promise;
  try {
    const template = f.posts.at(-1);
    if (!template || typeof template !== "object")
      throw Error("Missing actual peer message shape");
    f.receive({ ...template, sender: createUuidV7(), id: createUuidV7() });
  } finally {
    resume.resolve();
  }
  expect(await pending).toBe(false);
  expect(state.outcome).toBe("interrupted");
  expect(onInterrupted).toHaveBeenCalledOnce();
  expect(versions(base)).toEqual([3]);
  expect(assetCount(base)).toBe(0);
  expect(await f.db.bundles.get([A, R])).toEqual(before);
  expect(await f.db.authorizations.get([A, R])).toEqual(authorization);
  expect(await storedAssetDigests(f)).toEqual(assets);
});

it("keeps a format-1 corrupt copy closed when fresh bytes fail their hash", async () => {
  const f = await setup("current"),
    data = release(1);
  await refreshOfflineRitual(f.runtime, f.registration, R, {
    fetcher: server(f, data),
  });
  await corruptStoredAssets(f);
  const before = await storedAssetDigests(f),
    fetcher = server(f, data, { assetFailure: "bad-hash" }),
    state = report(),
    onInterrupted = vi.fn();
  expect(
    await refreshOfflineRitual(f.runtime, f.registration, R, {
      replaceFor: f.account,
      fetcher,
      report: state,
      onInterrupted,
    }),
  ).toBe(false);
  expect(versions(fetcher)).toEqual([3]);
  expect(assetCount(fetcher)).toBe(1);
  expect(state.outcome).toBe("unavailable");
  expect(onInterrupted).not.toHaveBeenCalled();
  expect(await storedAssetDigests(f)).toEqual(before);
});
