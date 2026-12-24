import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { upgradeAdmissionDelivery } from "../../tests/fixtures/ritualUpgradeAdmissionV2";
import { createUuidV7 } from "../lib/ids";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import { printRitualPugV2 } from "./ritualPugV2";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { createRitualUpgradeAdmissionV2 } from "./ritualUpgradeAdmissionV2";
import {
  createRitualUpgradeOperationV2Store,
  RITUAL_UPGRADE_OPERATION_DATABASE_V2,
} from "./ritualUpgradeOperationV2Store";
import { prepareRitualUpgradeV2 } from "./ritualUpgradeV2";
import type { SemanticDraft } from "./semanticDraft";
import { createSemanticDraftStore } from "./semanticDraftStore";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";
import type { SqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";

const names: string[] = [];
const connections: { close(): void }[] = [];
const sessions: RitualEditorHostSessionV2[] = [];
afterEach(async () => {
  for (const core of sessions.splice(0)) await core.dispose();
  for (const store of connections.splice(0)) store.close();
  // These legacy store factories intentionally expose no close method. Deleting
  // only our exact owned names uses Dexie's default versionchange close path.
  for (const name of names.splice(0)) {
    await Dexie.delete(name);
    expect(await Dexie.exists(name)).toBe(false);
  }
});
function operationStore(
  name = RITUAL_UPGRADE_OPERATION_DATABASE_V2 + ":admission-" + createUuidV7(),
) {
  if (!names.includes(name)) names.push(name);
  const store = createRitualUpgradeOperationV2Store(name);
  connections.push(store);
  return { name, store };
}
function rawOperations(name: string) {
  const db = new Dexie(name);
  db.version(1).stores({ operations: "[ownerId+ritualId]" });
  connections.push(db);
  return db.table("operations");
}
function fixture(overrides: Partial<SqlSemanticSourceV2> = {}) {
  const ownerId = historic.confirmed.ownerId,
    ritualId = historic.confirmed.ritualId;
  const delivery = upgradeAdmissionDelivery(overrides);
  const source = delivery.source;
  const base = {
    ownerId,
    ritualId,
    baseRevisionId: source.revisionId,
    baseVersion: source.parentVersion,
    title: source.title!,
    documentJson: source.source,
  };
  const { name, store } = operationStore();
  const draftName = "magickli-semantic-editor-v2:admission-" + createUuidV7();
  names.push(draftName);
  const drafts = createSemanticDraftStore<SemanticDraftV2>(
    draftName,
    (row) => readSemanticDraftV2(row, ownerId, ritualId),
    { retainOnConfirm: () => true, rejectStaleSaves: true },
  );
  let insideJob = 0;
  let writer: RitualDraftWriterV2;
  const guardedStore = {
    loadRaw: vi.fn(async (...args: Parameters<typeof store.loadRaw>) => {
      expect(insideJob).toBe(1);
      expect(writer.active).toBe(true);
      return store.loadRaw(...args);
    }),
    clearConfirmedExact: vi.fn(
      async (...args: Parameters<typeof store.clearConfirmedExact>) => {
        expect(insideJob).toBe(1);
        expect(writer.active).toBe(true);
        return store.clearConfirmedExact(...args);
      },
    ),
  };
  const ports: RitualSourceHostPortsV2 = {
    store: {
      namespace: draftName,
      load: drafts.loadSemanticDraft,
      save: vi.fn(drafts.saveSemanticDraft),
      confirm: drafts.confirmSemanticSave,
      clear: vi.fn(drafts.clearSemanticDraftIfUnchanged),
    },
    transport: {
      save: vi.fn(async () => {
        throw Error("No network during local admission");
      }),
    },
    print: async (json) => printRitualPugV2(parseRitualSemanticV2Json(json)!),
    createWriter: (lockName) => {
      expect(lockName).toBe(
        ritualEditorWriterNameV2(draftName, ownerId, ritualId),
      );
      const ownedWriter = new RitualDraftWriterV2(lockName, {
        request: async (_name, _options, callback) => callback({}),
      });
      writer = ownedWriter;
      return {
        ready: ownedWriter.ready,
        ended: ownedWriter.ended,
        get active() {
          return ownedWriter.active;
        },
        get failure() {
          return ownedWriter.failure;
        },
        run: (job) =>
          ownedWriter.run(async () => {
            insideJob++;
            try {
              return await job();
            } finally {
              insideJob--;
            }
          }),
        dispose: () => ownedWriter.dispose(),
      };
    },
    createParser: () => ({
      request: async (text, identities) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source: text, identities }),
        ),
      invalidate() {},
      dispose() {},
    }),
    operationId: createUuidV7,
    now: () => 123,
  };
  const admit = createRitualUpgradeAdmissionV2(delivery, guardedStore);
  const createCore = () => {
    const core = new RitualEditorHostSessionV2(base, ports, {
      current: () => true,
      changed() {},
      admit,
    });
    sessions.push(core);
    return core;
  };
  const core = createCore();
  return {
    name,
    store,
    drafts,
    core,
    source,
    base,
    ports,
    guardedStore,
    createCore,
    drain: () => writer.run(async () => {}),
    raw: rawOperations(name),
    admit,
  };
}

