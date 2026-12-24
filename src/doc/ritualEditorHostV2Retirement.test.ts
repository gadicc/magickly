import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { createRitualRetirementV2Fixture } from "../../tests/fixtures/ritualEditorRetirementV2";
import { createUuidV7 } from "../lib/ids";
import { LockedRecoveryQueue, RecoveryBlockedError } from "../offline/recovery";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const value = await createRitualRetirementV2Fixture();
  cleanup.push(value.dispose);
  return value;
}
it("keeps the original writer after quota failure and releases only on successful final retry", async () => {
  const f = await fixture(),
    put = IDBObjectStore.prototype.put;
  let full = true;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    ...args: Parameters<IDBObjectStore["put"]>
  ) {
    if (full && this.name === "drafts")
      throw new DOMException("Synthetic quota", "QuotaExceededError");
    return put.apply(this, args);
  });
  f.core.captureTitle("Newest synthetic title");
  await f.writer.run(async () => {});
  expect(f.core.view.phase).toBe("local-error");
  const handle = f.core.captureRetirementRecovery()!;
  expect(f.core.captureRetirementRecovery()).toBe(handle);
  const queue = new LockedRecoveryQueue();
  queue.add(handle);
  await f.core.dispose();
  const notifications = f.changed.mock.calls.length;
  await queue.retry();
  expect(queue.state.failed).toBe(1);
  expect(f.writer.active).toBe(true);
  expect(await f.successor().ready).toBe("occupied");
  expect(await f.row()).toBeUndefined();
  full = false;
  await queue.retry();
  expect(queue.state.pending).toBe(0);
  expect(await f.row()).toMatchObject({
    title: "Newest synthetic title",
    pending: null,
  });
  expect(f.core.view.phase).toBe("disposed");
  expect(f.changed).toHaveBeenCalledTimes(notifications);
  expect(f.writer.active).toBe(false);
  expect(await f.successor().ready).toBe("writer");
});
it("closes resources while accepted writes and the frozen final frame are still pending", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  vi.mocked(f.ports.store.save).mockImplementationOnce(async (draft) => {
    entered.resolve();
    await release.promise;
    return f.store.saveSemanticDraft(draft);
  });
  f.core.captureTitle("Complete frozen frame");
  await entered.promise;
  const handle = f.core.captureRetirementRecovery()!;
  await expect(f.core.dispose()).resolves.toBeUndefined();
  expect(f.writer.active).toBe(true);
  expect(await f.successor().ready).toBe("occupied");
  const preserving = handle.persist();
  release.resolve();
  await preserving;
  expect(await f.row()).toMatchObject({ title: "Complete frozen frame" });
  expect(f.core.view.durableSequence).toBe(f.core.view.sequence);
  expect(f.writer.active).toBe(false);
});
it.each(["overbudget", "capture-failed"] as const)(
  "retains a terminal %s obligation without writing an older frame",
  async (kind) => {
    const f = await fixture();
    if (kind === "overbudget") f.core.captureTitle("x".repeat(40_001));
    const handle = f.core.captureRetirementRecovery({
      captureFailed: kind === "capture-failed",
    })!;
    await f.core.dispose();
    await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
    expect(await f.row()).toBeUndefined();
    expect(f.writer.active).toBe(true);
    expect(await f.successor().ready).toBe("occupied");
    if (kind === "overbudget")
      expect(f.core.exportJson()).toContain("x".repeat(40_001));
  },
);
it("has no new obligation for a fresh unchanged source or an unstarted Core", async () => {
  const f = await fixture();
  expect(f.core.captureRetirementRecovery()).toBeNull();
  await f.core.dispose();
  expect(f.writer.active).toBe(false);
  const fresh = new RitualEditorHostSessionV2(f.base, f.ports, {
    current: () => true,
    changed() {},
  });
  expect(fresh.captureRetirementRecovery()).toBeNull();
  await fresh.dispose();
});
it("preserves an exact pending HTTP operation without minting another ID", async () => {
  const f = await fixture();
  const saving = f.core.save(f.flush);
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledOnce());
  const pending = (await f.row())!.pending;
  f.core.captureTitle("Newer than the pending operation");
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  expect(await saving).toBe("inactive");
  const ids = vi.mocked(f.ports.operationId).mock.calls.length;
  await handle.persist();
  expect(await f.row()).toMatchObject({
    title: "Newer than the pending operation",
    pending,
  });
  expect(f.ports.operationId).toHaveBeenCalledTimes(ids);
  f.response.resolve({
    ok: false,
    code: "UNAVAILABLE",
    message: "Unavailable",
    retryable: true,
  });
});

