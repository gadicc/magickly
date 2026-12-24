// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { ritualBrowserAdaptersV2Fixture } from "../../tests/fixtures/ritualBrowserAdaptersV2";
import { upgradeAdmissionDelivery } from "../../tests/fixtures/ritualUpgradeAdmissionV2";
import LocaleProvider from "../i18n/LocaleProvider";
import { createUuidV7 } from "../lib/ids";
import { messages as english } from "../locales/en/messages.js";
import { LockedRecoveryQueue } from "../offline/recovery";
import { OfflineRitualRepository } from "../offline/repository";
import { RitualOfflineDatabase } from "../offline/storage";
import DocContext from "./context";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import { createRitualBrowserAdaptersV2 } from "./ritualBrowserAdaptersV2";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import { getRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import * as printClient from "./ritualPrintV2Client";
import { printRitualPugV2 } from "./ritualPugV2";
import type { RitualRecoveryDownloadsV2 } from "./ritualRecoveryDownloadsV2";
import type { RitualSourceHostWriterV2 } from "./ritualSourceHostV2Contract";
import * as parseClient from "./ritualSourceV2Client";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { readRitualUpgradeOperationV2 } from "./ritualUpgradeOperationV2";
import {
  StaleSemanticDraftError,
  UnsupportedSemanticPublicationError,
} from "./semanticDraftStore";
import {
  createSemanticDraftV2Store,
  SEMANTIC_DRAFT_V2_NAMESPACE,
} from "./semanticDraftV2";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";
import { SQL_V4_WRITE_HEADER } from "./sqlWriteTransportV4";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh() {} }),
  useServerInsertedHTML: () => {},
}));
const retained = readRitualUpgradeOperationV2(
  historic.pending,
  historic.pending.ownerId,
  historic.pending.ritualId,
)!;
const resources: Pick<
  ReturnType<typeof ritualBrowserAdaptersV2Fixture>,
  "names" | "operations"
