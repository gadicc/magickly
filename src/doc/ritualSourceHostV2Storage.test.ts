import "fake-indexeddb/auto";
import { EditorState } from "@codemirror/state";
import { expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import { RitualSourceHostSessionV2 } from "./ritualSourceHostV2Session";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
} from "./ritualSourceIdentities";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import {
  clearSemanticDraftV2,
  confirmSemanticSaveV2,
  loadSemanticDraftV2,
  saveSemanticDraftV2,
} from "./semanticDraftV2";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture() {
  // The production adapter runs against fake IndexedDB, with synthetic actor IDs.
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic request",
    documentJson: '{"format":"magickli-ritual","version":2,"nodes":[]}',
  };
  const response =
    deferred<
      Awaited<ReturnType<RitualSourceHostPortsV2["transport"]["save"]>>
    >();
  const store = {
    namespace: "magickli-semantic-editor-v2",
    load: loadSemanticDraftV2,
    save: vi.fn<RitualSourceHostPortsV2["store"]["save"]>(saveSemanticDraftV2),
    confirm: vi.fn(confirmSemanticSaveV2),
    clear: clearSemanticDraftV2,
  };
  const transport = {
    save: vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(
      async () => response.promise,
    ),
  };
  const ports: RitualSourceHostPortsV2 = {
    store,
    transport,
    print: async () => "//- magickli-ritual-pug 2\n",
    createParser: () => ({
      request: async (source, identities) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
      invalidate() {},
      dispose() {},
    }),
    createWriter: (name) =>
      new RitualDraftWriterV2(name, {
        request: async (_name, _options, callback) => callback({}),
      }),
    operationId: createUuidV7,
    now: () => 1,
  };
  const changed = vi.fn();
  const session = new RitualSourceHostSessionV2(base, ports, {
    current: () => true,
    changed,
  });
  const flush = async () => ({
    kind: "valid" as const,
    value: {
      document: session.document,
      snapshot: captureRitualSourceIdentitySnapshot(
        EditorState.create({
          doc: session.view.capture!.sourceBuffer,
          extensions: ritualSourceIdentityHistory,
        }),
      ),
    },
  });
  const accepted = () =>
    response.resolve({
      ok: true,
      replayed: false,
      ritualId: base.ritualId,
      revisionId: createUuidV7(),
      version: 2,
      updatedAt: "2026-11-18T00:00:00.000Z",
    });
  const load = async () =>
    (await store.load(base.ownerId, base.ritualId)) as
      | SemanticDraftV2
      | undefined;
  return { base, session, store, transport, flush, accepted, load, changed };
}
it("the actual v2 retention policy preserves newer durable edits when confirmation drains after disposal", async () => {
  const f = fixture(),
    gate = deferred<void>();
  await f.session.start();
  const saving = f.session.save(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  f.session.capture({
    ...f.session.view.capture!,
    title: "Newer durable title",
  });
  await vi.waitFor(async () =>
    expect((await f.load())?.title).toBe("Newer durable title"),
  );
  f.store.confirm.mockImplementation(async (receipt) => {
    await gate.promise;
    return confirmSemanticSaveV2(receipt);
  });
  f.accepted();
  await vi.waitFor(() => expect(f.store.confirm).toHaveBeenCalled());
  const closing = f.session.dispose();
  gate.resolve();
  await closing;
  expect(await saving).toBe("inactive");
  expect(await f.load()).toMatchObject({
    baseVersion: 2,
    pending: null,
    title: "Newer durable title",
  });
  expect(f.store.save).toHaveBeenCalledTimes(2);
});
it("the actual v2 store records server truth without replacing unpreserved live input after a local failure", async () => {
  const f = fixture();
  await f.session.start();
  const saving = f.session.save(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  f.store.save.mockRejectedValueOnce(new Error("Synthetic quota failure"));
  f.session.capture({
    ...f.session.view.capture!,
    title: "Newest memory-only title",
  });
  await vi.waitFor(() => expect(f.session.view.phase).toBe("local-error"));
  f.accepted();
  expect(await saving).toBe("local-error");
  expect(f.session.view).toMatchObject({
    phase: "local-error",
    writable: false,
    issue: "local-write",
  });
  expect(await f.load()).toMatchObject({
    baseVersion: 2,
    pending: null,
    title: f.base.title,
  });
  expect(JSON.parse(f.session.exportJson()).live.title).toBe(
    "Newest memory-only title",
  );
  expect(f.store.save).toHaveBeenCalledTimes(2);
  await f.session.dispose();
});

it.each(["title", "source"] as const)(
  "acknowledges pending Save without treating newer over-limit %s as a storage failure",
  async (field) => {
    const f = fixture();
    f.transport.save.mockResolvedValueOnce({
      ok: false,
      code: "UNAVAILABLE",
      message: "Unavailable",
      retryable: true,
    });
    await f.session.start();
    try {
      expect(await f.session.save(f.flush)).toBe("pending");
      const pending = f.session.view.pending,
        original = f.session.view.capture!,
        newer =
          field === "title"
            ? { ...original, title: "x".repeat(40_001) }
            : {
                ...original,
                sourceBuffer:
                  original.sourceBuffer + "note " + "x".repeat(4 * 1024 * 1024),
                sourceDirty: true,
              };
      f.session.capture(newer);
      expect(f.session.view.issue).toBe("draft-limit");
      const retry = f.session.retryPending();
      await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalledTimes(2));
      f.accepted();
      expect(await retry).toBe("saved");
      expect(f.transport.save.mock.calls[1][0]).toEqual(pending);
      expect(await f.load()).toMatchObject({
        baseVersion: 2,
        pending: null,
        title: f.base.title,
        sourceBuffer: original.sourceBuffer,
      });
      expect(f.session.view).toMatchObject({
        phase: "editing",
        issue: "draft-limit",
        writable: true,
        unsaved: true,
        pending: null,
      });
      expect(f.session.view.durableSequence).toBeLessThan(
        f.session.view.sequence,
      );
      const live = JSON.parse(f.session.exportJson()).live;
      expect(
        live.title === newer.title && live.sourceBuffer === newer.sourceBuffer,
      ).toBe(true);
      expect(f.store.save).toHaveBeenCalledTimes(1);
      const corrected =
        field === "title"
          ? { ...original, title: "Corrected local title" }
          : {
              ...original,
              sourceBuffer: original.sourceBuffer + "note corrected",
              sourceDirty: true,
            };
      f.session.capture(corrected);
      await vi.waitFor(() =>
        expect(f.session.view.durableSequence).toBe(f.session.view.sequence),
      );
      expect(f.session.view.issue).toBeNull();
      const stored = await f.load();
      expect(stored).toMatchObject({
        baseVersion: 2,
        pending: null,
        title: corrected.title,
        sourceBuffer: corrected.sourceBuffer,
      });
    } finally {
      await f.session.dispose();
    }
  },
);

it("an older autosave finishing cannot clear a newer capacity warning", async () => {
  const f = fixture(),
    started = deferred<void>(),
    gate = deferred<void>();
  await f.session.start();
  const save = f.store.save.getMockImplementation()!;
  f.store.save.mockImplementationOnce(async (draft) => {
    started.resolve();
    await gate.promise;
    return save(draft);
  });
  try {
    f.session.capture({
      ...f.session.view.capture!,
      title: "Earlier preservable title",
    });
    await started.promise;
    const title = "x".repeat(40_001);
    f.session.capture({ ...f.session.view.capture!, title });
    expect(f.session.view.issue).toBe("draft-limit");
    gate.resolve();
    await vi.waitFor(() => expect(f.session.view.durableSequence).toBe(1));
    expect(f.session.view).toMatchObject({
      phase: "editing",
      issue: "draft-limit",
      writable: true,
      unsaved: true,
      sequence: 2,
    });
    expect((await f.load())?.title).toBe("Earlier preservable title");
    expect(JSON.parse(f.session.exportJson()).live.title === title).toBe(true);
  } finally {
    gate.resolve();
    await f.session.dispose();
  }
});

it("an older post-confirmation write finishing cannot clear a newer capacity warning", async () => {
  const f = fixture(),
    started = deferred<void>(),
    gate = deferred<void>();
  f.transport.save.mockResolvedValueOnce({
    ok: false,
    code: "UNAVAILABLE",
    message: "Unavailable",
    retryable: true,
  });
  await f.session.start();
  try {
    expect(await f.session.save(f.flush)).toBe("pending");
    f.session.capture({
      ...f.session.view.capture!,
      title: "Earlier preservable title",
    });
    await vi.waitFor(async () =>
      expect((await f.load())?.title).toBe("Earlier preservable title"),
    );
    const save = f.store.save.getMockImplementation()!;
    f.store.save.mockImplementationOnce(async (draft) => {
      started.resolve();
      await gate.promise;
      return save(draft);
    });
    const retry = f.session.retryPending();
    await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalledTimes(2));
    f.accepted();
    await started.promise;
    const title = "x".repeat(40_001);
    f.session.capture({ ...f.session.view.capture!, title });
    gate.resolve();
    expect(await retry).toBe("saved");
    expect(f.session.view).toMatchObject({
      phase: "editing",
      issue: "draft-limit",
      writable: true,
      unsaved: true,
      pending: null,
    });
    expect(f.session.view.durableSequence).toBeLessThan(
      f.session.view.sequence,
    );
    expect(await f.load()).toMatchObject({
      baseVersion: 2,
      pending: null,
      title: "Earlier preservable title",
    });
    expect(JSON.parse(f.session.exportJson()).live.title === title).toBe(true);
  } finally {
    gate.resolve();
    await f.session.dispose();
  }
});

