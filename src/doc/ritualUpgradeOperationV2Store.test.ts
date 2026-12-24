import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import {
  type ConfirmedRitualUpgradeV2,
  confirmRitualUpgradeOperationV2,
  prepareRitualUpgradeOperationV2,
  type RitualUpgradeOperationV2,
  readRitualUpgradeOperationV2,
} from "./ritualUpgradeOperationV2";
import {
  createRitualUpgradeOperationV2Store,
  RITUAL_UPGRADE_OPERATION_DATABASE_V2,
} from "./ritualUpgradeOperationV2Store";
import { prepareRitualUpgradeV2 } from "./ritualUpgradeV2";
import { loadSemanticDraft, saveSemanticDraft } from "./semanticDraft";
import { loadSemanticDraftV2, saveSemanticDraftV2 } from "./semanticDraftV2";
import { SQL_RITUAL_WRITE_MESSAGES } from "./sqlWriteContract";

const names: string[] = [];
const connections: { close(): void }[] = [];
function connection(name?: string) {
  if (!name) {
    name = RITUAL_UPGRADE_OPERATION_DATABASE_V2 + ":test-" + createUuidV7();
    names.push(name);
  }
  const store = createRitualUpgradeOperationV2Store(name);
  connections.push(store);
  return { name, store };
}
function fixture() {
  const originalSource =
    '{\r\n "format":"magickli-ritual", "version":1, "nodes":[{"kind":"text","text":"Frater Stolistes, he keeps his wand. שלום 🌍\u2028\u2029"}]\r\n}\r\n';
  const prepared = prepareRitualUpgradeV2(originalSource);
  if (prepared.status !== "prepared") throw Error("Invalid synthetic fixture");
  return {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 7,
    originalSource,
    candidateSource: prepared.documentJson,
    operationId: createUuidV7(),
    createdAt: 123,
  };
}
const accepted = (operation: RitualUpgradeOperationV2) => ({
  ok: true,
  replayed: false,
  ritualId: operation.ritualId,
  revisionId: createUuidV7(),
  version: operation.baseVersion + 1,
  updatedAt: "2026-11-23T12:00:00.000Z",
});
function rawConnection(name: string) {
  const raw = new Dexie(name);
  raw.version(1).stores({ operations: "[ownerId+ritualId]" });
  connections.push(raw);
  return raw.table("operations");
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const db of connections.splice(0)) db.close();
  for (const name of names.splice(0)) await Dexie.delete(name);
});