>[] = [];
const writers: RitualSourceHostWriterV2[] = [];
const rawConnections: Dexie[] = [];
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const writer of writers.splice(0)) await writer.dispose();
  for (const raw of rawConnections.splice(0)) raw.close();
  for (const f of resources.splice(0)) {
    f.operations.close();
    for (const name of Object.values(f.names)) {
      await Dexie.delete(name);
      expect(await Dexie.exists(name)).toBe(false);
    }
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function fixture(fetcher: typeof fetch = vi.fn()) {
  const delivery = upgradeAdmissionDelivery();
  let authorized = true;
  const scope = {
    ownerId: delivery.permission.ownerId,
    ritualId: delivery.permission.ritualId,
    generation: "synthetic-load",
  };
  const f = ritualBrowserAdaptersV2Fixture(
    createUuidV7(),
    scope,
    () => authorized,
    fetcher,
  );
  const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
  const downloads = {
    download: vi.fn<RitualRecoveryDownloadsV2["download"]>(() => true),
    invalidate: vi.fn(),
  };
  const host = () =>
    f.adapters.normalHost(delivery, () => {}, recovery, downloads);
  const draft: SemanticDraftV2 = {
    ownerId: scope.ownerId,
    ritualId: scope.ritualId,
    baseRevisionId: delivery.source.revisionId,
    baseVersion: delivery.source.parentVersion,
    title: delivery.source.title!,
    documentJson: delivery.source.source,
    sourceBuffer: printRitualPugV2(
      parseRitualSemanticV2Json(delivery.source.source)!,
    ),
    sourceDialect: "pug-v2",
    sourceDirty: false,
    sourceConflict: false,
    sourceIdentities: [],
    pending: null,
    updatedAt: 1,
  };
  const publication = {
    version: 1 as const,
    operationId: createUuidV7(),
    expectedActorId: scope.ownerId,
    ritualId: scope.ritualId,
    expectedRevisionId: delivery.source.revisionId,
    expectedVersion: delivery.source.parentVersion,
  };
  const result = {
    ...f,
    recovery,
    downloads,
    scope,
    delivery,
    draft,
    publication,
    host,
    retire() {
      authorized = false;
    },
  };
  resources.push(result);
  return result;
}
function raw(f: ReturnType<typeof fixture>) {
  const database = new Dexie(f.names.v2);
  database.version(3).stores({
    drafts: "[ownerId+ritualId]",
    publications: "[expectedActorId+ritualId]",
    confirmations: "[expectedActorId+ritualId]",
  });
  rawConnections.push(database);
  return database;
}
function own(writer: RitualSourceHostWriterV2) {
  writers.push(writer);
  return writer;
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

it("constructs production and namespaced bundles/guarded elements without opening storage, locks or workers", () => {
  const open = vi.spyOn(indexedDB, "open"),
    Worker = vi.fn();
  vi.stubGlobal("Worker", Worker);
  const f = fixture(),
    production = createRitualBrowserAdaptersV2(f.scope, () => false);
  expect(f.host()).not.toBeNull();
  expect(
    production.normalHost(f.delivery, () => {}, f.recovery, f.downloads),
  ).toBeNull();
  const lockRequest = vi.fn();
  vi.stubGlobal("navigator", { locks: { request: lockRequest } });
  const enabled = createRitualBrowserAdaptersV2(f.scope, () => true);
  const element = enabled.normalHost(
    f.delivery,
    () => {},
    f.recovery,
    f.downloads,
  );
  expect(element).not.toBeNull();
  expect(element!.props.admit).toBeTypeOf("function");
  expect(lockRequest).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  expect(Worker).not.toHaveBeenCalled();
});
it("imports the production entry without opening storage or browser resources", async () => {
  const open = vi.spyOn(indexedDB, "open"),
    Worker = vi.fn(),
    request = vi.fn();
  vi.stubGlobal("Worker", Worker);
  vi.stubGlobal("navigator", { locks: { request } });
  vi.resetModules();
  await import("./ritualBrowserAdaptersV2");
  expect(open).not.toHaveBeenCalled();
  expect(Worker).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});
it("derives paired coordinator/host writer identity from the real suffixed draft namespace", async () => {
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        _name: unknown,
        _options: unknown,
        callback: (lock: object | null) => Promise<void>,
      ) => callback({}),
    },
  });
  const f = fixture(),
    host = f.host()!;
  expect(host.props.ports.store.namespace).toBe(
    f.adapters.upgrade.locals.namespace,
  );
  expect(host.props.ports.store.namespace).toBe(f.names.v2);
  const key = ritualEditorWriterNameV2(
    f.names.v2,
    f.scope.ownerId,
    f.scope.ritualId,
  );
  expect(key).not.toContain(f.names.upgrade);
  const writer = own(f.adapters.upgrade.createWriter(key));
  expect(await writer.ready).toBe("writer");
  const other = own(host.props.ports.createWriter(key));
  expect(await other.ready).toBe("occupied");
  await writer.dispose();
  const successor = own(host.props.ports.createWriter(key));
  expect(await successor.ready).toBe("writer");
});
it("drains an accepted real IDB job before releasing its writer", async () => {
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        _name: unknown,
        _options: unknown,
        callback: (lock: object | null) => Promise<void>,
      ) => callback({}),
    },
  });
  const f = fixture(),
    gate = deferred(),
    entered = deferred();
  const writer = own(
    f.adapters.upgrade.createWriter(
      ritualEditorWriterNameV2(f.names.v2, f.scope.ownerId, f.scope.ritualId),
    ),
  );
  await writer.ready;
  const job = writer.run(async () => {
    entered.resolve();
    await gate.promise;
    await f.v2.saveSemanticDraft(f.draft);
  });
  await entered.promise;
  let released = false;
  const closing = writer.dispose().then(() => {
    released = true;
  });
  await Promise.resolve();
  expect(released).toBe(false);
  gate.resolve();
  await job;
  await closing;
  expect(
    await f.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(f.draft);
});
it("binds the exact saved base, mandatory admission and load/revision identity", async () => {
  const f = fixture(),
    host = f.host()!;
  expect(host.props.generation).toBe(
    `${f.scope.generation}:${f.delivery.source.revisionId}`,
  );
  expect(host.props.base.documentJson).toBe(f.delivery.source.source);
  expect(host.props.admit).toBeTypeOf("function");
  const database = new Dexie(f.names.upgrade);
  database.version(1).stores({ operations: "[ownerId+ritualId]" });
  rawConnections.push(database);
  await database.table("operations").put(historic.pending);
  expect(
    await host.props.admit!({ kind: "fresh", base: host.props.base }),
  ).toBe(false);
  expect(
    (
      (await f.operations.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("pending");
});
it.each(["ownerId", "ritualId"] as const)(
  "rejects an internally consistent foreign %s without local I/O",
  (field) => {
    const f = fixture(),
      value = createUuidV7(),
      delivery = f.delivery;
    const foreign = {
      ...delivery,
      permission: {
        ...delivery.permission,
        [field]: value,
        grant: { ...delivery.permission.grant, [field]: value },
      },
    };
    const open = vi.spyOn(indexedDB, "open");
    expect(
      f.adapters.normalHost(foreign, () => {}, f.recovery, f.downloads),
    ).toBeNull();
    expect(open).not.toHaveBeenCalled();
  },
);
it("fails closed after retirement while allowing accepted local persistence to finish", async () => {
  const f = fixture(),
    host = f.host()!,
    open = vi.spyOn(indexedDB, "open"),
    make = vi.fn();
  vi.stubGlobal("Worker", make);
  f.retire();
  expect(f.host()).toBeNull();
  await expect(
    host.props.ports.store.load(f.scope.ownerId, f.scope.ritualId),
  ).rejects.toThrow("Retired");
  expect(
    await host.props.admit!({ kind: "fresh", base: host.props.base }),
  ).toBe(false);
  expect(
    await host.props.ports.transport.save(
      retained.request,
      new AbortController().signal,
    ),
  ).toMatchObject({ ok: false, code: "UNAVAILABLE" });
  await expect(
    host.props.ports.print(f.draft.documentJson, new AbortController().signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(() => host.props.ports.createParser()).toThrow("Retired");
  expect(open).not.toHaveBeenCalled();
  expect(make).not.toHaveBeenCalled();
  await host.props.ports.store.save(f.draft);
  expect(
    await f.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(f.draft);
});
it("reads all four independent raw slots without deleting legacy work", async () => {
  const f = fixture(),
    old = { ...f.draft, sourceDialect: "pug" as const, pending: null };
  await f.v1.saveSemanticDraft(old);
  await f.v1.saveSemanticPublication(f.publication);
  await f.v2.saveSemanticDraft(f.draft);
  await f.v2.saveSemanticPublication(f.publication);
  expect(
    await f.adapters.upgrade.locals.inspect(f.scope.ownerId, f.scope.ritualId),
  ).toEqual({
    v1Draft: old,
    v1Publication: f.publication,
    v2Draft: f.draft,
    v2Publication: f.publication,
  });
  expect(
    await f.v1.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(old);
});
it("keeps known accepted publication markers compatible with editing and retains confirmation policy", async () => {
  const f = fixture(),
    pending = {
      ...f.draft,
      pending: {
        version: 4 as const,
        kind: "save" as const,
        operationId: f.publication.operationId,
        expectedActorId: f.scope.ownerId,
        ritualId: f.scope.ritualId,
        expectedRevisionId: f.draft.baseRevisionId,
        expectedVersion: f.draft.baseVersion,
        source: f.draft.documentJson,
      },
    };
  await f.v2.saveSemanticDraft(pending);
  const receipt = {
    ...f.publication,
    expectedRevisionId: createUuidV7(),
    expectedVersion: f.publication.expectedVersion + 1,
  };
  expect(await f.v2.confirmSemanticSave(receipt)).toBe("retained-recovery");
  const fresh = upgradeAdmissionDelivery({
    revisionId: receipt.expectedRevisionId,
    parentVersion: receipt.expectedVersion,
  });
  const host = f.adapters.normalHost(fresh, () => {}, f.recovery, f.downloads)!;
  const stored = await host.props.ports.store.load(
    f.scope.ownerId,
    f.scope.ritualId,
  );
  expect(stored).toMatchObject({
    baseVersion: receipt.expectedVersion,
    pending: null,
  });
  expect(
    await f.v2.loadSemanticPublication(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(receipt);
  await expect(f.v2.saveSemanticDraft(pending)).rejects.toBeInstanceOf(
    StaleSemanticDraftError,
  );
});
it.each(["future-version", "conflicting-revision", "unknown-format"] as const)(
  "routes %s publication recovery with both rows intact",
  async (variant) => {
    const f = fixture();
    await f.v2.saveSemanticDraft(f.draft);
    const publication = {
      ...f.publication,
      ...(variant === "future-version"
        ? { expectedVersion: f.publication.expectedVersion + 1 }
        : variant === "conflicting-revision"
          ? { expectedRevisionId: createUuidV7() }
          : { version: 99, payload: "Synthetic future data" }),
    };
    const database = raw(f);
    await database.table("publications").put(publication);
    expect(
      await f.host()!.props.ports.store.load(f.scope.ownerId, f.scope.ritualId),
    ).toEqual({
      format: "magickli-v2-publication-recovery",
      draft: f.draft,
      publication,
    });
    expect(
      await f.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
    ).toEqual(f.draft);
    expect(
      await f.v2.loadSemanticPublication(f.scope.ownerId, f.scope.ritualId),
    ).toEqual(publication);
  },
);
it("atomically refuses to overwrite unsupported publication data on save, confirm or publication replacement", async () => {
  const f = fixture();
  await f.v2.saveSemanticDraft(f.draft);
  const database = raw(f);
  const unknown = {
    ...f.publication,
    version: 99,
    payload: "Retain all unknown fields",
  };
  await database.table("publications").put(unknown);
  await expect(
    f.v2.saveSemanticDraft({ ...f.draft, title: "Replacement" }),
  ).rejects.toBeInstanceOf(UnsupportedSemanticPublicationError);
  await expect(
    f.v2.confirmSemanticSave({
      ...f.publication,
      expectedVersion: f.publication.expectedVersion + 1,
    }),
  ).rejects.toBeInstanceOf(UnsupportedSemanticPublicationError);
  await expect(
    f.v2.saveSemanticPublication(f.publication),
  ).rejects.toBeInstanceOf(UnsupportedSemanticPublicationError);
  expect(
    await f.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(f.draft);
  expect(
    await f.v2.loadSemanticPublication(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(unknown);
  expect(await database.table("confirmations").count()).toBe(0);
});
it("derives the SQL4 header from the exact stored retry through the actual client", async () => {
  const fetcher = vi.fn(async () => {
    const response = Response.json(
      { ok: true, replayed: true, ...historic.confirmed.outcome },
      { headers: { "cache-control": "private, no-store" } },
    );
    Object.defineProperty(response, "url", {
      value: `${location.origin}/api/rituals/write`,
    });
    return response;
  });
  const f = fixture(fetcher);
  expect(
    await f.adapters.upgrade.save(
      retained.request,
      new AbortController().signal,
    ),
  ).toMatchObject({ ok: true, replayed: true });
  const init = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(init[0]).toBe("/api/rituals/write");
  expect(new Headers(init[1].headers).get(SQL_V4_WRITE_HEADER)).toBe("4");
  expect(init[1].body).toBe(JSON.stringify(historic.pending.request));
  f.retire();
  expect(
    await f.adapters.upgrade.save(
      retained.request,
      new AbortController().signal,
    ),
  ).toBeNull();
  expect(fetcher).toHaveBeenCalledOnce();
});
it("keeps the existing semantic route on its legacy shell until verified retirement is wired", () => {
  const page = readFileSync(
    resolve(
      process.cwd(),
      "src/app/(private)/doc/[_id]/edit/semantic/page.tsx",
    ),
    "utf8",
  );
  const shell = readFileSync(
    resolve(
      process.cwd(),
      "src/app/doc/[_id]/edit/semantic/SemanticEditorShell.tsx",
    ),
    "utf8",
  );
  expect(page).toContain(
    'import SemanticEditorShell from "../../../../../doc/[_id]/edit/semantic/SemanticEditorShell"',
  );
  expect(shell).toContain('dynamic(() => import("./SemanticEditor")');
  expect(shell).toContain("return <SemanticEditor {...props} />");
});

it.each([
  "magickli-semantic-editor-v1",
  SEMANTIC_DRAFT_V2_NAMESPACE + ":",
  SEMANTIC_DRAFT_V2_NAMESPACE + ":bad\0",
  SEMANTIC_DRAFT_V2_NAMESPACE + ":" + "x".repeat(128),
])(
  "rejects a foreign or invalid V2 namespace before opening it (%#)",
  (namespace) => {
    const open = vi.spyOn(indexedDB, "open");
    expect(() => createSemanticDraftV2Store(namespace)).toThrow(
      "Invalid V2 draft namespace",
    );
    expect(open).not.toHaveBeenCalled();
  },
);

it("captures the handoff source once before asynchronous publication checks", async () => {
  const f = fixture(),
    mutable = { ...f.delivery.source };
  const host = f.adapters.normalHost(
    { ...f.delivery, source: mutable },
    () => {},
    f.recovery,
    f.downloads,
  )!;
  const future = {
    ...f.publication,
    expectedVersion: f.publication.expectedVersion + 1,
    expectedRevisionId: createUuidV7(),
  };
  mutable.parentVersion = future.expectedVersion;
  mutable.revisionId = future.expectedRevisionId;
  mutable.title = "Changed after construction";
  await f.v2.saveSemanticPublication(future);
  expect(host.props.base.baseVersion).toBe(f.delivery.source.parentVersion);
  expect(host.props.base.title).toBe(f.delivery.source.title);
  expect(
    await host.props.ports.store.load(f.scope.ownerId, f.scope.ritualId),
  ).toEqual({
    format: "magickli-v2-publication-recovery",
    publication: future,
  });
});

it("keeps an unsupported read-only Host without reporting another writer", async () => {
  vi.stubGlobal("navigator", { locks: undefined });
  vi.spyOn(printClient, "printRitualSourceV2").mockImplementation(
    async (json) => printRitualPugV2(parseRitualSemanticV2Json(json)!),
  );
  const f = fixture(),
    reported = vi.fn();
  const host = f.adapters.normalHost(
    f.delivery,
    () => {},
    f.recovery,
    f.downloads,
    reported,
  )!;
  vi.spyOn(host.props.ports, "createParser").mockImplementation(() => ({
    request: async (source, identities) =>
      structuredClone(processRitualSourceV2Work({ id: 1, source, identities })),
    invalidate() {},
    dispose() {},
  }));
  const make = host.props.ports.createWriter;
  vi.spyOn(host.props.ports, "createWriter").mockImplementation((name) =>
    own(make(name)),
  );
  const ui = render(
    <DocContext.Provider value={{ vars: {}, roles: {} }}>
      {host}
    </DocContext.Provider>,
  );
  await screen.findByText(
    "This editor cannot write local drafts. Another editor may own this ritual, or exclusive browser locks may be unavailable.",
  );
  expect(host.props.ports.createWriter).toHaveBeenCalledTimes(1);
  expect(await writers.at(-1)!.ready).toBe("unsupported");
  expect(reported).not.toHaveBeenCalled();
  expect(ui.container.isConnected).toBe(true);
  expect(
    screen
      .getByRole("button", { name: "Save ritual" })
      .hasAttribute("disabled"),
  ).toBe(true);
});

it("never acquires a native lock for a retired or foreign writer request", async () => {
  const request = vi.fn();
  vi.stubGlobal("navigator", { locks: { request } });
  const f = fixture(),
    host = f.host()!,
    key = ritualEditorWriterNameV2(
      f.names.v2,
      f.scope.ownerId,
      f.scope.ritualId,
    );
  expect(() => f.adapters.upgrade.createWriter(key + ":foreign")).toThrow(
    "Invalid editor writer identity",
  );
  expect(() =>
    host.props.ports.createWriter(
      ritualEditorWriterNameV2(f.names.v2, createUuidV7(), f.scope.ritualId),
    ),
  ).toThrow("Invalid editor writer identity");
  f.retire();
  expect(await own(f.adapters.upgrade.createWriter(key)).ready).toBe(
    "unsupported",
  );
  expect(await own(host.props.ports.createWriter(key)).ready).toBe(
    "unsupported",
  );
  expect(request).not.toHaveBeenCalled();
});
it.each(["upgrade", "host"] as const)(
  "releases a delayed %s lock grant after retirement without becoming writer",
  async (phase) => {
    let grant!: (lock: object | null) => Promise<void>;
    const requested = deferred(),
      released = deferred();
    vi.stubGlobal("navigator", {
      locks: {
        request: vi.fn(async (_name, _options, callback) => {
          grant = callback;
          requested.resolve();
          await released.promise;
          await grant({});
        }),
      },
    });
    const f = fixture(),
      host = f.host()!,
      key = ritualEditorWriterNameV2(
        f.names.v2,
        f.scope.ownerId,
        f.scope.ritualId,
      ),
      writer = own(
        (phase === "upgrade"
          ? f.adapters.upgrade
          : host.props.ports
        ).createWriter(key),
      );
    await requested.promise;
    f.retire();
    released.resolve();
    expect(await writer.ready).toBe("unavailable");
    expect(writer.active).toBe(false);
    expect(await writer.ended).toBe("unavailable");
    await writer.dispose();
  },
);
it("derives one actual writer name in the real coordinator and rendered host", async () => {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => new DOMRect(),
  });
  const observed: string[] = [],
    held = new Set<string>();
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        name: string,
        _options: unknown,
        callback: (lock: object | null) => Promise<void>,
      ) => {
        observed.push(name);
        if (held.has(name)) return callback(null);
        held.add(name);
        try {
          return await callback({});
        } finally {
          held.delete(name);
        }
      },
    },
  });
  vi.spyOn(printClient, "printRitualSourceV2").mockImplementation(
    async (json) => printRitualPugV2(parseRitualSemanticV2Json(json)!),
  );
  vi.spyOn(parseClient, "createRitualSourceV2Client").mockImplementation(() => {
    const worker = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: Event) => void) | null,
      onmessageerror: null as ((event: MessageEvent) => void) | null,
      terminate: vi.fn(),
      postMessage(work: Parameters<typeof processRitualSourceV2Work>[0]) {
        queueMicrotask(() =>
          worker.onmessage?.(
            new MessageEvent("message", {
              data: structuredClone(processRitualSourceV2Work(work)),
            }),
          ),
        );
      },
    };
    return new parseClient.RitualSourceV2Client(worker);
  });
  const f = fixture(),
    coordinator = f.adapters.createCoordinator(() => {});
  await coordinator.start();
  await coordinator.dispose();
  const host = f.host()!,
    make = host.props.ports.createWriter;
  vi.spyOn(host.props.ports, "createWriter").mockImplementation((name) =>
    own(make(name)),
  );
  render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <DocContext.Provider value={{ vars: {}, roles: {} }}>
        {host}
      </DocContext.Provider>
    </LocaleProvider>,
  );
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Save ritual" })
        .hasAttribute("disabled"),
    ).toBe(false),
  );
  const expected = ritualEditorWriterNameV2(
    f.names.v2,
    f.scope.ownerId,
    f.scope.ritualId,
  );
  expect(observed).toEqual([expected, expected]);
  expect(expected).not.toContain(f.scope.generation);
  expect(expected).not.toContain(f.delivery.source.revisionId);
});
it("retains an unsupported publication without inventing a missing draft", async () => {
  const f = fixture(),
    database = raw(f),
    publication = { ...f.publication, version: 99 };
  await database.table("publications").put(publication);
  const value = await f
    .host()!
    .props.ports.store.load(f.scope.ownerId, f.scope.ritualId);
  expect(value).toEqual({
    format: "magickli-v2-publication-recovery",
    publication,
  });
  expect(Object.hasOwn(value as object, "draft")).toBe(false);
});
it("permits an older supported receipt and keeps both actual rows unchanged", async () => {
  const f = fixture(),
    publication = {
      ...f.publication,
      expectedVersion: f.publication.expectedVersion - 1,
      expectedRevisionId: createUuidV7(),
    };
  await f.v2.saveSemanticDraft(f.draft);
  await f.v2.saveSemanticPublication(publication);
  expect(
    await f.host()!.props.ports.store.load(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(f.draft);
  expect(
    await f.v2.loadSemanticRecovery(f.scope.ownerId, f.scope.ritualId),
  ).toEqual({ draft: f.draft, publication });
});
it.each(["source-null", "title-null", "not-editor"] as const)(
  "refuses %s before creating an editor element",
  (kind) => {
    const f = fixture(),
      delivery =
        kind === "source-null"
          ? { ...f.delivery, source: null }
          : kind === "title-null"
            ? { ...f.delivery, source: { ...f.delivery.source, title: null } }
            : {
                ...f.delivery,
                permission: {
                  ...f.delivery.permission,
                  grant: { ...f.delivery.permission.grant, sourceEdit: false },
                },
              };
    const open = vi.spyOn(indexedDB, "open");
    expect(
      f.adapters.normalHost(delivery, () => {}, f.recovery, f.downloads),
    ).toBeNull();
    expect(open).not.toHaveBeenCalled();
  },
);
it.each(["host", "upgrade"] as const)(
  "drops a %s local read that finishes after retirement",
  async (kind) => {
    const f = fixture(),
      host = f.host()!,
      entered = deferred(),
      finish = deferred(),
      read = f.stores.drafts.recovery;
    vi.spyOn(f.stores.drafts, "recovery").mockImplementation(
      async (...args) => {
        entered.resolve();
        await finish.promise;
        return read(...args);
      },
    );
    const reading =
      kind === "host"
        ? host.props.ports.store.load(f.scope.ownerId, f.scope.ritualId)
        : f.adapters.upgrade.locals.inspect(f.scope.ownerId, f.scope.ritualId);
    const rejected = expect(reading).rejects.toThrow("Retired editor scope");
    await entered.promise;
    f.retire();
    finish.resolve();
    await rejected;
  },
);

it("finishes a scoped local confirmation after retirement without reopening source access", async () => {
  const f = fixture(),
    host = f.host()!,
    receipt = {
      ...f.publication,
      expectedRevisionId: createUuidV7(),
      expectedVersion: f.publication.expectedVersion + 1,
    };
  await f.v2.saveSemanticDraft({
    ...f.draft,
    pending: {
      version: 4,
      kind: "save",
      operationId: receipt.operationId,
      expectedActorId: f.scope.ownerId,
      ritualId: f.scope.ritualId,
      expectedRevisionId: f.draft.baseRevisionId,
      expectedVersion: f.draft.baseVersion,
      source: f.draft.documentJson,
    },
  });
  f.retire();
  const result = await host.props.ports.store.confirmAndRead!(receipt);
  expect(result.status).toBe("retained-recovery");
  expect(result.raw).toMatchObject({
    baseRevisionId: receipt.expectedRevisionId,
    baseVersion: receipt.expectedVersion,
    pending: null,
  });
  await expect(
    host.props.ports.store.load(f.scope.ownerId, f.scope.ritualId),
  ).rejects.toThrow("Retired editor scope");
  expect(() =>
    host.props.ports.store.confirmAndRead!({
      ...receipt,
      expectedActorId: createUuidV7(),
    }),
  ).toThrow("Foreign editor scope");
});
it("rolls back confirmation mutations if its atomic follow-up draft read fails", async () => {
  const f = fixture(),
    receipt = {
      ...f.publication,
      expectedRevisionId: createUuidV7(),
      expectedVersion: f.publication.expectedVersion + 1,
    },
    draft = {
      ...f.draft,
      pending: {
        version: 4 as const,
        kind: "save" as const,
        operationId: receipt.operationId,
        expectedActorId: f.scope.ownerId,
        ritualId: f.scope.ritualId,
        expectedRevisionId: f.draft.baseRevisionId,
        expectedVersion: f.draft.baseVersion,
        source: f.draft.documentJson,
      },
    };
  await f.v2.saveSemanticDraft(draft);
  const get = IDBObjectStore.prototype.get;
  let reads = 0;
  const failure = vi
    .spyOn(IDBObjectStore.prototype, "get")
    .mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore["get"]>
    ) {
      if (this.name === "drafts" && ++reads === 2)
        throw new Error("Synthetic final read failure");
      return get.apply(this, args);
    });
  await expect(f.v2.confirmSemanticSaveAndRead(receipt)).rejects.toThrow(
    "Synthetic final read failure",
  );
  failure.mockRestore();
  expect(
    await f.v2.loadSemanticRecovery(f.scope.ownerId, f.scope.ritualId),
  ).toEqual({ draft, publication: undefined });
  expect(await raw(f).table("confirmations").count()).toBe(0);
});