it.each(["title", "source"] as const)(
  "persists the sealed complete frame before HTTP when newer %s input exceeds local capacity",
  async (field) => {
    const f = fixture(),
      gate = deferred<void>(),
      entered = deferred<void>();
    await f.session.start();
    const original = f.session.view.capture!;
    f.store.save.mockImplementationOnce(async (draft) => {
      entered.resolve();
      await gate.promise;
      return saveSemanticDraftV2(draft);
    });
    f.session.capture({ ...original, title: "Sealed complete title" });
    await entered.promise;
    const saving = f.session.save(f.flush);
    await vi.waitFor(() => expect(f.session.view.phase).toBe("saving"));
    const newer =
      field === "title"
        ? { title: "x".repeat(40_001) }
        : { sourceBuffer: "x".repeat(4 * 1024 * 1024 + 1), sourceDirty: true };
    f.session.capture({ ...f.session.view.capture!, ...newer });
    expect(f.session.view.issue).toBe("draft-limit");
    expect(f.transport.save).not.toHaveBeenCalled();
    gate.resolve();
    await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalledTimes(1));
    const pending = f.transport.save.mock.calls[0][0];
    const retained = await f.load();
    expect(retained).toMatchObject({
      title: "Sealed complete title",
      sourceBuffer: original.sourceBuffer,
      pending,
    });
    expect(pending.title).toBe("Sealed complete title");
    expect(f.session.view.durableSequence).toBeLessThan(
      f.session.view.sequence,
    );
    f.accepted();
    expect(await saving).toBe("saved");
    expect(await f.load()).toMatchObject({
      baseVersion: 2,
      pending: null,
      title: "Sealed complete title",
    });
    expect(f.session.view).toMatchObject({
      phase: "editing",
      writable: true,
      issue: "draft-limit",
      unsaved: true,
    });
    expect(f.session.view.capture).toMatchObject(newer);
    f.session.capture({
      ...f.session.view.capture!,
      title: "Corrected",
      sourceBuffer: original.sourceBuffer,
      sourceDirty: false,
    });
    await vi.waitFor(async () =>
      expect(await f.load()).toMatchObject({
        baseVersion: 2,
        pending: null,
        title: "Corrected",
      }),
    );
    expect(f.session.view.issue).toBeNull();
    await f.session.dispose();
  },
);

