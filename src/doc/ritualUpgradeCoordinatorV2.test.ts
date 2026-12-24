import { readRitualUpgradeOperationV2 } from "./ritualUpgradeOperationV2";
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import { createUuidV7 } from "../lib/ids";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import {
  type RitualUpgradeCoordinatorOptionsV2,
  type RitualUpgradeCoordinatorPortsV2,
  RitualUpgradeCoordinatorV2,
  type RitualUpgradeLocalRecoveryV2,
} from "./ritualUpgradeCoordinatorV2";
import {
  createRitualUpgradeOperationV2Store,
  RITUAL_UPGRADE_OPERATION_DATABASE_V2,
} from "./ritualUpgradeOperationV2Store";
import * as conversion from "./ritualUpgradeV2";
import {
  parseSqlSemanticSourceDeliveryV2,
  type SqlSemanticSourceRequestV2,
  type SqlSemanticSourceV2,
} from "./sqlSemanticSourceV2Contract";
import { SQL_RITUAL_WRITE_MESSAGES } from "./sqlWriteContract";

const supportedPending = readRitualUpgradeOperationV2(
  historic.pending,
  historic.pending.ownerId,
  historic.pending.ritualId,
)!;
const controllers: RitualUpgradeCoordinatorV2[] = [];
const stores: { close(): void }[] = [];
const names: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const controller of controllers.splice(0)) await controller.dispose();
  for (const store of stores.splice(0)) store.close();
  for (const name of names.splice(0)) await Dexie.delete(name);
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture(timeoutMs = 1000) {
  const scope = {
    ownerId: historic.pending.ownerId,
    ritualId: historic.pending.ritualId,
  };
  const name =
    RITUAL_UPGRADE_OPERATION_DATABASE_V2 + ":coordinator-" + createUuidV7();
  names.push(name);
  const store = createRitualUpgradeOperationV2Store(name);
  stores.push(store);
  const raw = new Dexie(name);
  raw.version(1).stores({ operations: "[ownerId+ritualId]" });
  stores.push(raw);
  let active = true,
    insideJob = 0;
  let lose = () => {};
  let source: SqlSemanticSourceV2 = {
    title: "Synthetic saved ritual",
    revisionId: historic.pending.baseRevisionId,
    parentVersion: 7,
    sourceFormat: "magickli-semantic-json",
    sourceFormatVersion: "1",
    source: historic.pending.originalSource,
  };
  let local: RitualUpgradeLocalRecoveryV2 = {
    v1Draft: undefined,
    v1Publication: undefined,
    v2Draft: undefined,
    v2Publication: undefined,
  };
  const namespace = "magickli-semantic-editor-v2:coordinator-" + createUuidV7();
  const receipts = new Map<
    string,
    {
      ok: true;
      replayed: boolean;
      ritualId: string;
      revisionId: string;
      version: number;
      updatedAt: string;
    }
  >();
  const accept = (
    request: Parameters<RitualUpgradeCoordinatorPortsV2["save"]>[0],
  ) => {
    const previous = receipts.get(request.operationId);
    if (previous) return { ...previous, replayed: true };
    const result = {
      ok: true as const,
      replayed: false,
      ritualId: request.ritualId,
      revisionId: createUuidV7(),
      version: request.expectedVersion + 1,
      updatedAt: "2026-11-23T12:00:00.000Z",
    };
    receipts.set(request.operationId, result);
    source = {
      ...source,
      revisionId: result.revisionId,
      parentVersion: result.version,
      sourceFormatVersion: "2",
      source: request.source,
      ...(request.title !== undefined ? { title: request.title } : {}),
    };
    return result;
  };
  const delivery = (request: SqlSemanticSourceRequestV2) => {
    const f = semanticSourceFixture(source.sourceFormatVersion);
    if (f.permission.kind !== "granted") throw Error("Expected fixture grant");
    const permission = {
      ...f.permission,
      requestId: request.requestId,
      ownerId: scope.ownerId,
      ritualId: scope.ritualId,
      grant: {
        ...f.permission.grant,
        ownerId: scope.ownerId,
        ritualId: scope.ritualId,
      },
      editor: {
        currentRevisionId: source.revisionId,
        parentVersion: source.parentVersion,
      },
    };
    return parseSqlSemanticSourceDeliveryV2(
      request,
      {
        version: 2,
        requestId: request.requestId,
        ownerId: scope.ownerId,
        ritualId: scope.ritualId,
        permission,
        source,
      },
      { status: 200, sameOrigin: true, uncached: true },
    );
  };
  const ports: RitualUpgradeCoordinatorPortsV2 = {
    store,
    locals: {
      namespace,
      inspect: vi.fn(async (ownerId, ritualId) => {
        expect([ownerId, ritualId]).toEqual([scope.ownerId, scope.ritualId]);
        expect(insideJob).toBe(1);
        return structuredClone(local);
      }),
    },
    createWriter: vi.fn((key) => {
      expect(key).toBe(
        ritualEditorWriterNameV2(namespace, scope.ownerId, scope.ritualId),
      );
      const lost = deferred<void>();
      lose = () => lost.resolve();
      const writer = new RitualDraftWriterV2(key, {
        request: async (_key, _options, callback) =>
          Promise.race([
            callback({}),
            lost.promise.then(() => {
              throw Error("Synthetic writer ownership loss");
            }),
          ]),
      });
      return {
        ready: writer.ready,
        ended: writer.ended,
        get active() {
          return writer.active;
        },
        get failure() {
          return writer.failure;
        },
        run: (job) =>
          writer.run(async () => {
            insideJob++;
            try {
              return await job();
            } finally {
              insideJob--;
            }
          }),
        dispose: () => writer.dispose(),
      };
    }),
    source: vi.fn(async (request) => {
      expect(insideJob).toBe(0);
      return delivery(request);
    }),
    save: vi.fn(async (request) => {
      expect(insideJob).toBe(0);
      const committed = (await store.loadRaw(
        scope.ownerId,
        scope.ritualId,
      )) as { state: string; request: unknown };
      expect(committed.state).toBe("pending");
      expect(committed.request).toEqual(request);
      return accept(request);
    }),
    id: createUuidV7,
    now: () => 123,
  };
  const create = (options: Partial<RitualUpgradeCoordinatorOptionsV2> = {}) => {
    const controller = new RitualUpgradeCoordinatorV2(scope, ports, {
      current: () => active,
      changed() {},
      timeoutMs,
      ...options,
    });
    controllers.push(controller);
    return controller;
  };
  const controller = create();
  const prepared = conversion.prepareRitualUpgradeV2(source.source);
  if (prepared.status !== "prepared") throw Error("Invalid fixture source");
  const reviewed = {
    baseRevisionId: source.revisionId,
    baseVersion: source.parentVersion,
    originalSource: source.source,
    candidateSource: prepared.documentJson,
  };
  return {
    scope,
    store,
    raw: raw.table("operations"),
    controller,
    ports,
    create,
    reviewed,
    accept,
    delivery,
    get source() {
      return source;
    },
    set source(value: SqlSemanticSourceV2) {
      source = value;
    },
    get local() {
      return local;
    },
    set local(value: RitualUpgradeLocalRecoveryV2) {
      local = value;
    },
    deactivate() {
      active = false;
    },
    loseOwnership() {
      lose();
    },
  };
}