it("rebases the frozen newest frame after a confirmation already queued before retirement", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  vi.mocked(f.ports.store.confirmAndRead!).mockImplementationOnce(
    async (receipt) => {
      entered.resolve();
      await release.promise;
      return f.store.confirmSemanticSaveAndRead(receipt);
    },
  );
  const saving = f.core.save(f.flush);
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledOnce());
  const revisionId = createUuidV7();
  f.response.resolve({
    ok: true,
    replayed: false,
    ritualId: f.base.ritualId,
    revisionId,
    version: 2,
    updatedAt: "2026-11-23T00:00:00.000Z",
  });
  await entered.promise;
  f.core.captureTitle("Physical final frame after HTTP");
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  const notifications = f.changed.mock.calls.length;
  // New reads are now fenced, but the accepted local atomic receipt can finish.
  f.ports.store.load = vi.fn(async () => {
    throw new Error("Retired editor scope");
  });
  const preserving = handle.persist();
  release.resolve();
  await preserving;
  expect(await saving).toBe("inactive");
  expect(await f.row()).toMatchObject({
    title: "Physical final frame after HTTP",
    baseRevisionId: revisionId,
    baseVersion: 2,
    pending: null,
  });
  expect(f.ports.store.load).not.toHaveBeenCalled();
  expect(f.changed).toHaveBeenCalledTimes(notifications);
  expect(f.core.view.phase).toBe("disposed");
});
it("keeps its writer and blocks after a late unsupported confirmation without notifying retired UI", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  vi.mocked(f.ports.store.confirmAndRead!).mockImplementationOnce(async () => {
    entered.resolve();
    await release.promise;
    return {
      status: "retained-unsupported",
      raw: { version: 99, bytes: "Synthetic future record" },
    };
  });
  const saving = f.core.save(f.flush);
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledOnce());
  f.response.resolve({
    ok: true,
    replayed: false,
    ritualId: f.base.ritualId,
    revisionId: createUuidV7(),
    version: 2,
    updatedAt: "2026-11-23T00:00:00.000Z",
  });
  await entered.promise;
  f.core.captureTitle("Preserve newer physical frame");
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  const notifications = f.changed.mock.calls.length;
  release.resolve();
  expect(await saving).toBe("inactive");
  await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
  expect(f.writer.active).toBe(true);
  expect(await f.successor().ready).toBe("occupied");
  expect(f.core.view.phase).toBe("disposed");
  expect(f.changed).toHaveBeenCalledTimes(notifications);
});
it("retains the existing durable slot when physical capture fails", async () => {
  const f = await fixture();
  f.core.captureTitle("Retain beside unknown publication");
  await f.writer.run(async () => {});
  const before = await f.row();
  const handle = f.core.captureRetirementRecovery({ captureFailed: true })!;
  await f.core.dispose();
  await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
  expect(await f.row()).toEqual(before);
  expect(f.writer.active).toBe(true);
});