it("uses a newer complete frame beside sealed P and preserves it through acknowledgement and the next Save", async () => {
  const f = fixture(),
    gate = deferred<void>(),
    entered = deferred<void>();
  await f.session.start();
  f.store.save.mockImplementationOnce(async (draft) => {
    entered.resolve();
    await gate.promise;
    return saveSemanticDraftV2(draft);
  });
  f.session.capture({ ...f.session.view.capture!, title: "Sealed title" });
  await entered.promise;
  const saving = f.session.save(f.flush);
  await vi.waitFor(() => expect(f.session.view.phase).toBe("saving"));
  f.session.capture({
    ...f.session.view.capture!,
    title: "Newer complete title",
  });
  const sequence = f.session.view.sequence;
  gate.resolve();
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalledTimes(1));
  const first = f.transport.save.mock.calls[0][0];
  expect(first.title).toBe("Sealed title");
  await vi.waitFor(async () =>
    expect(await f.load()).toMatchObject({
      title: "Newer complete title",
      pending: first,
    }),
  );
  expect(f.session.view.durableSequence).toBe(sequence);
  f.accepted();
  expect(await saving).toBe("saved");
  expect(f.session.view.unsaved).toBe(true);
  const confirmed = await f.load();
  expect(confirmed).toMatchObject({
    baseVersion: 2,
    title: "Newer complete title",
    pending: null,
  });
  f.transport.save.mockResolvedValueOnce({
    ok: false,
    code: "UNAVAILABLE",
    message: "Synthetic unavailable",
    retryable: true,
  });
  expect(await f.session.save(f.flush)).toBe("pending");
  const second = f.transport.save.mock.calls[1][0];
  expect(second.operationId).not.toBe(first.operationId);
  expect(second).toMatchObject({
    expectedVersion: 2,
    expectedRevisionId: confirmed!.baseRevisionId,
    title: "Newer complete title",
  });
  expect(await f.load()).toMatchObject({
    baseVersion: 2,
    title: "Newer complete title",
    pending: second,
  });
  expect(f.session.view.durableSequence).toBeGreaterThanOrEqual(sequence);
  await f.session.dispose();
});