it("persists before HTTP, confirms durably, and hands off only a new server fetch after releasing ownership", async () => {
  const f = fixture();
  const clear = vi.spyOn(f.store, "clearConfirmedExact");
  await f.controller.start();
  expect(f.controller.view).toMatchObject({ phase: "review", canBegin: true });
  await f.controller.begin(f.reviewed);
  expect(f.controller.view).toMatchObject({
    phase: "confirmed",
    canRetry: false,
  });
  const operation = f.controller.view.operation!;
  expect(operation.state).toBe("confirmed");
  expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
    operation,
  );
  f.source = {
    ...f.source,
    parentVersion: 9,
    revisionId: createUuidV7(),
    source: f.source.source + "\r\n ",
  };
  const handoff = await f.controller.handoff();
  expect(handoff?.source).toEqual(f.source);
  expect(handoff?.source?.source).not.toBe(operation.request.source);
  expect(f.controller.view.phase).toBe("handoff");
  expect(clear).not.toHaveBeenCalled();
  expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
    operation,
  );
  // A successor with the exact same lock key can now acquire it.
  const next = f.create();
  await next.start();
  expect(next.view.phase).toBe("confirmed");
});

it.each(Object.entries(SQL_RITUAL_WRITE_MESSAGES))(
  "keeps exact pending recovery on %s",
  async (code, message) => {
    const f = fixture();
    f.ports.save = vi.fn(async () => ({
      ok: false,
      code,
      message,
      retryable: code === "RETRYABLE" || code === "UNAVAILABLE",
    }));
    await f.controller.start();
    await f.controller.begin(f.reviewed);
    expect(f.controller.view).toMatchObject({
      phase: "pending",
      canRetry: true,
    });
    expect(f.controller.view.lastSave).toMatchObject({ ok: false, code });
    const row = await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId);
    expect(row).toEqual(f.controller.view.operation);
    expect((row as { request: { source: string } }).request.source).toBe(
      f.reviewed.candidateSource,
    );
  },
);