it("preserves a factory-bound final capture after retirement under its original writer", async () => {
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        _name: string,
        _opts: unknown,
        callback: (lock: object | null) => Promise<void>,
      ) => callback({}),
    },
  });
  const f = fixture(),
    host = f.host()!,
    ports = host.props.ports;
  let writer!: RitualSourceHostWriterV2;
  const core = new RitualEditorHostSessionV2(
    host.props.base,
    {
      ...ports,
      createWriter: (name) => (writer = own(ports.createWriter(name))),
      print: async (json) => printRitualPugV2(parseRitualSemanticV2Json(json)!),
      createParser: () => ({
        request: async (source, identities) =>
          structuredClone(
            processRitualSourceV2Work({ id: 1, source, identities }),
          ),
        invalidate() {},
        dispose() {},
      }),
    },
    { current: () => true, changed() {}, admit: host.props.admit },
    true,
  );
  await core.start();
  const put = IDBObjectStore.prototype.put;
  let full = true;
  const failure = vi
    .spyOn(IDBObjectStore.prototype, "put")
    .mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore["put"]>
    ) {
      if (full && this.name === "drafts")
        throw new DOMException("Synthetic quota", "QuotaExceededError");
      return put.apply(this, args);
    });
  core.captureTitle("Held factory final input");
  await writer.run(async () => {});
  expect(core.view.phase).toBe("local-error");
  f.retire();
  const handle = core.captureRetirementRecovery()!;
  await core.dispose();
  const successor = own(
    new RitualDraftWriterV2(
      ritualEditorWriterNameV2(f.names.v2, f.scope.ownerId, f.scope.ritualId),
      { request: async (_name, _options, callback) => callback({}) },
    ),
  );
  expect(await successor.ready).toBe("occupied");
  // Actual account cleanup purges only its renewable offline DB. The held
  // authoring recovery is intentionally independent and may finish afterwards.
  const offlineName = f.names.v2 + ":offline";
  const offline = new RitualOfflineDatabase(offlineName),
    repository = new OfflineRitualRepository(offline, () => 1);
  const account = await repository.activateAccount(f.scope.ownerId);
  await offline.table("sources").put({
    ownerId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
    revisionId: f.delivery.source.revisionId,
    source: "Synthetic renewable snapshot",
  });
  const deleted = vi.spyOn(indexedDB, "deleteDatabase");
  try {
    await repository.signOut(account);
    expect(await offline.sources.count()).toBe(0);
    expect(deleted).not.toHaveBeenCalled();
    full = false;
    await handle.persist();
    expect(await offline.sources.count()).toBe(0);
    expect(deleted).not.toHaveBeenCalled();
  } finally {
    deleted.mockRestore();
    offline.close();
    await Dexie.delete(offlineName);
  }
  failure.mockRestore();
  expect(
    await f.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
  ).toMatchObject({ title: "Held factory final input" });
  expect(writer.active).toBe(false);
  await expect(
    ports.store.load(f.scope.ownerId, f.scope.ritualId),
  ).rejects.toThrow("Retired editor scope");
});