it("rereads a newly confirmed slot at actual Core acquisition, then clears inside its real writer queue", async () => {
  const f = fixture();
  expect(f.guardedStore.loadRaw).not.toHaveBeenCalled();
  // Route/factory saw no row; another owner confirms before this host acquires.
  await f.raw.put(historic.confirmed);
  await f.core.start();
  expect(f.core.view.phase).toBe("editing");
  expect(f.guardedStore.clearConfirmedExact).toHaveBeenCalledExactlyOnceWith(
    historic.confirmed,
  );
  expect(
    await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
  expect(
    await f.drafts.loadSemanticDraft(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
  expect(f.ports.store.save).not.toHaveBeenCalled();
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});

it.each([true, false])(
  "binds repaired titles before actual Core admission and exact cleanup (match=%s)",
  async (matches) => {
    const f = fixture({ title: matches ? "Chosen" : "Different" });
    const row = {
      ...historic.confirmed,
      version: 2,
      request: { ...historic.confirmed.request, title: "Chosen" },
    };
    await f.raw.put(row);
    await f.core.start();
    if (matches) {
      expect(f.core.view.phase).toBe("editing");
      expect(
        f.guardedStore.clearConfirmedExact,
      ).toHaveBeenCalledExactlyOnceWith(row);
      expect(
        await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
      ).toBeUndefined();
    } else {
      expect(f.core.view).toMatchObject({
        phase: "recovery",
        issue: "upgrade-operation",
        writable: false,
      });
      expect(f.guardedStore.clearConfirmedExact).not.toHaveBeenCalled();
      expect(await f.store.loadRaw(f.base.ownerId, f.base.ritualId)).toEqual(
        row,
      );
    }
    expect(f.ports.store.save).not.toHaveBeenCalled();
    expect(f.ports.transport.save).not.toHaveBeenCalled();
  },
);

it.each(["", "  Chosen\r\nשלום 🌍  ", "\u0002\ufffe\uffff", "🌍".repeat(250)])(
  "admits and clears an exact usable title-bearing head without normalization (%#)",
  async (title) => {
    const f = fixture({ title });
    const row = {
      ...historic.confirmed,
      version: 2,
      request: { ...historic.confirmed.request, title },
    };
    await f.raw.put(row);
    await f.core.start();
    expect(f.core.view.phase).toBe("editing");
    expect(f.guardedStore.clearConfirmedExact).toHaveBeenCalledExactlyOnceWith(
      row,
    );
    expect(
      await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
    ).toBeUndefined();
  },
);

it.each([historic.pending, { ...historic.confirmed, version: 99 }])(
  "keeps an occupied request when actual Core admission refuses (%#)",
  async (row) => {
    const f = fixture();
    await f.raw.put(row);
    await f.core.start();
    expect(f.core.view).toMatchObject({
      phase: "recovery",
      issue: "upgrade-operation",
      writable: false,
    });
    expect(await f.store.loadRaw(f.base.ownerId, f.base.ritualId)).toEqual(row);
    expect(f.guardedStore.clearConfirmedExact).not.toHaveBeenCalled();
    expect(f.ports.store.save).not.toHaveBeenCalled();
  },
);

it("preserves a real restored V2 draft and confirmed operation instead of treating it as a fresh cleanup witness", async () => {
  const f = fixture();
  const row: SemanticDraftV2 = {
    ...f.base,
    sourceDialect: "pug-v2",
    sourceBuffer: printRitualPugV2(
      parseRitualSemanticV2Json(f.base.documentJson)!,
    ),
    sourceDirty: false,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
  };
  await f.drafts.saveSemanticDraft(row);
  await f.raw.put(historic.confirmed);
  await f.core.start();
  expect(f.core.view).toMatchObject({
    phase: "recovery",
    issue: "upgrade-operation",
  });
  expect(
    await f.drafts.loadSemanticDraft(f.base.ownerId, f.base.ritualId),
  ).toEqual(row);
  expect(await f.store.loadRaw(f.base.ownerId, f.base.ritualId)).toEqual(
    historic.confirmed,
  );
  expect(f.guardedStore.clearConfirmedExact).not.toHaveBeenCalled();
  expect(f.ports.store.save).not.toHaveBeenCalled();
});

it("retains independent legacy work before cleanup and after a later noncooperating V1 write", async () => {
  const f = fixture();
  const name = "magickli-semantic-editor-v1:admission-" + createUuidV7();
  names.push(name);
  const legacy = createSemanticDraftStore<SemanticDraft>(name);
  const row: SemanticDraft = {
    ownerId: f.base.ownerId,
    ritualId: f.base.ritualId,
    baseRevisionId: historic.pending.baseRevisionId,
    baseVersion: 7,
    title: "Synthetic earlier work",
    documentJson: historic.pending.originalSource,
    sourceBuffer: "Incomplete old local source",
    sourceDialect: "pug",
    sourceDirty: true,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
  };
  await legacy.saveSemanticDraft(row);
  await f.raw.put(historic.confirmed);
  await f.core.start();
  expect(f.core.view.phase).toBe("editing");
  expect(
    await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
  expect(
    await legacy.loadSemanticDraft(f.base.ownerId, f.base.ritualId),
  ).toEqual(row);
  const later = {
    ...row,
    sourceBuffer: "A later old-tab draft remains independent",
    updatedAt: 2,
  };
  await legacy.saveSemanticDraft(later);
  expect(
    await legacy.loadSemanticDraft(f.base.ownerId, f.base.ritualId),
  ).toEqual(later);
  expect(
    await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
});

it("allows both racing exact conditional cleanup callers without reviving a deleted slot", async () => {
  const one = operationStore();
  const two = operationStore(one.name);
  await rawOperations(one.name).put(historic.confirmed);
  const delivery = upgradeAdmissionDelivery();
  const source = delivery.source;
  const scope = {
    ownerId: delivery.permission.ownerId,
    ritualId: delivery.permission.ritualId,
    source,
  };
  const context = {
    kind: "fresh" as const,
    base: {
      ownerId: scope.ownerId,
      ritualId: scope.ritualId,
      title: source.title!,
      documentJson: source.source,
      baseRevisionId: source.revisionId,
      baseVersion: source.parentVersion,
    },
  };
  // Direct callers simulate a noncooperating cleanup; real Core calls serialize
  // under the writer. This case proves the separate IndexedDB compare/delete.
  let reads = 0;
  let release!: () => void;
  const bothRead = new Promise<void>((resolve) => {
    release = resolve;
  });
  const guarded = (store: typeof one.store) => ({
    loadRaw: async (...args: Parameters<typeof store.loadRaw>) => {
      const row = await store.loadRaw(...args);
      if (++reads === 2) release();
      await bothRead;
      return row;
    },
    clearConfirmedExact: vi.spyOn(store, "clearConfirmedExact"),
  });
  const first = guarded(one.store),
    second = guarded(two.store);
  expect(
    await Promise.all([
      createRitualUpgradeAdmissionV2(delivery, first)(context),
      createRitualUpgradeAdmissionV2(delivery, second)(context),
    ]),
  ).toEqual([true, true]);
  expect(first.clearConfirmedExact).toHaveBeenCalledTimes(1);
  expect(second.clearConfirmedExact).toHaveBeenCalledTimes(1);
  expect(
    (
      await Promise.all([
        first.clearConfirmedExact.mock.results[0].value,
        second.clearConfirmedExact.mock.results[0].value,
      ])
    ).sort(),
  ).toEqual([false, true]);
  expect(
    await one.store.loadRaw(scope.ownerId, scope.ritualId),
  ).toBeUndefined();
});

it("clears a superseded confirmation before user input, allowing the subsequent actual V2 draft reload", async () => {
  const f = fixture({
    parentVersion: 9,
    revisionId: createUuidV7(),
    source: historic.confirmed.request.source + "\r\n ",
  });
  await f.raw.put(historic.confirmed);
  await f.core.start();
  expect(f.core.view.phase).toBe("editing");
  expect(
    await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
  expect(f.core.captureTitle("Synthetic later local title")).toBe(true);
  await f.drain();
  const draft = await f.drafts.loadSemanticDraft(
    f.base.ownerId,
    f.base.ritualId,
  );
  expect(draft?.title).toBe("Synthetic later local title");
  await f.core.dispose();
  const reopened = f.createCore();
  await reopened.start();
  expect(reopened.view.phase).toBe("editing");
  expect(reopened.view.capture?.title).toBe("Synthetic later local title");
  expect(
    await f.drafts.loadSemanticDraft(f.base.ownerId, f.base.ritualId),
  ).toEqual(draft);
  expect(f.guardedStore.clearConfirmedExact).toHaveBeenCalledTimes(1);
});

it("keeps a confirmed record when actual fresh print fails before admission", async () => {
  const f = fixture();
  await f.raw.put(historic.confirmed);
  f.ports.print = vi
    .fn()
    .mockRejectedValue(Error("Synthetic worker unavailable"));
  await f.core.start();
  expect(f.core.view).toMatchObject({ phase: "recovery", issue: "projection" });
  expect(f.guardedStore.loadRaw).not.toHaveBeenCalled();
  expect(f.guardedStore.clearConfirmedExact).not.toHaveBeenCalled();
  expect(await f.store.loadRaw(f.base.ownerId, f.base.ritualId)).toEqual(
    historic.confirmed,
  );
});

it("admits and clears a maximal 1 MiB upgrade request with its real fresh draft row", async () => {
  const document = (text: string) => ({
    format: "magickli-ritual",
    version: 1,
    nodes: [{ kind: "text", text }],
  });
  const overhead = JSON.stringify(document("")).length;
  const originalSource = JSON.stringify(
    document("x".repeat(1024 * 1024 - overhead)),
  );
  const prepared = prepareRitualUpgradeV2(originalSource);
  expect(prepared.status).toBe("prepared");
  if (prepared.status !== "prepared") throw Error("Expected maximal fixture");
  expect(new TextEncoder().encode(prepared.documentJson).byteLength).toBe(
    1024 * 1024,
  );
  const f = fixture({ source: prepared.documentJson, title: "x".repeat(500) });
  const confirmed = {
    ...historic.confirmed,
    originalSource,
    request: { ...historic.confirmed.request, source: prepared.documentJson },
  };
  await f.raw.put(confirmed);
  await f.core.start();
  expect(f.core.view).toMatchObject({
    phase: "editing",
    issue: null,
    sourceStatus: "valid",
  });
  expect(f.guardedStore.clearConfirmedExact).toHaveBeenCalledExactlyOnceWith(
    confirmed,
  );
  expect(
    await f.store.loadRaw(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
  expect(
    new TextEncoder().encode(f.core.view.capture!.sourceBuffer).byteLength,
  ).toBeLessThanOrEqual(4 * 1024 * 1024);
});