it("the actual writer drains an accepted capture when its notification closes the host", async () => {
  const f = fixture();
  await f.session.start();
  let closing: Promise<void> | undefined;
  f.changed.mockImplementation((view) => {
    if (!closing && view.capture?.title === "Accepted before actual close")
      closing = f.session.dispose();
  });
  f.session.capture({
    ...f.session.view.capture!,
    title: "Accepted before actual close",
  });
  await closing;
  expect(await f.load()).toMatchObject({
    title: "Accepted before actual close",
    pending: null,
  });
});
it("keeps a queued P durable on disposal and never starts HTTP from the disposed host", async () => {
  const f = fixture(),
    gate = deferred<void>(),
    entered = deferred<void>();
  await f.session.start();
  f.store.save.mockImplementationOnce(async (draft) => {
    entered.resolve();
    await gate.promise;
    return saveSemanticDraftV2(draft);
  });
  f.session.capture({
    ...f.session.view.capture!,
    title: "Queued pending title",
  });
  await entered.promise;
  const saving = f.session.save(f.flush);
  await vi.waitFor(() => expect(f.session.view.phase).toBe("saving"));
  const closing = f.session.dispose();
  gate.resolve();
  await closing;
  expect(await saving).toBe("inactive");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect(await f.load()).toMatchObject({
    title: "Queued pending title",
    baseVersion: 1,
    pending: { version: 4, title: "Queued pending title", expectedVersion: 1 },
  });
});

it("reports the acknowledged operation as saved when its notification starts a newer Save", async () => {
  const f = fixture();
  await f.session.start();
  const first = f.session.save(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalledTimes(1));
  const oldOperation = f.transport.save.mock.calls[0][0].operationId;
  f.session.capture({ ...f.session.view.capture!, title: "Newer queued Save" });
  await vi.waitFor(async () =>
    expect(await f.load()).toMatchObject({ title: "Newer queued Save" }),
  );
  let second: ReturnType<typeof f.session.save> | undefined;
  f.changed.mockImplementation((view) => {
    if (!second && view.phase === "editing" && !view.pending)
      second = f.session.save(f.flush);
  });
  f.accepted();
  expect(await first).toBe("saved");
  await vi.waitFor(() => expect(second).toBeDefined());
  expect(await second).toBe("pending");
  expect(f.session.view.pending!.operationId).not.toBe(oldOperation);
  expect(await f.load()).toMatchObject({
    title: "Newer queued Save",
    baseVersion: 2,
    pending: {
      operationId: f.session.view.pending!.operationId,
      title: "Newer queued Save",
    },
  });
  await f.session.dispose();
});