it("requires a matching app-lived recovery pairing before creating a production host", () => {
  const f = fixture(),
    other = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
  expect(
    f.adapters.normalHost(
      f.delivery,
      () => {},
      {
        queue: f.recovery.queue,
        retired: other.retired,
      },
      f.downloads,
    ),
  ).toBeNull();
  const host = f.host()!;
  expect(host.props.recovery).toBe(f.recovery);
});

it("rejects an alternate registry even when it claims the same queue", async () => {
  const f = fixture();
  const { RetiredRitualEditorsV2 } = await import("./ritualRetiredRecoveryV2");
  expect(
    f.adapters.normalHost(
      f.delivery,
      () => {},
      {
        queue: f.recovery.queue,
        retired: new RetiredRitualEditorsV2(f.recovery.queue),
      },
      f.downloads,
    ),
  ).toBeNull();
  expect(
    f.adapters.normalHost(f.delivery, () => {}, {} as never, f.downloads),
  ).toBeNull();
});

it("binds normal exports to the supplied download owner and fences bytes before delivery after retirement", () => {
  const f = fixture(),
    host = f.host()!;
  const json = '{"exact":"שלום😀"}';
  expect(host.props.downloadRecovery!(json, () => true)).toBe(true);
  expect(f.downloads.download).toHaveBeenCalledOnce();
  const [sent, kind, current] = f.downloads.download.mock.calls[0];
  expect(sent).toBe(json);
  expect(kind).toBe("local");
  expect(current()).toBe(true);
  f.retire();
  expect(current()).toBe(false);
  expect(host.props.downloadRecovery!("retired bytes", () => true)).toBe(false);
  expect(f.downloads.download).toHaveBeenCalledOnce();
});
it("refuses a production host without a download owner", () => {
  const f = fixture();
  expect(
    f.adapters.normalHost(f.delivery, () => {}, f.recovery, undefined as never),
  ).toBeNull();
});

it.each(["account", "ui"] as const)(
  "refuses a reported initiation if its %s fence retires during the call",
  (which) => {
    const f = fixture(),
      host = f.host()!;
    let active = true;
    f.downloads.download.mockImplementationOnce((_text, _kind, current) => {
      expect(current()).toBe(true);
      if (which === "account") f.retire();
      else active = false;
      expect(current()).toBe(false);
      return true;
    });
    expect(host.props.downloadRecovery!("{}", () => active)).toBe(false);
    expect(f.downloads.download).toHaveBeenCalledOnce();
    expect(
      host.props.downloadRecovery!("undelivered bytes", () => active),
    ).toBe(false);
    expect(f.downloads.download).toHaveBeenCalledOnce();
  },
);
it.each([{}, { download: 1 }])(
  "refuses a malformed production download capability %j",
  (download) => {
    const f = fixture();
    expect(
      f.adapters.normalHost(
        f.delivery,
        () => {},
        f.recovery,
        download as never,
      ),
    ).toBeNull();
  },
);