it("keeps unknown publication bytes and blocks rather than retrying a destructive replacement", async () => {
  const f = await fixture();
  vi.mocked(f.ports.store.save).mockRejectedValueOnce(
    new Error("Synthetic quota"),
  );
  f.core.captureTitle("Final beside future publication");
  await f.writer.run(async () => {});
  const database = new Dexie(f.ports.store.namespace);
  database.version(3).stores({
    drafts: "[ownerId+ritualId]",
    publications: "[expectedActorId+ritualId]",
    confirmations: "[expectedActorId+ritualId]",
  });
  const future = {
    version: 99,
    expectedActorId: f.base.ownerId,
    ritualId: f.base.ritualId,
    payload: "Synthetic future bytes",
  };
  await database.table("publications").put(future);
  try {
    const handle = f.core.captureRetirementRecovery()!;
    await f.core.dispose();
    await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
    expect(
      await database
        .table("publications")
        .get([f.base.ownerId, f.base.ritualId]),
    ).toEqual(future);
    expect(await f.row()).toBeUndefined();
    expect(f.writer.active).toBe(true);
  } finally {
    database.close();
  }
});
it("does not reacquire after unexpected writer ownership loss", async () => {
  const f = await fixture();
  vi.mocked(f.ports.store.save).mockRejectedValueOnce(
    new Error("Synthetic quota"),
  );
  f.core.captureTitle("Memory retained after loss");
  await f.writer.run(async () => {});
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  f.lose();
  expect(await f.writer.ended).toBe("lost");
  await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
  expect(await f.row()).toBeUndefined();
  expect(f.core.exportJson()).toContain("Memory retained after loss");
});

it("marks loss before a queued final job as terminal on its first attempt", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  const barrier = f.writer.run(async () => {
    entered.resolve();
    await release.promise;
  });
  await entered.promise;
  f.core.captureTitle("Queued final capture");
  const handle = f.core.captureRetirementRecovery()!,
    run = vi.spyOn(f.writer, "run");
  const queued = { persist: vi.fn(handle.persist) },
    queue = new LockedRecoveryQueue();
  queue.add(queued);
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  f.lose();
  expect(await f.writer.ended).toBe("lost");
  release.resolve();
  await barrier;
  await queue.retry();
  expect(queue.state).toEqual({ pending: 1, saving: 0, failed: 1 });
  await queue.retry();
  expect(queued.persist).toHaveBeenCalledOnce();
  expect(await f.row()).toBeUndefined();
});