it("retains an unknown commit across timeout/disposal/reload and retries verbatim without the current converter", async () => {
  const f = fixture();
  const entered = deferred<void>();
  const late = deferred<unknown>();
  let accepted: unknown;
  f.ports.save = vi.fn(async (request) => {
    accepted = f.accept(request);
    entered.resolve();
    return late.promise;
  });
  await f.controller.start();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const beginning = f.controller.begin(f.reviewed);
  await entered.promise;
  await vi.advanceTimersByTimeAsync(1001);
  await beginning;
  vi.useRealTimers();
  expect(f.controller.view.phase).toBe("pending");
  const pending = f.controller.view.operation!;
  await f.controller.dispose();
  late.resolve(accepted);
  await Promise.resolve();
  expect(
    (
      (await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("pending");
  const next = f.create();
  await next.start();
  expect(next.view.phase).toBe("pending");
  const prepare = vi
    .spyOn(conversion, "prepareRitualUpgradeV2")
    .mockImplementation(() => {
      throw Error("No current conversion during retry");
    });
  f.ports.save = vi.fn(async (request) => {
    expect(request).toEqual(pending.request);
    return f.accept(request);
  });
  await next.retry();
  expect(next.view.phase).toBe("confirmed");
  expect(prepare).not.toHaveBeenCalled();
  expect(next.view.operation?.request).toEqual(pending.request);
});

it.each(["v1Draft", "v1Publication"] as const)(
  "requires explicit acknowledgement to exclude and keep %s",
  async (field) => {
    const f = fixture();
    f.local = {
      ...f.local,
      [field]: {
        sourceDirty: false,
        sourceBuffer: "Unparsed earlier local work",
      },
    };
    const original = structuredClone(f.local);
    await f.controller.start();
    await f.controller.begin(f.reviewed);
    expect(f.controller.view.phase).toBe("legacy-review");
    expect(
      await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
    ).toBeUndefined();
    expect(f.ports.save).not.toHaveBeenCalled();
    expect(
      f.controller.acknowledgeLegacy(f.controller.recovery()!.local!),
    ).toBe("acknowledged");
    await f.controller.begin(f.reviewed);
    expect(f.controller.view.phase).toBe("confirmed");
    expect(f.local).toEqual(original);
  },
);

it.each(["v2Draft", "v2Publication"] as const)(
  "refuses an occupied %s without inserting an operation",
  async (field) => {
    const f = fixture();
    f.local = { ...f.local, [field]: null };
    await f.controller.start();
    await f.controller.begin(f.reviewed);
    expect(f.controller.view).toMatchObject({
      phase: "recovery",
      issue: "destination",
    });
    expect(
      await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
    ).toBeUndefined();
    expect(f.ports.save).not.toHaveBeenCalled();
  },
);

it("does not insert or save when the title is unusable, while preserving source recovery", async () => {
  const f = fixture();
  f.source = { ...f.source, title: "x".repeat(501) };
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view).toMatchObject({
    phase: "review",
    issue: "title",
    canBegin: true,
  });
  expect(f.controller.view.source?.source).toBe(f.reviewed.originalSource);
  expect(f.controller.view.source?.title).toBeNull();
  expect(
    await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it.each(["", "  Chosen\r\nשלום 🌍  ", "🌍".repeat(250)])(
  "retains and hands off an explicitly repaired title from the refetched saved head (%#)",
  async (replacementTitle) => {
    const f = fixture();
    f.source = { ...f.source, title: null };
    await f.controller.start();
    await f.controller.begin({ ...f.reviewed, replacementTitle });
    expect(f.controller.view.operation).toMatchObject({
      version: 2,
      state: "confirmed",
      request: { title: replacementTitle },
    });
    const reads = vi.mocked(f.ports.source).mock.calls.length;
    const delivery = await f.controller.handoff();
    expect(delivery?.source?.title).toBe(replacementTitle);
    expect(vi.mocked(f.ports.source).mock.calls.length).toBe(reads + 1);
  },
);

it.each([undefined, null, "x".repeat(501), "\ud800", "\0"])(
  "refuses invalid explicit title choices without local insertion or HTTP (%#)",
  async (replacementTitle) => {
    const f = fixture();
    f.source = { ...f.source, title: null };
    await f.controller.start();
    await f.controller.begin({
      ...f.reviewed,
      replacementTitle,
    } as unknown as Parameters<typeof f.controller.begin>[0]);
    expect(f.controller.view).toMatchObject({
      phase: "review",
      issue: "title",
      operation: null,
    });
    expect(
      await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
    ).toBeUndefined();
    expect(f.ports.save).not.toHaveBeenCalled();
  },
);

it("does not turn a normal source-only upgrade into a title rename", async () => {
  const f = fixture();
  await f.controller.start();
  await f.controller.begin({
    ...f.reviewed,
    replacementTitle: "Unexpected rename",
  });
  expect(f.controller.view).toMatchObject({
    phase: "recovery",
    issue: "changed",
    canBegin: false,
  });
  expect(
    await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("captures a title before a fresh read, preserves it across legacy review and retries the exact unconfirmed request", async () => {
  const f = fixture();
  f.source = { ...f.source, title: null };
  f.local = { ...f.local, v1Draft: { sourceBuffer: "Earlier local work" } };
  await f.controller.start();
  const review = { ...f.reviewed, replacementTitle: "Chosen" };
  await f.controller.begin(review);
  expect(f.controller.view.phase).toBe("legacy-review");
  expect(f.controller.acknowledgeLegacy(f.controller.recovery()!.local!)).toBe(
    "acknowledged",
  );
  const nextRead = deferred<void>();
  f.ports.source = vi.fn(async (request) => {
    await nextRead.promise;
    return f.delivery(request);
  });
  f.ports.save = vi.fn(async () => null);
  const saving = f.controller.begin(review);
  review.replacementTitle = "Changed after click";
  nextRead.resolve();
  await saving;
  const request = f.controller.view.operation!.request;
  expect(request.title).toBe("Chosen");
  expect(f.controller.view.phase).toBe("pending");
  f.ports.save = vi.fn(async (actual) => f.accept(actual));
  await f.controller.retry();
  expect(f.ports.save).toHaveBeenCalledExactlyOnceWith(
    request,
    expect.any(AbortSignal),
  );
  expect(f.controller.view.operation).toMatchObject({
    state: "confirmed",
    request: { title: "Chosen" },
  });
});

it("refuses title drift or account retirement before inserting a repair", async () => {
  for (const retire of [false, true]) {
    const f = fixture();
    f.source = { ...f.source, title: null };
    await f.controller.start();
    if (retire) f.deactivate();
    else f.source = { ...f.source, title: "Someone else repaired it" };
    await f.controller.begin({ ...f.reviewed, replacementTitle: "Chosen" });
    expect(
      await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
    ).toBeUndefined();
    expect(f.ports.save).not.toHaveBeenCalled();
  }
});

it("refuses title choice getters without evaluating them", async () => {
  const f = fixture();
  f.source = { ...f.source, title: null };
  await f.controller.start();
  const getter = vi.fn(() => "Chosen");
  const review = { ...f.reviewed };
  Object.defineProperty(review, "replacementTitle", {
    enumerable: true,
    get: getter,
  });
  await f.controller.begin(review);
  expect(getter).not.toHaveBeenCalled();
  expect(f.controller.view).toMatchObject({
    phase: "recovery",
    issue: "changed",
    canBegin: false,
  });
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("keeps a refreshed null-title Source1 available for explicit repair review", async () => {
  const f = fixture();
  f.source = { ...f.source, title: null };
  await f.controller.start();
  await f.controller.refresh();
  expect(f.controller.view).toMatchObject({
    phase: "review",
    issue: "title",
    canBegin: true,
    operation: null,
  });
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("refetches and refuses a changed saved parent without silently rebuilding the reviewed candidate", async () => {
  const f = fixture();
  await f.controller.start();
  f.source = { ...f.source, parentVersion: 8, revisionId: createUuidV7() };
  await f.controller.begin(f.reviewed);
  expect(f.controller.view).toMatchObject({
    phase: "recovery",
    issue: "changed",
  });
  expect(
    await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it.each([
  historic.pending,
  historic.confirmed,
  { ...historic.pending, version: 99 },
])(
  "routes an existing slot before reading source or opening an editor (%#)",
  async (row) => {
    const f = fixture();
    await f.raw.put(row);
    await f.controller.start();
    expect(f.controller.view.phase).toBe(
      row === historic.pending
        ? "pending"
        : row === historic.confirmed
          ? "confirmed"
          : "recovery",
    );
    expect(f.ports.source).not.toHaveBeenCalled();
    expect(f.ports.save).not.toHaveBeenCalled();
    expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
      row,
    );
  },
);

it("does not send after a committed local insertion finishes across disposal", async () => {
  const f = fixture();
  const committed = deferred<void>(),
    finish = deferred<void>();
  const insert = f.store.insertIfAbsent;
  vi.spyOn(f.store, "insertIfAbsent").mockImplementationOnce(async (input) => {
    const pending = await insert(input);
    committed.resolve();
    await finish.promise;
    return pending;
  });
  await f.controller.start();
  const beginning = f.controller.begin(f.reviewed);
  await committed.promise;
  const closing = f.controller.dispose();
  finish.resolve();
  await Promise.all([beginning, closing]);
  expect(f.ports.save).not.toHaveBeenCalled();
  expect(
    (
      (await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("pending");
  expect(f.controller.view).toMatchObject({
    phase: "disposed",
    operation: null,
    source: null,
  });
});

it("drops a late acknowledgement after the authorized load changes", async () => {
  const f = fixture();
  const entered = deferred<void>(),
    answer = deferred<unknown>();
  f.ports.save = vi.fn(async (request) => {
    const result = f.accept(request);
    entered.resolve();
    return answer.promise.then(() => result);
  });
  await f.controller.start();
  const beginning = f.controller.begin(f.reviewed);
  await entered.promise;
  f.deactivate();
  answer.resolve(undefined);
  await beginning;
  expect(
    (
      (await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("pending");
  expect(f.controller.view).toMatchObject({
    phase: "disposed",
    operation: null,
    source: null,
  });
  expect(f.controller.recovery()).toBeNull();
});

it("aborts a network wait on real writer loss and retains the durable pending request", async () => {
  const f = fixture();
  const entered = deferred<void>(),
    never = deferred<unknown>();
  f.ports.save = vi.fn(async () => {
    entered.resolve();
    return never.promise;
  });
  await f.controller.start();
  const beginning = f.controller.begin(f.reviewed);
  await entered.promise;
  f.loseOwnership();
  await beginning;
  expect(f.controller.view).toMatchObject({
    phase: "read-only",
    issue: "ownership",
    canRetry: false,
  });
  expect(
    (
      (await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("pending");
});

it("does not create two operations from concurrent Save actions", async () => {
  const f = fixture();
  await f.controller.start();
  const source = f.ports.source,
    gate = deferred<void>();
  f.ports.source = vi.fn(async (request, signal) => {
    await gate.promise;
    return source(request, signal);
  });
  const one = f.controller.begin(f.reviewed),
    two = f.controller.begin(f.reviewed);
  gate.resolve();
  await Promise.all([one, two]);
  expect(f.ports.source).toHaveBeenCalledTimes(1);
  expect(f.ports.save).toHaveBeenCalledTimes(1);
  expect(f.controller.view.phase).toBe("confirmed");
});

it("never infers a pending operation's acceptance from a matching saved V2 head", async () => {
  const f = fixture();
  await f.raw.put(historic.pending);
  f.source = {
    ...f.source,
    sourceFormatVersion: "2",
    source: historic.pending.request.source,
    parentVersion: 8,
    revisionId: historic.confirmed.outcome.revisionId,
  };
  await f.controller.start();
  expect(await f.controller.handoff()).toBeNull();
  expect(f.controller.view.phase).toBe("pending");
  expect(f.ports.source).not.toHaveBeenCalled();
  expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
    historic.pending,
  );
});

it("treats a null source response as unavailable without fallback or a new operation", async () => {
  const f = fixture();
  f.ports.source = vi.fn(async () => null);
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view).toMatchObject({
    phase: "unavailable",
    canBegin: false,
  });
  expect(f.ports.save).not.toHaveBeenCalled();
  expect(
    await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
});

it("redacts UI recovery on complete bound source denial while retaining the durable pending operation", async () => {
  const f = fixture();
  await f.raw.put(historic.pending);
  await f.controller.start();
  f.ports.source = vi.fn(async (request) => ({
    permission: {
      version: 1 as const,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      kind: "denied" as const,
    },
    source: null,
  }));
  await f.controller.refresh();
  expect(f.controller.view).toMatchObject({
    phase: "access-changed",
    operation: null,
    source: null,
    canRetry: false,
  });
  expect(f.controller.recovery()).toBeNull();
  expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
    historic.pending,
  );
});

it("does not manufacture revocation from a foreign denial", async () => {
  const f = fixture();
  await f.raw.put(historic.pending);
  await f.controller.start();
  f.ports.source = vi.fn(async (request) => ({
    permission: {
      version: 1 as const,
      requestId: request.requestId,
      ownerId: createUuidV7(),
      ritualId: request.ritualId,
      kind: "denied" as const,
    },
    source: null,
  }));
  await f.controller.refresh();
  expect(f.controller.view.phase).toBe("pending");
  expect(f.controller.recovery()).not.toBeNull();
  expect(f.controller.view.operation).toEqual(historic.pending);
});

it("rereads confirmation after a refused exact transition instead of treating it as failure", async () => {
  const f = fixture();
  const mark = f.store.markConfirmedExact;
  vi.spyOn(f.store, "markConfirmedExact").mockImplementationOnce(
    async (pending, response) => {
      expect(await mark(pending, response)).toBe(true);
      return false;
    },
  );
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("confirmed");
  expect(
    (
      (await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("confirmed");
});

it("forgets only an explicit supported exact row and performs no automatic replacement Save", async () => {
  const f = fixture();
  f.ports.save = vi.fn(async () => undefined);
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("pending");
  expect(
    await f.controller.forget(f.controller.view.operation ?? supportedPending),
  ).toBe(true);
  expect(f.controller.view.phase).toBe("review");
  expect(
    await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
  expect(f.ports.save).toHaveBeenCalledTimes(1);
});

it("preserves an unknown future record when Forget is requested", async () => {
  const f = fixture();
  const future = { ...historic.pending, version: 99 };
  await f.raw.put(future);
  await f.controller.start();
  const discard = vi.spyOn(f.store, "discardExact");
  expect(
    await f.controller.forget(f.controller.view.operation ?? supportedPending),
  ).toBe(false);
  expect(discard).not.toHaveBeenCalled();
  expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
    future,
  );
});

it("does not clear a newer supported confirmation from a stale Forget review", async () => {
  const f = fixture();
  f.ports.save = vi.fn(async () => undefined);
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  const pending = f.controller.view.operation!;
  expect(
    await f.store.markConfirmedExact(pending, f.accept(pending.request)),
  ).toBe(true);
  expect(
    await f.controller.forget(f.controller.view.operation ?? supportedPending),
  ).toBe(false);
  expect(f.controller.view.phase).toBe("confirmed");
  expect(
    (
      (await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)) as {
        state: string;
      }
    ).state,
  ).toBe("confirmed");
});

it("routes an already saved V2 source without inventing an upgrade confirmation", async () => {
  const f = fixture();
  f.source = {
    ...f.source,
    sourceFormatVersion: "2",
    source: f.reviewed.candidateSource,
  };
  await f.controller.start();
  expect(f.controller.view).toMatchObject({
    phase: "saved",
    operation: null,
    canBegin: false,
  });
  expect((await f.controller.handoff())?.source?.source).toBe(
    f.reviewed.candidateSource,
  );
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("does not inspect local stores or fetch source when the writer is busy", async () => {
  const f = fixture();
  await f.controller.start();
  vi.mocked(f.ports.source).mockClear();
  const load = vi.spyOn(f.store, "loadRaw");
  const next = f.create();
  await next.start();
  expect(next.view).toMatchObject({ phase: "read-only", issue: "ownership" });
  expect(next.recovery()?.local).toBeNull();
  expect(load).not.toHaveBeenCalled();
  expect(f.ports.source).not.toHaveBeenCalled();
});

it("bounds a source port that ignores abort without manufacturing a denial", async () => {
  const f = fixture();
  const entered = deferred<void>();
  f.ports.source = vi.fn(async () => {
    entered.resolve();
    return new Promise<never>(() => {});
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const starting = f.controller.start();
  await entered.promise;
  await vi.advanceTimersByTimeAsync(1001);
  await starting;
  expect(f.controller.view).toMatchObject({
    phase: "unavailable",
    source: null,
  });
  expect(f.controller.recovery()).not.toBeNull();
});

it.each(["authentication-required", "source-edit-denied"] as const)(
  "redacts and releases ownership after %s",
  async (kind) => {
    const f = fixture();
    await f.raw.put(historic.pending);
    await f.controller.start();
    f.ports.source = vi.fn<RitualUpgradeCoordinatorPortsV2["source"]>(
      async (request) => {
        if (kind === "authentication-required")
          return {
            permission: {
              version: 1,
              requestId: request.requestId,
              ownerId: request.expectedActorId,
              ritualId: request.ritualId,
              kind,
            },
            source: null,
          };
        const value = f.delivery(request);
        if (!value || value.permission.kind !== "granted")
          throw Error("Expected grant");
        return {
          ...value,
          permission: {
            ...value.permission,
            grant: { ...value.permission.grant, sourceEdit: false },
          },
        };
      },
    );
    await f.controller.refresh();
    expect(f.controller.view).toMatchObject({
      phase: "access-changed",
      issue: null,
      operation: null,
      lastSave: null,
    });
    expect(f.controller.recovery()).toBeNull();
    const next = f.create();
    await next.start();
    expect(next.view.phase).toBe("pending");
    expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
      historic.pending,
    );
  },
);

it.each(["stale", "v1", "revision", "bytes"] as const)(
  "retains ownership and recovery before refusing a %s handoff",
  async (mismatch) => {
    const f = fixture();
    await f.controller.start();
    await f.controller.begin(f.reviewed);
    const operation = f.controller.view.operation!;
    f.source = {
      ...f.source,
      ...(mismatch === "stale"
        ? { parentVersion: f.source.parentVersion - 1 }
        : {}),
      ...(mismatch === "v1"
        ? { sourceFormatVersion: "1", source: f.reviewed.originalSource }
        : {}),
      ...(mismatch === "revision" ? { revisionId: createUuidV7() } : {}),
      ...(mismatch === "bytes" ? { source: f.source.source + " " } : {}),
    };
    expect(await f.controller.handoff()).toBeNull();
    expect(f.controller.view).toMatchObject({
      phase: "recovery",
      issue: mismatch === "v1" ? "format" : "changed",
    });
    expect(f.controller.recovery()?.upgrade).toEqual(operation);
    const next = f.create();
    await next.start();
    expect(next.view.phase).toBe("read-only");
    expect(
      await f.controller.forget(
        f.controller.view.operation ?? supportedPending,
      ),
    ).toBe(true);
  },
);

it("keeps ownership loss deterministic when a queued local insertion rejects", async () => {
  const f = fixture();
  const entered = deferred<void>(),
    finish = deferred<void>();
  vi.spyOn(f.store, "insertIfAbsent").mockImplementationOnce(async () => {
    entered.resolve();
    await finish.promise;
    throw Error("Synthetic local failure after loss");
  });
  await f.controller.start();
  const beginning = f.controller.begin(f.reviewed);
  await entered.promise;
  f.loseOwnership();
  await Promise.resolve();
  finish.resolve();
  await beginning;
  expect(f.controller.view).toMatchObject({
    phase: "read-only",
    issue: "ownership",
  });
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("requires new consent when a non-cooperating V1 editor changes reviewed work", async () => {
  const f = fixture();
  f.local = { ...f.local, v1Draft: { source: "Earlier work" } };
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  expect(f.controller.acknowledgeLegacy(f.controller.recovery()!.local!)).toBe(
    "acknowledged",
  );
  f.local = { ...f.local, v1Draft: { source: "Newer work" } };
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("legacy-review");
  expect(f.ports.save).not.toHaveBeenCalled();
  expect(f.controller.acknowledgeLegacy(f.controller.recovery()!.local!)).toBe(
    "acknowledged",
  );
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("confirmed");
});

it("does not compare unknown legacy values through lossy JSON", async () => {
  const f = fixture();
  f.local = { ...f.local, v1Draft: new Map([["work", "Unknown format"]]) };
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  f.controller.acknowledgeLegacy(f.controller.recovery()!.local!);
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("legacy-review");
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("resets legacy consent on refresh", async () => {
  const f = fixture();
  f.local = {
    ...f.local,
    v1Publication: { source: "Reviewed earlier publication" },
  };
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  f.controller.acknowledgeLegacy(f.controller.recovery()!.local!);
  await f.controller.refresh();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("legacy-review");
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("retains an uninspected recovery state when local inspection fails", async () => {
  const f = fixture();
  f.ports.locals.inspect = vi.fn(async () => {
    throw Error("Synthetic inspection failure");
  });
  await f.controller.start();
  expect(f.controller.recovery()?.local).toBeNull();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view).toMatchObject({
    phase: "recovery",
    issue: "local",
  });
  expect(f.controller.recovery()?.local).toBeNull();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("does not restore inspected private data after disposal", async () => {
  const f = fixture();
  const entered = deferred<void>(),
    finish = deferred<void>();
  await f.controller.start();
  f.ports.locals.inspect = vi.fn(async () => {
    entered.resolve();
    await finish.promise;
    return f.local;
  });
  const beginning = f.controller.begin(f.reviewed);
  await entered.promise;
  const closing = f.controller.dispose();
  finish.resolve();
  await Promise.all([beginning, closing]);
  expect(f.controller.recovery()).toBeNull();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("clears stale source when the final source preflight becomes unavailable", async () => {
  const f = fixture();
  await f.controller.start();
  f.ports.source = vi.fn(async () => null);
  await f.controller.begin(f.reviewed);
  expect(f.controller.view).toMatchObject({
    phase: "unavailable",
    source: null,
  });
});

it("classifies an outdated reviewed candidate as changed before attempting storage", async () => {
  const f = fixture();
  await f.controller.start();
  const insert = vi.spyOn(f.store, "insertIfAbsent");
  await f.controller.begin({ ...f.reviewed, candidateSource: "{}" });
  expect(f.controller.view).toMatchObject({
    phase: "recovery",
    issue: "changed",
  });
  expect(insert).not.toHaveBeenCalled();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("publishes busy preflight state and allows synchronous disposal from the startup observer", async () => {
  const f = fixture();
  const views: string[] = [];
  let next!: RitualUpgradeCoordinatorV2;
  next = f.create({
    changed() {
      views.push(next.view.phase);
      if (next.view.busy) void next.dispose();
    },
  });
  await next.start();
  await next.dispose();
  expect(views).toContain("loading");
  expect(next.view.phase).toBe("disposed");
  expect(f.ports.source).not.toHaveBeenCalled();
  await f.controller.start();
  expect(f.controller.view.phase).toBe("review");
});

it("rejects browser timeout overflow", () => {
  const f = fixture();
  expect(() => f.create({ timeoutMs: 2_147_483_648 })).toThrow(
    "Invalid upgrade deadline",
  );
});

it("does not delete a replacement from an older Forget dialog", async () => {
  const f = fixture();
  await f.raw.put(historic.pending);
  await f.controller.start();
  const reviewed = f.controller.view.operation!;
  await f.raw.put(historic.confirmed);
  await f.controller.refresh();
  expect(f.controller.view.operation?.state).toBe("confirmed");
  expect(await f.controller.forget(reviewed)).toBe(false);
  expect(await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId)).toEqual(
    historic.confirmed,
  );
});
it("inspects independent local recovery on a pending reload without converter or source I/O", async () => {
  const f = fixture();
  f.local = { ...f.local, v1Draft: { source: "Independent orphan work" } };
  await f.raw.put(historic.pending);
  await f.controller.start();
  expect(f.controller.recovery()?.local).toEqual(f.local);
  expect(f.ports.source).not.toHaveBeenCalled();
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("rejects acknowledgement of a stale rendered legacy snapshot", async () => {
  const f = fixture();
  f.local = { ...f.local, v1Draft: { source: "Earlier" } };
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  const reviewed = f.controller.recovery()!.local!;
  expect(f.controller.acknowledgeLegacy(reviewed)).toBe("acknowledged");
  f.local = { ...f.local, v1Draft: { source: "Later" } };
  await f.controller.begin(f.reviewed);
  expect(f.controller.acknowledgeLegacy(reviewed)).toBe("changed");
  expect(f.controller.view.phase).toBe("legacy-review");
  expect(f.ports.save).not.toHaveBeenCalled();
});

it("allows fresh acknowledgement after a failed preflight consumes the earlier consent", async () => {
  const f = fixture();
  f.local = { ...f.local, v1Draft: { source: "Kept earlier work" } };
  await f.controller.start();
  await f.controller.begin(f.reviewed);
  expect(f.controller.acknowledgeLegacy(f.controller.recovery()!.local!)).toBe(
    "acknowledged",
  );
  const source = f.ports.source;
  f.ports.source = vi.fn(async () => null);
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("unavailable");
  f.ports.source = source;
  await f.controller.refresh();
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("legacy-review");
  expect(f.controller.acknowledgeLegacy(f.controller.recovery()!.local!)).toBe(
    "acknowledged",
  );
  await f.controller.begin(f.reviewed);
  expect(f.controller.view.phase).toBe("confirmed");
});

it("keeps a retained pending operation usable when legacy inspection fails at startup", async () => {
  const f = fixture();
  await f.raw.put(historic.pending);
  f.ports.locals.inspect = vi.fn(async () => {
    throw Error("Synthetic legacy database fault");
  });
  await f.controller.start();
  expect(f.controller.view).toMatchObject({ phase: "pending", canRetry: true });
  expect(f.controller.recovery()?.local).toBeNull();
});
it("drops a stale local snapshot after a failed refresh inspection", async () => {
  const f = fixture();
  f.local = { ...f.local, v1Draft: { source: "Earlier work" } };
  await f.raw.put(historic.pending);
  await f.controller.start();
  expect(f.controller.recovery()?.local).toEqual(f.local);
  f.ports.locals.inspect = vi.fn(async () => {
    throw Error("Synthetic legacy database fault");
  });
  await f.controller.refresh();
  expect(f.controller.view).toMatchObject({ phase: "pending", canRetry: true });
  expect(f.controller.recovery()?.local).toBeNull();
});
it("reports a completed Forget honestly when its following read fails", async () => {
  const f = fixture();
  await f.raw.put(historic.pending);
  await f.controller.start();
  vi.spyOn(f.store, "loadRaw").mockRejectedValueOnce(
    Error("Synthetic following read failure"),
  );
  expect(await f.controller.forget(supportedPending)).toBe(true);
  expect(
    await f.store.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
  expect(f.controller.view).toMatchObject({
    phase: "recovery",
    issue: "local",
  });
});
