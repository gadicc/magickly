import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { createRitualRetirementV2Fixture } from "../../tests/fixtures/ritualEditorRetirementV2";
import { ritualHeldRecoveryPermission as grant } from "../../tests/fixtures/ritualHeldRecoveryV2";
import { createUuidV7 } from "../lib/ids";
import type {
  RitualPermissionRequestV1,
  RitualPermissionResponseV1,
} from "../offline/permissionContract";
import { LockedRecoveryQueue } from "../offline/recovery";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import { RetiredRitualEditorsV2 } from "./ritualRetiredRecoveryV2";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
async function fixture(
  overrides: Parameters<typeof createRitualRetirementV2Fixture>[0] = {},
  shared?: { queue: LockedRecoveryQueue; registry: RetiredRitualEditorsV2 },
) {
  const f = await createRitualRetirementV2Fixture(overrides);
  cleanup.push(f.dispose);
  vi.mocked(f.ports.store.save).mockRejectedValue(
    new Error("Synthetic full disk"),
  );
  f.core.captureTitle("Held Hebrew שלום and astral 😀");
  await f.writer.run(async () => {});
  const handle = f.core.captureRetirementRecovery()!,
    queue = shared?.queue ?? new LockedRecoveryQueue(),
    registry = shared?.registry ?? new RetiredRitualEditorsV2(queue);
  const previousIds = new Set(
    registry.has(f.base.ownerId, f.base.ritualId).map((entry) => entry.entryId),
  );
  queue.add(handle);
  registry.retain(f.core, handle);
  await f.core.dispose();
  await queue.retry();
  const entryId = registry
    .has(f.base.ownerId, f.base.ritualId)
    .find((entry) => !previousIds.has(entry.entryId))!.entryId;
  const verify = vi.fn(async (request: RitualPermissionRequestV1) =>
    grant(request),
  );
  let current = true;
  const access = registry.open(f.base.ownerId, f.base.ritualId, {
    verify,
    current: () => current,
  });
  const signal = () => new AbortController().signal;
  return {
    ...f,
    handle,
    queue,
    registry,
    entryId,
    verify,
    access,
    signal,
    retire: () => {
      current = false;
    },
  };
}
it("exposes only metadata, deduplicates Core identity, and prunes a durable success", async () => {
  const f = await fixture();
  f.registry.retain(f.core, f.handle);
  const rows = f.registry.has(f.base.ownerId, f.base.ritualId);
  expect(rows).toHaveLength(1);
  expect(Object.keys(rows[0]).sort()).toEqual([
    "entryId",
    "exportable",
    "status",
  ]);
  expect(rows[0]).toMatchObject({ exportable: true, status: "failed" });
  expect(f.registry.has(createUuidV7(), f.base.ritualId)).toEqual([]);
  vi.mocked(f.ports.store.save).mockImplementation(f.store.saveSemanticDraft);
  await f.queue.retry();
  expect(f.queue.state.pending).toBe(0);
  expect(f.registry.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
  expect(f.core.retirementInfo(f.handle)?.status).toBe("complete");
});
it("requires a fresh permission for each action and explicit saved-file acknowledgement before release", async () => {
  const f = await fixture();
  expect(await f.access.confirmSavedAndRelease(f.entryId, f.signal())).toBe(
    false,
  );
  expect(f.writer.active).toBe(true);
  const json = await f.access.exportJson(f.entryId, f.signal());
  expect(json).toContain("Held Hebrew שלום and astral 😀");
  expect(f.writer.active).toBe(true);
  expect(await f.access.confirmSavedAndRelease(f.entryId, f.signal())).toBe(
    true,
  );
  expect(f.verify).toHaveBeenCalledTimes(3);
  const requests = f.verify.mock.calls.map(([request]) => request);
  expect(new Set(requests.map((request) => request.requestId)).size).toBe(3);
  for (const request of requests)
    expect(request).toMatchObject({
      version: 1,
      expectedActorId: f.base.ownerId,
      ritualId: f.base.ritualId,
    });
  expect(f.queue.state.pending).toBe(0);
  expect(f.writer.active).toBe(false);
  expect(f.core.retirementInfo(f.handle)).toEqual({
    status: "resolved",
    exportable: false,
  });
  expect(f.core.view.capture).toBeNull();
  expect(f.core.view.pending).toBeNull();
  expect(f.core.document.nodes).toEqual([]);
  expect(() => f.core.exportJson()).toThrow("Held recovery is being resolved");
  expect(f.registry.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
});
it.each([
  "foreign-actor",
  "foreign-ritual",
  "nested-actor",
  "nested-ritual",
  "stale-nonce",
  "not-editor",
  "denied",
  "temporary",
] as const)("refuses %s without exporting or releasing", async (kind) => {
  const f = await fixture(),
    foreign = createUuidV7();
  f.verify.mockImplementation(async (request) => {
    const result = grant(request);
    if (result.kind !== "granted") throw new Error("Expected fixture grant");
    if (kind === "denied" || kind === "temporary")
      return {
        version: 1,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        ritualId: request.ritualId,
        kind: kind === "denied" ? "denied" : "temporarily-unavailable",
      };
    return {
      ...result,
      ...(kind === "foreign-actor" ? { ownerId: foreign } : {}),
      ...(kind === "foreign-ritual" ? { ritualId: foreign } : {}),
      ...(kind === "stale-nonce" ? { requestId: foreign } : {}),
      grant: {
        ...result.grant,
        ...(kind === "nested-actor" ? { ownerId: foreign } : {}),
        ...(kind === "nested-ritual" ? { ritualId: foreign } : {}),
        ...(kind === "not-editor" ? { sourceEdit: false } : {}),
      },
    };
  });
  expect(await f.access.exportJson(f.entryId, f.signal())).toBeNull();
  expect(await f.access.discard(f.entryId, f.signal())).toBe(false);
  expect(f.writer.active).toBe(true);
  expect(f.queue.state.pending).toBe(1);
});
it("drops a permission response after presentation retirement and does not re-verify when already retired", async () => {
  const f = await fixture(),
    response = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => response.promise);
  const exporting = f.access.exportJson(f.entryId, f.signal());
  await vi.waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  f.retire();
  response.resolve(grant(f.verify.mock.calls[0][0]));
  expect(await exporting).toBeNull();
  expect(await f.access.discard(f.entryId, f.signal())).toBe(false);
  expect(f.verify).toHaveBeenCalledOnce();
  expect(f.writer.active).toBe(true);
});
it("settles cancellation even if the permission verifier ignores abort", async () => {
  const f = await fixture(),
    never = deferred<RitualPermissionResponseV1>(),
    controller = new AbortController();
  f.verify.mockImplementation(async () => never.promise);
  const exporting = f.access.exportJson(f.entryId, controller.signal);
  await vi.waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  controller.abort();
  expect(await exporting).toBeNull();
  expect(f.writer.active).toBe(true);
  never.resolve(grant(f.verify.mock.calls[0][0]));
});
it("refuses an entry through a foreign scope before requesting permission", async () => {
  const f = await fixture(),
    wrong = f.registry.open(createUuidV7(), f.base.ritualId, {
      verify: f.verify,
      current: () => true,
    });
  expect(await wrong.exportJson(f.entryId, f.signal())).toBeNull();
  expect(await wrong.discard(f.entryId, f.signal())).toBe(false);
  expect(f.verify).not.toHaveBeenCalled();
});
it("keeps separate opaque IDs for multiple held instances in the same ritual", async () => {
  const a = await fixture(),
    b = await fixture(
      { ownerId: a.base.ownerId, ritualId: a.base.ritualId },
      a,
    );
  a.registry.retain(b.core, b.handle);
  const rows = a.registry.has(a.base.ownerId, a.base.ritualId);
  expect(rows).toHaveLength(2);
  expect(new Set(rows.map((row) => row.entryId)).size).toBe(2);
  expect(rows.every((row) => !row.entryId.includes("Held"))).toBe(true);
  expect(await a.access.discard(a.entryId, a.signal())).toBe(true);
  expect(a.registry.has(a.base.ownerId, a.base.ritualId)).toHaveLength(1);
  expect(b.writer.active).toBe(true);
});
it("offers no export or saved-file release for a capture-less obligation", async () => {
  const f = await fixture(),
    core = new RitualEditorHostSessionV2(f.base, f.ports, {
      current: () => true,
      changed() {},
    });
  const handle = core.captureRetirementRecovery({ captureFailed: true })!;
  f.registry.retain(core, handle);
  await core.dispose();
  await f.queue.retry();
  const row = f.registry
    .has(f.base.ownerId, f.base.ritualId)
    .find((entry) => entry.entryId !== f.entryId)!;
  expect(row).toMatchObject({ exportable: false, status: "blocked" });
  expect(await f.access.exportJson(row.entryId, f.signal())).toBeNull();
  expect(await f.access.confirmSavedAndRelease(row.entryId, f.signal())).toBe(
    false,
  );
  expect(await f.access.discard(row.entryId, f.signal())).toBe(true);
  expect(f.writer.active).toBe(true);
});
it("never deletes retained future recovery when explicitly releasing held memory", async () => {
  const f = await fixture(),
    database = new Dexie(f.ports.store.namespace);
  database.version(3).stores({
    drafts: "[ownerId+ritualId]",
    publications: "[expectedActorId+ritualId]",
    confirmations: "[expectedActorId+ritualId]",
  });
  const future = {
    ownerId: f.base.ownerId,
    ritualId: f.base.ritualId,
    version: 99,
    bytes: "Synthetic future recovery",
  };
  await database.table("drafts").put(future);
  try {
    expect(await f.access.discard(f.entryId, f.signal())).toBe(true);
    expect(
      await database.table("drafts").get([f.base.ownerId, f.base.ritualId]),
    ).toEqual(future);
    expect(f.queue.state.pending).toBe(0);
    expect(f.writer.active).toBe(false);
  } finally {
    database.close();
  }
});
it("waits an in-flight persistence attempt before explicit release and clears the queue afterwards", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  vi.mocked(f.ports.store.save).mockImplementation(async (draft) => {
    entered.resolve();
    await release.promise;
    return f.store.saveSemanticDraft(draft);
  });
  const retry = f.queue.retry();
  await entered.promise;
  const discarded = f.access.discard(f.entryId, f.signal());
  await vi.waitFor(() =>
    expect(f.core.retirementInfo(f.handle)?.status).toBe("resolving"),
  );
  expect(() => f.core.exportJson()).toThrow("Held recovery is being resolved");
  expect(f.writer.active).toBe(true);
  expect(await f.successor().ready).toBe("occupied");
  release.resolve();
  await retry;
  expect(await discarded).toBe(true);
  expect(f.queue.state.pending).toBe(0);
  expect(f.registry.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
  expect(f.writer.active).toBe(false);
});
it("finishes an already-authorized local release after presentation retirement without publishing success", async () => {
  const f = await fixture(),
    entered = deferred(),
    release = deferred();
  const job = f.writer.run(async () => {
    entered.resolve();
    await release.promise;
  });
  await entered.promise;
  const discarded = f.access.discard(f.entryId, f.signal());
  await vi.waitFor(() =>
    expect(f.core.retirementInfo(f.handle)?.status).toBe("resolving"),
  );
  f.retire();
  release.resolve();
  await job;
  expect(await discarded).toBe(false);
  expect(f.queue.state.pending).toBe(0);
  expect(f.registry.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
});

it("refuses foreign handles and does not expose the retained Core", async () => {
  const f = await fixture(),
    foreign = { persist: async () => {} };
  expect(() => f.registry.retain(f.core, foreign)).toThrow(
    "Foreign recovery handle",
  );
  await expect(f.core.resolveRetirementRecovery(foreign)).rejects.toThrow(
    "Foreign recovery handle",
  );
  expect(f.registry.has(f.base.ownerId, f.base.ritualId)).toHaveLength(1);
  expect(f.writer.active).toBe(true);
});
it("does not export while another fresh action is resolving the same held copy", async () => {
  const f = await fixture(),
    exportReply = deferred<RitualPermissionResponseV1>(),
    entered = deferred(),
    release = deferred();
  f.verify.mockImplementationOnce(async () => exportReply.promise);
  const exporting = f.access.exportJson(f.entryId, f.signal());
  await vi.waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  const job = f.writer.run(async () => {
    entered.resolve();
    await release.promise;
  });
  await entered.promise;
  const discarded = f.access.discard(f.entryId, f.signal());
  await vi.waitFor(() =>
    expect(f.core.retirementInfo(f.handle)?.status).toBe("resolving"),
  );
  exportReply.resolve(grant(f.verify.mock.calls[0][0]));
  expect(await exporting).toBeNull();
  release.resolve();
  await job;
  expect(await discarded).toBe(true);
});
it("does not begin verification if its current check retires the signal", async () => {
  const f = await fixture(),
    controller = new AbortController();
  const access = f.registry.open(f.base.ownerId, f.base.ritualId, {
    verify: f.verify,
    current: () => {
      controller.abort();
      return true;
    },
  });
  expect(await access.exportJson(f.entryId, controller.signal)).toBeNull();
  expect(f.verify).not.toHaveBeenCalled();
});

it("keeps the held copy exportable and retryable after local release fails", async () => {
  const f = await fixture();
  vi.spyOn(f.writer, "dispose").mockRejectedValueOnce(
    new Error("Synthetic release failure"),
  );
  await expect(f.access.discard(f.entryId, f.signal())).resolves.toBe(false);
  const info = f.core.retirementInfo(f.handle)!;
  expect(info.status).not.toBe("resolving");
  expect(info.status).not.toBe("resolved");
  expect(info.exportable).toBe(true);
  expect(f.registry.has(f.base.ownerId, f.base.ritualId)).toHaveLength(1);
  expect(f.queue.state.pending).toBe(1);
  expect(await f.access.exportJson(f.entryId, f.signal())).toContain(
    "Held Hebrew שלום and astral 😀",
  );
  expect(f.writer.active).toBe(true);
  expect(await f.access.discard(f.entryId, f.signal())).toBe(true);
  expect(f.queue.state.pending).toBe(0);
});

it("exports a physical-only manual copy but refuses saved-file acknowledgement until explicit discard", async () => {
  const f = await fixture();
  expect(f.core.retainPhysicalTitle("Newer physical title", true)).toBe(true);
  const json = await f.access.exportJson(f.entryId, f.signal());
  expect(JSON.parse(json!)).toMatchObject({
    version: 3,
    complete: false,
    physical: [{ surface: "title", text: "Newer physical title" }],
  });
  expect(await f.access.confirmSavedAndRelease(f.entryId, f.signal())).toBe(
    false,
  );
  expect(f.writer.active).toBe(true);
  expect(await f.access.discard(f.entryId, f.signal())).toBe(true);
  expect(f.writer.active).toBe(false);
});

it("rechecks late physical incompleteness after saved-file verification before releasing", async () => {
  const f = await fixture();
  const first = await f.access.exportJson(f.entryId, f.signal());
  expect(JSON.parse(first!).complete).toBe(true);
  const pending = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => pending.promise);
  const release = f.access.confirmSavedAndRelease(f.entryId, f.signal());
  await vi.waitFor(() => expect(f.verify).toHaveBeenCalledTimes(2));
  f.core.retainPhysicalTitle("Late unsettled title", true);
  pending.resolve(grant(f.verify.mock.calls[1][0]));
  expect(await release).toBe(false);
  expect(f.writer.active).toBe(true);
  expect(f.queue.state.pending).toBe(1);
});

it("requires a fresh download after an additional complete physical snapshot changes the file", async () => {
  const f = await fixture();
  await f.access.exportJson(f.entryId, f.signal());
  f.core.retainPhysicalTitle("Held Hebrew שלום and astral 😀");
  expect(f.core.exportRetirementJson(f.handle).complete).toBe(true);
  expect(await f.access.confirmSavedAndRelease(f.entryId, f.signal())).toBe(
    false,
  );
  expect(f.writer.active).toBe(true);
  await f.access.exportJson(f.entryId, f.signal());
  expect(await f.access.confirmSavedAndRelease(f.entryId, f.signal())).toBe(
    true,
  );
});