it("does not create an unsaved obligation for a clean occupied reader", async () => {
  const f = await fixture(),
    reader = new RitualEditorHostSessionV2(
      f.base,
      f.ports,
      { current: () => true, changed() {} },
      true,
    );
  await reader.start();
  expect(reader.view.phase).toBe("read-only");
  expect(reader.captureRetirementRecovery()).toBeNull();
  const queue = new LockedRecoveryQueue();
  expect(queue.state.pending).toBe(0);
  await reader.dispose();
  expect(f.writer.active).toBe(true);
});
it.each([false, true])(
  "keeps disposed phase when a clean late confirmation drains (retirement=%s)",
  async (capture) => {
    const f = await fixture(),
      entered = deferred(),
      release = deferred();
    vi.mocked(f.ports.store.confirmAndRead!).mockImplementationOnce(
      async (receipt) => {
        entered.resolve();
        await release.promise;
        return f.store.confirmSemanticSaveAndRead(receipt);
      },
    );
    const saving = f.core.save(f.flush);
    await vi.waitFor(() =>
      expect(f.ports.transport.save).toHaveBeenCalledOnce(),
    );
    f.response.resolve({
      ok: true,
      replayed: false,
      ritualId: f.base.ritualId,
      revisionId: createUuidV7(),
      version: 2,
      updatedAt: "2026-11-23T00:00:00.000Z",
    });
    await entered.promise;
    if (capture) expect(f.core.captureRetirementRecovery()).toBeNull();
    const closing = f.core.dispose(),
      notifications = f.changed.mock.calls.length;
    release.resolve();
    await closing;
    expect(await saving).toBe("inactive");
    expect(f.core.view.phase).toBe("disposed");
    expect(f.changed).toHaveBeenCalledTimes(notifications);
  },
);
it("blocks a non-atomic confirmation whose read failed before retirement", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  delete f.ports.store.confirmAndRead;
  f.ports.store.load = vi.fn(async () => {
    entered.resolve();
    await release.promise;
    throw new Error("Synthetic read failure after commit");
  });
  const saving = f.core.save(f.flush);
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledOnce());
  const revisionId = createUuidV7();
  f.response.resolve({
    ok: true,
    replayed: false,
    ritualId: f.base.ritualId,
    revisionId,
    version: 2,
    updatedAt: "2026-11-23T00:00:00.000Z",
  });
  await entered.promise;
  f.core.captureTitle("New memory after non-atomic commit");
  release.resolve();
  expect(await saving).toBe("local-error");
  const before = await f.row();
  expect(before).toMatchObject({
    baseVersion: 2,
    baseRevisionId: revisionId,
    pending: null,
  });
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
  expect(await f.row()).toEqual(before);
  expect(f.writer.active).toBe(true);
});
it("can preserve the exact pending request after an atomic confirmation rolls back", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  vi.mocked(f.ports.store.confirmAndRead!).mockImplementationOnce(async () => {
    entered.resolve();
    await release.promise;
    throw new Error("Synthetic atomic rollback");
  });
  const saving = f.core.save(f.flush);
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledOnce());
  const pending = (await f.row())!.pending;
  f.response.resolve({
    ok: true,
    replayed: false,
    ritualId: f.base.ritualId,
    revisionId: createUuidV7(),
    version: 2,
    updatedAt: "2026-11-23T00:00:00.000Z",
  });
  await entered.promise;
  f.core.captureTitle("Final after rolled back local receipt");
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  release.resolve();
  expect(await saving).toBe("inactive");
  await handle.persist();
  expect(await f.row()).toMatchObject({
    title: "Final after rolled back local receipt",
    baseVersion: f.base.baseVersion,
    baseRevisionId: f.base.baseRevisionId,
    pending,
  });
});
it("freezes capture authority as soon as retirement is captured", async () => {
  const f = await fixture();
  f.core.captureTitle("Frozen final value");
  const handle = f.core.captureRetirementRecovery()!;
  expect(f.core.captureTitle("Late input refused")).toBe(false);
  await handle.persist();
  expect(await f.row()).toMatchObject({ title: "Frozen final value" });
});

it("latches an uncertain fallback receipt inside its job before the queued final persist starts", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  delete f.ports.store.confirmAndRead;
  f.ports.store.load = vi.fn(async () => {
    entered.resolve();
    await release.promise;
    throw new Error("Synthetic post-commit load failure");
  });
  const saving = f.core.save(f.flush);
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledOnce());
  f.response.resolve({
    ok: true,
    replayed: false,
    ritualId: f.base.ritualId,
    revisionId: createUuidV7(),
    version: 2,
    updatedAt: "2026-11-23T00:00:00.000Z",
  });
  await entered.promise;
  const committed = await f.row();
  const writes = vi.mocked(f.ports.store.save).mock.calls.length;
  expect(committed).toMatchObject({ baseVersion: 2, pending: null });
  f.core.captureTitle("Captured before fallback read rejection");
  const handle = f.core.captureRetirementRecovery()!;
  await f.core.dispose();
  const run = vi.spyOn(f.writer, "run"),
    preserving = handle.persist();
  const refused =
    expect(preserving).rejects.toBeInstanceOf(RecoveryBlockedError);
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  release.resolve();
  await refused;
  expect(await saving).toBe("inactive");
  expect(await f.row()).toEqual(committed);
  expect(f.ports.store.save).toHaveBeenCalledTimes(writes);
  expect(f.writer.active).toBe(true);
});