describe("separate upgrade operation slot", () => {
  it.each(["v1-with-title", "v2-without-title"])(
    "retains a malformed supported record and refuses every transition/deletion (%s)",
    async (variant) => {
      const { name, store } = connection();
      const expected = readRitualUpgradeOperationV2(
        historic.confirmed,
        historic.confirmed.ownerId,
        historic.confirmed.ritualId,
      )!;
      if (expected.state !== "confirmed") throw Error("Invalid fixture");
      const malformed =
        variant === "v1-with-title"
          ? {
              ...historic.confirmed,
              request: { ...historic.confirmed.request, title: "Unexpected" },
            }
          : { ...historic.confirmed, version: 2 };
      await rawConnection(name).put(malformed);
      expect(await store.markConfirmedExact(expected, accepted(expected))).toBe(
        false,
      );
      expect(await store.clearConfirmedExact(expected)).toBe(false);
      expect(await store.discardExact(expected)).toBe(false);
      for (const transition of [
        () =>
          store.markConfirmedExact(
            malformed as unknown as RitualUpgradeOperationV2,
            accepted(expected),
          ),
        () =>
          store.clearConfirmedExact(
            malformed as unknown as ConfirmedRitualUpgradeV2,
          ),
        () =>
          store.discardExact(malformed as unknown as RitualUpgradeOperationV2),
      ])
        await expect(transition()).rejects.toThrow("Invalid upgrade operation");
      expect(await store.loadRaw(expected.ownerId, expected.ritualId)).toEqual(
        malformed,
      );
    },
  );
  it("retains the exact chosen title across reopen, unknown outcomes and title-sensitive conditional deletion", async () => {
    const { name, store } = connection();
    const input = { ...fixture(), replacementTitle: "  שלום\r\n🌍  " };
    const expected = structuredClone(input);
    const inserting = store.insertIfAbsent(input);
    input.replacementTitle = "later input";
    const pending = (await inserting)!;
    expect(pending).toMatchObject({
      version: 2,
      request: { title: expected.replacementTitle },
    });
    store.close();
    const reopened = connection(name).store;
    expect(await reopened.loadRaw(pending.ownerId, pending.ritualId)).toEqual(
      pending,
    );
    expect(await reopened.insertIfAbsent(expected)).toBeNull();
    expect(
      await reopened.markConfirmedExact(pending, {
        ok: false,
        code: "UNAVAILABLE",
        message: SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
        retryable: true,
      }),
    ).toBe(false);
    expect(await reopened.loadRaw(pending.ownerId, pending.ritualId)).toEqual(
      pending,
    );
    const changed = {
      ...pending,
      request: { ...pending.request, title: "different title" },
    };
    await rawConnection(name).put(changed);
    expect(await reopened.markConfirmedExact(pending, accepted(pending))).toBe(
      false,
    );
    expect(await reopened.discardExact(pending)).toBe(false);
    expect(await reopened.loadRaw(pending.ownerId, pending.ritualId)).toEqual(
      changed,
    );
    await rawConnection(name).put(pending);
    const result = accepted(pending);
    expect(await reopened.markConfirmedExact(pending, result)).toBe(true);
    const confirmed = readRitualUpgradeOperationV2(
      await reopened.loadRaw(pending.ownerId, pending.ritualId),
      pending.ownerId,
      pending.ritualId,
    )!;
    if (confirmed.state !== "confirmed") throw Error("Expected confirmation");
    expect(confirmed.request).toEqual(pending.request);
    expect(await reopened.clearConfirmedExact(confirmed)).toBe(true);
  });

  it("requests strict transaction durability for recovery writes", async () => {
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");
    const { store } = connection();
    await store.insertIfAbsent(fixture());
    const writes = transaction.mock.calls.filter(
      (call) => call[1] === "readwrite",
    );
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((call) => call[2]?.durability === "strict")).toBe(true);
  });

  it("forgets and clears hand-written historical rows, with confirmed recovery surviving reopen", async () => {
    const { name, store } = connection();
    const table = rawConnection(name);
    await table.put(historic.pending);
    const pending = readRitualUpgradeOperationV2(
      await store.loadRaw(historic.pending.ownerId, historic.pending.ritualId),
      historic.pending.ownerId,
      historic.pending.ritualId,
    )!;
    expect(pending).toEqual(historic.pending);
    await expect(
      store.clearConfirmedExact(pending as ConfirmedRitualUpgradeV2),
    ).rejects.toThrow("not confirmed");
    expect(await store.discardExact(pending)).toBe(true);
    await table.put(historic.confirmed);
    store.close();
    const reopened = connection(name).store;
    const confirmed = readRitualUpgradeOperationV2(
      await reopened.loadRaw(
        historic.confirmed.ownerId,
        historic.confirmed.ritualId,
      ),
      historic.confirmed.ownerId,
      historic.confirmed.ritualId,
    )!;
    expect(confirmed).toEqual(historic.confirmed);
    expect(confirmed.state).toBe("confirmed");
    if (confirmed.state !== "confirmed")
      throw Error("Expected confirmed fixture");
    const changed = {
      ...historic.confirmed,
      outcome: {
        ...historic.confirmed.outcome,
        updatedAt: "2026-11-24T12:00:00.000Z",
      },
    };
    await table.put(changed);
    expect(await reopened.clearConfirmedExact(confirmed)).toBe(false);
    expect(
      await reopened.loadRaw(confirmed.ownerId, confirmed.ritualId),
    ).toEqual(changed);
    await table.put(historic.confirmed);
    expect(await reopened.clearConfirmedExact(confirmed)).toBe(true);
  });

  it("retains unsupported confirmed outcomes instead of clearing or forgetting them", async () => {
    const { name, store } = connection();
    const expected = readRitualUpgradeOperationV2(
      historic.confirmed,
      historic.confirmed.ownerId,
      historic.confirmed.ritualId,
    )!;
    if (expected.state !== "confirmed")
      throw Error("Expected confirmed fixture");
    for (const outcome of [
      { ...historic.confirmed.outcome, extra: true },
      { ...historic.confirmed.outcome, version: 9 },
      { ...historic.confirmed.outcome, updatedAt: "x".repeat(129) },
    ]) {
      const future = { ...historic.confirmed, outcome };
      await rawConnection(name).put(future);
      expect(await store.clearConfirmedExact(expected)).toBe(false);
      expect(await store.discardExact(expected)).toBe(false);
      expect(await store.loadRaw(expected.ownerId, expected.ritualId)).toEqual(
        future,
      );
    }
  });

  it("opens lazily and captures reviewed bytes before the first asynchronous write", async () => {
    const { name, store } = connection();
    expect(await Dexie.exists(name)).toBe(false);
    const input = fixture();
    const original = structuredClone(input);
    const inserting = store.insertIfAbsent(input);
    input.originalSource = "changed";
    input.candidateSource = "changed";
    input.operationId = createUuidV7();
    const inserted = await inserting;
    expect(inserted?.originalSource).toBe(original.originalSource);
    expect(inserted?.request.source).toBe(original.candidateSource);
    expect(inserted?.request.operationId).toBe(original.operationId);
    expect(await store.loadRaw(original.ownerId, original.ritualId)).toEqual(
      inserted,
    );
    store.close();
    expect(
      await connection(name).store.loadRaw(original.ownerId, original.ritualId),
    ).toEqual(inserted);
  });

  it("atomically chooses one insert across independent connections and retains its exact operation", async () => {
    const { name, store: first } = connection();
    const second = connection(name).store;
    const input = fixture();
    const other = { ...input, operationId: createUuidV7(), createdAt: 456 };
    const results = await Promise.all([
      first.insertIfAbsent(input),
      second.insertIfAbsent(other),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = results.find(Boolean)!;
    expect(await first.loadRaw(input.ownerId, input.ritualId)).toEqual(winner);
    expect(await second.loadRaw(input.ownerId, input.ritualId)).toEqual(winner);
    expect(await first.insertIfAbsent(input)).toBeNull();
  });

  it("never replaces or deletes an unsupported occupied row", async () => {
    const { name, store } = connection();
    const input = fixture();
    const expected = prepareRitualUpgradeOperationV2(input)!;
    const future = { ...expected, version: 99, future: "retain exact data" };
    await rawConnection(name).put(future);
    expect(await store.insertIfAbsent(input)).toBeNull();
    expect(await store.markConfirmedExact(expected, accepted(expected))).toBe(
      false,
    );
    expect(await store.discardExact(expected)).toBe(false);
    await expect(
      store.discardExact(future as unknown as RitualUpgradeOperationV2),
    ).rejects.toThrow("Invalid upgrade operation");
    expect(await store.loadRaw(input.ownerId, input.ritualId)).toEqual(future);
  });

  it("refuses stale transitions/deletion and never recreates a removed operation", async () => {
    const { name, store } = connection();
    const input = fixture();
    const pending = (await store.insertIfAbsent(input))!;
    const newer = { ...pending, createdAt: pending.createdAt + 1 };
    await rawConnection(name).put(newer);
    expect(await store.markConfirmedExact(pending, accepted(pending))).toBe(
      false,
    );
    expect(await store.discardExact(pending)).toBe(false);
    expect(await store.loadRaw(input.ownerId, input.ritualId)).toEqual(newer);
    const current = readRitualUpgradeOperationV2(
      newer,
      input.ownerId,
      input.ritualId,
    )!;
    expect(await store.discardExact(current)).toBe(true);
    expect(await store.markConfirmedExact(current, accepted(current))).toBe(
      false,
    );
    expect(await store.loadRaw(input.ownerId, input.ritualId)).toBeUndefined();
  });

  it("captures confirmation before awaiting, and clears only the exact confirmed row", async () => {
    const { store } = connection();
    const input = fixture();
    const pending = (await store.insertIfAbsent(input))!;
    if (pending.version !== 1) throw Error("Expected source-only fixture");
    const expected = { ...pending, request: { ...pending.request } };
    const result = accepted(pending);
    const originalResult = { ...result };
    const confirming = store.markConfirmedExact(expected, result);
    expected.request.source = "mutated after call";
    result.revisionId = createUuidV7();
    expect(await confirming).toBe(true);
    const confirmed = confirmRitualUpgradeOperationV2(pending, originalResult)!;
    expect(await store.loadRaw(input.ownerId, input.ritualId)).toEqual(
      confirmed,
    );
    expect(await store.discardExact(pending)).toBe(false);
    expect(await store.markConfirmedExact(pending, originalResult)).toBe(false);
    expect(
      await store.markConfirmedExact(confirmed, {
        ...originalResult,
        replayed: true,
      }),
    ).toBe(true);
    expect(
      await store.markConfirmedExact(confirmed, {
        ...originalResult,
        revisionId: createUuidV7(),
      }),
    ).toBe(false);
    expect(await store.clearConfirmedExact(confirmed)).toBe(true);
    expect(await store.loadRaw(input.ownerId, input.ritualId)).toBeUndefined();
  });

  it("retains uncertain and rejected requests until explicit exact Forget", async () => {
    const { store } = connection();
    const input = fixture();
    const pending = (await store.insertIfAbsent(input))!;
    for (const result of [
      null,
      ...(
        ["UPGRADE_REQUIRED", "CONFLICT", "IDEMPOTENCY_KEY_REUSED"] as const
      ).map((code) => ({
        ok: false,
        code,
        message: SQL_RITUAL_WRITE_MESSAGES[code],
        retryable: false,
      })),
    ]) {
      expect(await store.markConfirmedExact(pending, result)).toBe(false);
      expect(await store.loadRaw(input.ownerId, input.ritualId)).toEqual(
        pending,
      );
    }
    expect(await store.discardExact(pending)).toBe(true);
    expect(await store.loadRaw(input.ownerId, input.ritualId)).toBeUndefined();
  });

  it("keeps V1 and V2 recovery in their independent namespaces", async () => {
    const { store } = connection();
    const input = fixture();
    const common = {
      ownerId: input.ownerId,
      ritualId: input.ritualId,
      baseRevisionId: input.baseRevisionId,
      baseVersion: input.baseVersion,
      title: "Synthetic retained recovery",
      sourceBuffer: "incomplete local text",
      sourceDirty: true,
      sourceConflict: false,
      pending: null,
      updatedAt: 1,
    };
    await saveSemanticDraft({
      ...common,
      documentJson: input.originalSource,
      sourceDialect: "pug",
    });
    await saveSemanticDraftV2({
      ...common,
      documentJson: input.candidateSource,
      sourceDialect: "pug-v2",
    });
    const before = [
      await loadSemanticDraft(input.ownerId, input.ritualId),
      await loadSemanticDraftV2(input.ownerId, input.ritualId),
    ];
    const pending = (await store.insertIfAbsent(input))!;
    await store.discardExact(pending);
    expect([
      await loadSemanticDraft(input.ownerId, input.ritualId),
      await loadSemanticDraftV2(input.ownerId, input.ritualId),
    ]).toEqual(before);
  });

  it("rejects invalid new candidates and a legacy database namespace without touching rows", async () => {
    expect(() =>
      createRitualUpgradeOperationV2Store("magickli-semantic-editor-v1"),
    ).toThrow("database name");
    expect(() =>
      createRitualUpgradeOperationV2Store("magickli-semantic-editor-v2"),
    ).toThrow("database name");
    expect(() =>
      createRitualUpgradeOperationV2Store(
        RITUAL_UPGRADE_OPERATION_DATABASE_V2 + "x",
      ),
    ).toThrow("database name");
    expect(() =>
      createRitualUpgradeOperationV2Store(
        RITUAL_UPGRADE_OPERATION_DATABASE_V2 + ":",
      ),
    ).toThrow("database name");
    const { name, store } = connection();
    await expect(
      store.insertIfAbsent({ ...fixture(), candidateSource: "unreviewed" }),
    ).rejects.toThrow("Invalid reviewed upgrade candidate");
    expect(await Dexie.exists(name)).toBe(false);
  });
});
