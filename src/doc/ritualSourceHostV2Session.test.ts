import { EditorState } from "@codemirror/state";
import { expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import type { RitualSourceHostOptionsV2 } from "./ritualEditorHostV2Session";
import { printRitualPugV2 } from "./ritualPugV2";
import type {
  RitualSourceHostBaseV2,
  RitualSourceHostPortsV2,
} from "./ritualSourceHostV2Contract";
import { RitualSourceHostSessionV2 } from "./ritualSourceHostV2Session";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import type { RitualSourceV2Flush } from "./ritualSourceV2Session";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { usableRitualTitleV2 } from "./ritualTitleV2";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";

function fixture(
  raw?: unknown,
  held = true,
  overrides: Partial<RitualSourceHostBaseV2> = {},
  options: Pick<RitualSourceHostOptionsV2, "admit"> = {},
) {
  let current = true,
    active = held,
    row = raw,
    queue = Promise.resolve(),
    lost = false;
  const ended = deferred<"lost" | "disposed">();
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic",
    documentJson: '{"format":"magickli-ritual","version":2,"nodes":[]}',
    ...overrides,
  };
  const writer = {
    ready: Promise.resolve(held ? ("writer" as const) : ("occupied" as const)),
    ended: ended.promise,
    get active() {
      return active;
    },
    failure: undefined,
    run<T>(operation: () => Promise<T>) {
      if (!active) return Promise.reject(new Error("Writer is inactive"));
      const result = queue.then(() => {
        if (lost) throw new Error("Writer ownership lost");
        return operation();
      });
      queue = result.then(
        () => {},
        () => {},
      );
      return result;
    },
    dispose: vi.fn(async () => {
      active = false;
      await queue;
      if (!lost) ended.resolve("disposed");
    }),
  };
  const parser = {
    request: vi.fn(async (source, identities) =>
      structuredClone(processRitualSourceV2Work({ id: 1, source, identities })),
    ),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const store = {
    namespace: "magickli-harness-host-v2",
    load: vi.fn(async () => structuredClone(row)),
    save: vi.fn(async (draft: SemanticDraftV2) => {
      row = structuredClone(draft);
    }),
    confirm: vi.fn<RitualSourceHostPortsV2["store"]["confirm"]>(
      async (receipt) => {
        const stored = row as SemanticDraftV2 | undefined;
        if (!stored || stored.pending?.operationId !== receipt.operationId)
          return false;
        row = {
          ...stored,
          baseRevisionId: receipt.expectedRevisionId,
          baseVersion: receipt.expectedVersion,
          pending: null,
        };
        return "retained-recovery";
      },
    ),
    clear: vi.fn(async () => false),
  };
  const ports: RitualSourceHostPortsV2 = {
    store,
    transport: {
      save: vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(async () => ({
        ok: false,
        code: "UNAVAILABLE",
        message: "Unavailable",
        retryable: true,
      })),
    },
    print: vi.fn(async (json) =>
      printRitualPugV2(parseRitualSemanticV2Json(json)!),
    ),
    createWriter: () => writer,
    createParser: () => parser,
    operationId: createUuidV7,
    now: () => 1,
  };
  const changed = vi.fn(),
    hostOptions: RitualSourceHostOptionsV2 = {
      current: () => current,
      changed,
      ...options,
    },
    session = new RitualSourceHostSessionV2(base, ports, hostOptions);
  const draft = (overrides: Partial<SemanticDraftV2> = {}) => ({
    ...base,
    sourceBuffer: "//- magickli-ritual-pug 2\r\n",
    sourceDialect: "pug-v2" as const,
    sourceDirty: false,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
    ...overrides,
  });
  return {
    session,
    base,
    ports,
    hostOptions,
    writer,
    parser,
    store,
    changed,
    draft,
    get row() {
      return row;
    },
    seed(value: unknown) {
      row = value;
    },
    deactivate() {
      current = false;
    },
    loseOwnership() {
      lost = true;
      active = false;
      ended.resolve("lost");
    },
  };
}
it("bootstraps without rewriting source or creating an unedited recovery row", async () => {
  const f = fixture();
  const createWriter = vi.spyOn(f.ports, "createWriter");
  try {
    await f.session.start();
    expect(createWriter).toHaveBeenCalledExactlyOnceWith(
      "magickli:ritual-editor-v2:" +
        JSON.stringify([f.store.namespace, f.base.ownerId, f.base.ritualId]),
    );
    expect(f.session.view.phase).toBe("editing");
    expect(f.session.view.sourceStatus).toBe("valid");
    expect(() => semanticV2ToJrt(f.session.document)).not.toThrow();
    expect(f.store.save).not.toHaveBeenCalled();
    expect(f.session.view.capture?.sourceBuffer).toBe(
      "//- magickli-ritual-pug 2\n",
    );
  } finally {
    await f.session.dispose();
  }
});
it("restores exact CRLF and accepts incomplete dirty source beside the last valid document", async () => {
  const f = fixture();
  const retained = f.draft({
    sourceBuffer: "//- magickli-ritual-pug 2\r\nnote(incomplete=",
    sourceDirty: true,
  });
  f.seed(retained);
  try {
    await f.session.start();
    expect(f.session.view.phase).toBe("editing");
    expect(f.session.view.sourceStatus).toBe("invalid");
    expect(f.session.view.capture?.sourceBuffer).toBe(retained.sourceBuffer);
    expect(f.session.document.nodes).toEqual([]);
    expect(f.store.save).not.toHaveBeenCalled();
    expect(JSON.parse(f.session.exportJson()).retained).toEqual(retained);
  } finally {
    await f.session.dispose();
  }
});
it.each(["future", "visual", "surface"])(
  "retains and export-locks %s recovery without writes",
  async (mode) => {
    const f = fixture(),
      draft = f.draft();
    f.seed(
      mode === "future"
        ? { ...draft, newFutureField: true }
        : mode === "visual"
          ? {
              ...draft,
              visualRecovery: {
                format: "magickli-ritual-visual-recovery",
                version: 1,
                editorJson: "{ incomplete",
              },
            }
          : { ...draft, sourceConflict: true },
    );
    try {
      await f.session.start();
      expect(f.session.view.phase).toBe("recovery");
      expect(f.session.view.writable).toBe(false);
      expect(f.store.save).not.toHaveBeenCalled();
      expect(f.ports.print).not.toHaveBeenCalled();
      expect(f.writer.dispose).toHaveBeenCalled();
      expect(JSON.parse(f.session.exportJson()).retained).toEqual(f.row);
    } finally {
      await f.session.dispose();
    }
  },
);
it("refuses an initial printer projection that changes the loaded document", async () => {
  const f = fixture();
  vi.mocked(f.ports.print).mockResolvedValue(
    "//- magickli-ritual-pug 2\nnote Different",
  );
  try {
    await f.session.start();
    expect(f.session.view.phase).toBe("recovery");
    expect(f.session.view.issue).toBe("projection");
    expect(f.store.save).not.toHaveBeenCalled();
    expect(f.session.document.nodes).toEqual([]);
  } finally {
    await f.session.dispose();
  }
});
it("preserves immutable input captures and serializes local writes", async () => {
  const f = fixture();
  try {
    await f.session.start();
    const initial = f.session.view.capture!;
    f.session.capture({ ...initial, title: "First" });
    f.session.capture({ ...initial, title: "Second" });
    await vi.waitFor(() =>
      expect((f.row as SemanticDraftV2).title).toBe("Second"),
    );
    expect(f.store.save.mock.calls.map(([draft]) => draft.title)).toEqual([
      "First",
      "Second",
    ]);
    expect(f.session.view.durableSequence).toBe(2);
  } finally {
    await f.session.dispose();
  }
});
it("drops late load callbacks after an account change", async () => {
  const f = fixture();
  let release!: (value: unknown) => void;
  f.store.load.mockImplementation(
    () => new Promise((resolve) => (release = resolve)),
  );
  const starting = f.session.start();
  await vi.waitFor(() => expect(f.store.load).toHaveBeenCalled());
  f.deactivate();
  release(f.draft());
  await starting;
  expect(f.session.view.capture).toBeNull();
  expect(f.changed).not.toHaveBeenCalled();
  expect(f.store.save).not.toHaveBeenCalled();
  await f.session.dispose();
});
it("requires reconciliation for a supported nonpending older base", async () => {
  const f = fixture();
  f.seed(f.draft({ baseRevisionId: createUuidV7(), baseVersion: 0 }));
  try {
    await f.session.start();
    expect(f.session.view.phase).toBe("reconcile");
    expect(f.session.view.issue).toBe("base-conflict");
    expect(f.store.save).not.toHaveBeenCalled();
  } finally {
    await f.session.dispose();
  }
});
it("does not write when another tab owns the draft", async () => {
  const f = fixture(undefined, false);
  try {
    await f.session.start();
    expect(f.session.view.phase).toBe("read-only");
    const initial = f.session.view.capture!;
    f.session.capture({ ...initial, title: "Memory only" });
    expect(f.session.view.capture?.title).toBe("Memory only");
    expect(f.store.save).not.toHaveBeenCalled();
  } finally {
    await f.session.dispose();
  }
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
function flush(f: ReturnType<typeof fixture>): Promise<RitualSourceV2Flush> {
  const capture = f.session.view.capture!;
  let state = EditorState.create({
    doc: capture.sourceBuffer.replace(/\r\n?/g, "\n"),
    extensions: ritualSourceIdentityHistory,
  });
  state = state.update({
    effects: seedRitualSourceIdentities(
      capture.sourceIdentities ?? [],
      state.doc.length,
    ),
  }).state;
  return Promise.resolve({
    kind: "valid",
    value: {
      snapshot: captureRitualSourceIdentitySnapshot(state),
      document: f.session.document,
    },
  });
}
function accepted(f: ReturnType<typeof fixture>) {
  return {
    ok: true as const,
    replayed: false,
    updatedAt: "2026-11-18T00:00:00.000Z",
    ritualId: f.base.ritualId,
    revisionId: createUuidV7(),
    version: 2,
  };
}

it("persists an immutable pending operation before sending any HTTP", async () => {
  const f = fixture(),
    commit = deferred<void>();
  await f.session.start();
  const save = f.store.save.getMockImplementation()!;
  f.store.save.mockImplementation(async (row) => {
    await commit.promise;
    await save(row);
  });
  const saving = f.session.save(() => flush(f));
  await vi.waitFor(() => expect(f.store.save).toHaveBeenCalled());
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.session.view.phase).toBe("saving");
  commit.resolve();
  expect(await saving).toBe("pending");
  expect((f.row as SemanticDraftV2).pending).toEqual(
    vi.mocked(f.ports.transport.save).mock.calls[0][0],
  );
  await f.session.dispose();
});

it("retries exactly the durable request while preserving newer raw input and title", async () => {
  const f = fixture();
  await f.session.start();
  expect(await f.session.save(() => flush(f))).toBe("pending");
  const pending = f.session.view.pending!;
  f.session.capture({
    ...f.session.view.capture!,
    title: "Later title",
    sourceBuffer: "unfinished(\ud800",
    sourceDirty: true,
  });
  await vi.waitFor(() =>
    expect((f.row as SemanticDraftV2).title).toBe("Later title"),
  );
  vi.mocked(f.ports.transport.save).mockResolvedValue(accepted(f));
  expect(await f.session.retryPending()).toBe("saved");
  expect(
    vi.mocked(f.ports.transport.save).mock.calls.map(([request]) => request),
  ).toEqual([pending, pending]);
  const stored = f.row as SemanticDraftV2;
  expect(stored).toMatchObject({
    title: "Later title",
    sourceBuffer: "unfinished(\ud800",
    sourceDirty: true,
    baseVersion: 2,
    pending: null,
  });
  expect(f.session.view.unsaved).toBe(true);
  expect(JSON.parse(f.session.exportJson()).live.sourceBuffer).toBe(
    "unfinished(\ud800",
  );
  await f.session.dispose();
});

it("rebases the newest live capture inside confirmation before queued writes continue", async () => {
  const f = fixture(),
    receipt = deferred<void>();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockResolvedValue(accepted(f));
  const confirm = f.store.confirm.getMockImplementation()!;
  f.store.confirm.mockImplementation(async (value) => {
    await receipt.promise;
    return confirm(value);
  });
  const saving = f.session.save(() => flush(f));
  await vi.waitFor(() => expect(f.store.confirm).toHaveBeenCalled());
  const initial = f.session.view.capture!;
  f.session.capture({ ...initial, title: "Intermediate" });
  f.session.capture({ ...initial, title: "Newest" });
  receipt.resolve();
  expect(await saving).toBe("saved");
  await f.session.dispose();
  expect(f.row).toMatchObject({
    title: "Newest",
    baseVersion: 2,
    pending: null,
  });
  expect(
    f.store.save.mock.calls
      .slice(1)
      .every(([row]) => row.baseVersion === 2 && !row.pending),
  ).toBe(true);
});

it("does not send when pending persistence fails and retains the reserved operation for export", async () => {
  const f = fixture();
  await f.session.start();
  f.store.save.mockRejectedValue(new Error("Synthetic write failure"));
  expect(await f.session.save(() => flush(f))).toBe("local-error");
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.session.view.phase).toBe("local-error");
  expect(
    JSON.parse(f.session.exportJson()).pendingIntent.operationId,
  ).toBeTruthy();
  expect(await f.session.retryPending()).toBe("busy");
  await f.session.dispose();
});

it("does not unpause a failed autosave when an in-flight source flush completes", async () => {
  const f = fixture(),
    checking = deferred<RitualSourceV2Flush>();
  await f.session.start();
  const saving = f.session.save(() => checking.promise);
  f.store.save.mockRejectedValue(new Error("Synthetic failure"));
  f.session.capture({ ...f.session.view.capture!, title: "Newer" });
  await vi.waitFor(() => expect(f.session.view.phase).toBe("local-error"));
  checking.resolve(await flush(f));
  expect(await saving).toBe("local-error");
  expect(f.session.view.phase).toBe("local-error");
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  await f.session.dispose();
});

it.each(["x".repeat(501), "invalid\0title", "incomplete\ud800"])(
  "rejects invalid request titles before sealing a pending operation",
  async (title) => {
    const f = fixture();
    await f.session.start();
    f.session.capture({ ...f.session.view.capture!, title });
    expect(await f.session.save(() => flush(f))).toBe("invalid");
    expect(f.session.view.pending).toBeNull();
    expect(f.ports.transport.save).not.toHaveBeenCalled();
    await f.session.dispose();
  },
);

it("times out an unknown outcome without changing its durable pending body", async () => {
  const f = fixture();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockImplementation(
    () => new Promise(() => {}),
  );
  expect(await f.session.save(() => flush(f), 1)).toBe("pending");
  expect(f.session.view.pending).toEqual((f.row as SemanticDraftV2).pending);
  expect(vi.mocked(f.ports.transport.save).mock.calls[0][1].aborted).toBe(true);
  await f.session.dispose();
});

it("aborts HTTP outside the writer queue and drops late acknowledgement after disposal", async () => {
  const f = fixture(),
    response = deferred<ReturnType<typeof accepted>>();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockReturnValue(response.promise);
  const saving = f.session.save(() => flush(f));
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalled());
  await f.session.dispose();
  expect(await saving).toBe("inactive");
  response.resolve(accepted(f));
  await Promise.resolve();
  expect(f.store.confirm).not.toHaveBeenCalled();
  expect((f.row as SemanticDraftV2).pending).toBeTruthy();
});

it.each(["wrong-ritual", "wrong-version", "bad-revision"])(
  "retains pending on a malformed %s receipt",
  async (mode) => {
    const f = fixture();
    await f.session.start();
    const result = accepted(f);
    if (mode === "wrong-ritual") result.ritualId = createUuidV7();
    if (mode === "wrong-version") result.version++;
    if (mode === "bad-revision") result.revisionId = "invalid";
    vi.mocked(f.ports.transport.save).mockResolvedValue(result);
    expect(await f.session.save(() => flush(f))).toBe("pending");
    expect(f.store.confirm).not.toHaveBeenCalled();
    expect((f.row as SemanticDraftV2).pending).toBeTruthy();
    await f.session.dispose();
  },
);

it.each([false, "retained-unrebased", "retained-unsupported"] as const)(
  "pauses mutation after confirmation returns %s",
  async (status) => {
    const f = fixture();
    await f.session.start();
    vi.mocked(f.ports.transport.save).mockResolvedValue(accepted(f));
    f.store.confirm.mockResolvedValue(status);
    expect(await f.session.save(() => flush(f))).toBe("pending");
    expect(f.session.view.phase).toBe(
      status === "retained-unsupported" ? "recovery" : "reconcile",
    );
    const count = f.store.save.mock.calls.length;
    f.session.capture({
      ...f.session.view.capture!,
      title: "Late physical input",
    });
    await f.session.dispose();
    expect(f.session.view.capture?.title).toBe("Late physical input");
    expect(f.store.save).toHaveBeenCalledTimes(count);
    expect(JSON.parse(f.session.exportJson()).lastReceipt).toBeTruthy();
  },
);

it("retains a definitive rejected request for explicit reconciliation", async () => {
  const f = fixture();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockResolvedValue({
    ok: false,
    code: "CONFLICT",
    message: "Conflict",
    retryable: false,
  });
  expect(await f.session.save(() => flush(f))).toBe("pending");
  expect(f.session.view.phase).toBe("reconcile");
  expect(f.session.view.issue).toBe("save-rejected");
  expect((f.row as SemanticDraftV2).pending).toBeTruthy();
  expect(await f.session.retryPending()).toBe("busy");
  await f.session.dispose();
});

it("re-adopts checked source JSON rather than trusting transported object authority", async () => {
  const f = fixture();
  await f.session.start();
  const checked = await flush(f);
  if (checked.kind !== "valid") throw new Error("Expected checked source");
  expect(
    f.session.validated({
      ...checked.value,
      document: structuredClone(checked.value.document),
    }),
  ).toBe(true);
  expect(() => semanticV2ToJrt(f.session.document)).not.toThrow();
  await f.session.dispose();
});

it("rejects semantic request JSON above 1 MiB even when the source fits a local draft", async () => {
  const json = JSON.stringify({
    format: "magickli-ritual",
    version: 2,
    nodes: [
      {
        kind: "element",
        tag: "note",
        id: "Large00000000001",
        attrs: {},
        children: [{ kind: "text", text: "x".repeat(1024 * 1024) }],
      },
    ],
  });
  const f = fixture(undefined, true, { documentJson: json });
  await f.session.start();
  expect(f.session.view.phase).toBe("editing");
  expect(await f.session.save(() => flush(f))).toBe("invalid");
  expect(f.session.view.pending).toBeNull();
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  await f.session.dispose();
});

it("resolves an older applied operation before reconciling a newer loaded head", async () => {
  const f = fixture(undefined, true, { baseVersion: 3 });
  const oldRevision = createUuidV7();
  const pending = {
    version: 4 as const,
    kind: "save" as const,
    operationId: createUuidV7(),
    expectedActorId: f.base.ownerId,
    ritualId: f.base.ritualId,
    expectedRevisionId: oldRevision,
    expectedVersion: 1,
    source: f.base.documentJson,
    title: "Old operation",
  };
  f.seed(f.draft({ baseRevisionId: oldRevision, baseVersion: 1, pending }));
  vi.mocked(f.ports.transport.save).mockResolvedValue({
    ...accepted(f),
    replayed: true,
  });
  await f.session.start();
  expect(f.session.view.phase).toBe("pending");
  expect(await f.session.retryPending()).toBe("pending");
  expect(f.session.view.phase).toBe("reconcile");
  expect(f.session.view.pending).toBeNull();
  expect(f.row).toMatchObject({ baseVersion: 2, pending: null });
  expect(vi.mocked(f.ports.transport.save).mock.calls[0][0]).toEqual(pending);
  await f.session.dispose();
});

it("does not persist unchanged passive source observations", async () => {
  const f = fixture();
  await f.session.start();
  expect(
    f.session.validated(
      ((await flush(f)) as Extract<RitualSourceV2Flush, { kind: "valid" }>)
        .value,
    ),
  ).toBe(true);
  expect(f.session.view.sequence).toBe(0);
  expect(f.store.save).not.toHaveBeenCalled();
  await f.session.dispose();
});

it("a parser lease only invalidates; explicit restart replaces the worker and source generation", async () => {
  const f = fixture();
  await f.session.start();
  const generation = f.session.view.sourceGeneration,
    capture = f.session.view.capture;
  f.session.leaseParser().dispose();
  expect(f.parser.dispose).not.toHaveBeenCalled();
  expect(f.parser.invalidate).toHaveBeenCalledOnce();
  f.session.status("unavailable");
  expect(f.session.replaceParser()).toBe(true);
  expect(f.parser.dispose).toHaveBeenCalledOnce();
  expect(f.session.view.sourceGeneration).toBe(generation + 1);
  expect(f.session.view.capture).toEqual(capture);
  await f.session.dispose();
});

it("contains a writer-construction failure as exportable recovery", async () => {
  const f = fixture();
  f.ports.createWriter = () => {
    throw new Error("Synthetic failure");
  };
  await expect(f.session.start()).resolves.toBeUndefined();
  expect(f.session.view.phase).toBe("recovery");
  expect(f.store.save).not.toHaveBeenCalled();
  await f.session.dispose();
});

it.each(["accepted", "unknown", "rejected"])(
  "a late %s response never hides a prior local-write failure",
  async (mode) => {
    const f = fixture(),
      response =
        deferred<
          Awaited<ReturnType<RitualSourceHostPortsV2["transport"]["save"]>>
        >();
    await f.session.start();
    vi.mocked(f.ports.transport.save).mockReturnValue(response.promise);
    const saving = f.session.save(() => flush(f));
    await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalled());
    f.store.save.mockRejectedValueOnce(new Error("Synthetic quota failure"));
    f.session.capture({
      ...f.session.view.capture!,
      title: "Unpreserved newer title",
    });
    await vi.waitFor(() => expect(f.session.view.phase).toBe("local-error"));
    const calls = f.store.save.mock.calls.length;
    response.resolve(
      mode === "accepted"
        ? accepted(f)
        : {
            ok: false,
            code: mode === "rejected" ? "CONFLICT" : "UNAVAILABLE",
            message: "Synthetic",
            retryable: mode !== "rejected",
          },
    );
    await saving;
    expect(f.session.view).toMatchObject({
      phase: "local-error",
      issue: "local-write",
      writable: false,
    });
    f.session.capture({
      ...f.session.view.capture!,
      title: "Final kept memory",
    });
    await f.session.dispose();
    expect(f.store.save).toHaveBeenCalledTimes(calls);
    const exported = JSON.parse(f.session.exportJson());
    expect(exported.live.title).toBe("Final kept memory");
    if (mode === "accepted") {
      expect(f.store.confirm).toHaveBeenCalledOnce();
      expect(exported.lastReceipt.expectedVersion).toBe(2);
      expect(f.row).toMatchObject({
        baseVersion: 2,
        pending: null,
        title: f.base.title,
      });
    } else expect(f.store.confirm).not.toHaveBeenCalled();
  },
);

it("does not follow up or unlock when ownership is lost during confirmation", async () => {
  const f = fixture(),
    gate = deferred<void>();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockResolvedValue(accepted(f));
  const confirm = f.store.confirm.getMockImplementation()!;
  f.store.confirm.mockImplementation(async (value) => {
    await gate.promise;
    return confirm(value);
  });
  const saving = f.session.save(() => flush(f));
  await vi.waitFor(() => expect(f.store.confirm).toHaveBeenCalled());
  const calls = f.store.save.mock.calls.length;
  f.loseOwnership();
  await vi.waitFor(() => expect(f.session.view.phase).toBe("read-only"));
  f.session.capture({
    ...f.session.view.capture!,
    title: "Final physical input",
  });
  gate.resolve();
  await saving;
  expect(f.session.view).toMatchObject({
    phase: "read-only",
    issue: "ownership",
    writable: false,
  });
  expect(f.store.save).toHaveBeenCalledTimes(calls);
  expect(f.session.view.capture?.title).toBe("Final physical input");
  expect(f.row).toMatchObject({ baseVersion: 2, pending: null });
  await f.session.dispose();
});

it("drains an accepted confirmation after disposal without reviving the editor", async () => {
  const f = fixture(),
    gate = deferred<void>();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockResolvedValue(accepted(f));
  const confirm = f.store.confirm.getMockImplementation()!;
  f.store.confirm.mockImplementation(async (value) => {
    await gate.promise;
    return confirm(value);
  });
  const saving = f.session.save(() => flush(f));
  await vi.waitFor(() => expect(f.store.confirm).toHaveBeenCalled());
  const closing = f.session.dispose();
  gate.resolve();
  await closing;
  expect(await saving).toBe("inactive");
  expect(f.session.view.phase).toBe("disposed");
  expect(f.row).toMatchObject({ baseVersion: 2, pending: null });
});

it.each([
  new Date("2026-11-18T00:00:00.000Z"),
  new Map([["a", 1]]),
  new Uint8Array([1, 2]),
  BigInt(1),
  NaN,
  -0,
])(
  "refuses a misleading JSON export of unsupported non-JSON recovery",
  async (future) => {
    const f = fixture();
    const retained = { ...f.draft(), future };
    f.seed(retained);
    await f.session.start();
    expect(f.session.view.phase).toBe("recovery");
    expect(() => f.session.exportJson()).toThrow("compatible editor");
    expect(f.row).toEqual(retained);
    expect(f.store.save).not.toHaveBeenCalled();
    await f.session.dispose();
  },
);

it.each(["invalid", "unavailable"] as const)(
  "title-only edits preserve %s source status",
  async (status) => {
    const f = fixture();
    await f.session.start();
    f.session.capture({
      ...f.session.view.capture!,
      sourceBuffer: "unfinished(",
      sourceDirty: true,
    });
    f.session.status(status);
    f.session.capture({ ...f.session.view.capture!, title: "Title edit only" });
    expect(f.session.view.sourceStatus).toBe(status);
    if (status === "unavailable") expect(f.session.replaceParser()).toBe(true);
    await f.session.dispose();
  },
);

it("aborts initial print work and ignores a late projection after disposal", async () => {
  const f = fixture(),
    printing = deferred<string>();
  vi.mocked(f.ports.print).mockReturnValue(printing.promise);
  const starting = f.session.start();
  await vi.waitFor(() => expect(f.ports.print).toHaveBeenCalled());
  const signal = vi.mocked(f.ports.print).mock.calls[0][1];
  expect(signal.aborted).toBe(false);
  await f.session.dispose();
  expect(signal.aborted).toBe(true);
  printing.resolve("//- magickli-ritual-pug 2\n");
  await starting;
  expect(f.session.view.phase).toBe("disposed");
  expect(f.parser.request).not.toHaveBeenCalled();
  expect(f.store.save).not.toHaveBeenCalled();
});
it("contains an abort-aware printer rejection when its generation closes", async () => {
  const f = fixture();
  vi.mocked(f.ports.print).mockImplementation(
    (_json, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Superseded", "AbortError")),
          { once: true },
        );
      }),
  );
  const starting = f.session.start();
  await vi.waitFor(() => expect(f.ports.print).toHaveBeenCalled());
  await f.session.dispose();
  await expect(starting).resolves.toBeUndefined();
  expect(f.changed).not.toHaveBeenCalled();
  expect(f.store.save).not.toHaveBeenCalled();
});

it("releases ownership and aborts HTTP even if parser teardown throws", async () => {
  const f = fixture();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockImplementation(
    () => new Promise(() => {}),
  );
  const saving = f.session.save(() => flush(f));
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalled());
  f.parser.dispose.mockImplementation(() => {
    throw new Error("Synthetic parser cleanup failure");
  });
  await expect(f.session.dispose()).resolves.toBeUndefined();
  expect(await saving).toBe("inactive");
  expect(vi.mocked(f.ports.transport.save).mock.calls[0][1].aborted).toBe(true);
  expect(f.writer.dispose).toHaveBeenCalledOnce();
  expect(f.session.view.phase).toBe("disposed");
});

it("accepts the whole immutable frame before a host notification can introduce unpersistable input", async () => {
  const f = fixture();
  await f.session.start();
  let edited = false;
  f.changed.mockImplementation((view) => {
    if (!edited && view.capture?.title === "Accepted frame") {
      edited = true;
      f.session.capture({ ...view.capture, title: "x".repeat(40_001) });
    }
  });
  f.session.capture({ ...f.session.view.capture!, title: "Accepted frame" });
  await vi.waitFor(() =>
    expect(f.row).toMatchObject({ title: "Accepted frame" }),
  );
  expect(f.session.view.capture!.title).toHaveLength(40_001);
  expect(f.session.view.issue).toBe("draft-limit");
  expect(f.session.view.durableSequence).toBeLessThan(f.session.view.sequence);
  await f.session.dispose();
});

it("keeps oversized bootstrap input editable with a capacity warning instead of misreporting parser failure", async () => {
  const f = fixture(undefined, true, { title: "x".repeat(40_001) });
  await f.session.start();
  expect(f.session.view).toMatchObject({
    phase: "editing",
    sourceStatus: "valid",
    writable: true,
    issue: "draft-limit",
  });
  expect(f.session.view.capture!.title).toHaveLength(40_001);
  expect(f.store.save).not.toHaveBeenCalled();
  f.session.capture({
    ...f.session.view.capture!,
    title: "Corrected bootstrap",
  });
  await vi.waitFor(() =>
    expect(f.row).toMatchObject({ title: "Corrected bootstrap" }),
  );
  expect(f.session.view.issue).toBeNull();
  await f.session.dispose();
});
it("queues an accepted local frame before a host callback disposes the generation", async () => {
  const f = fixture();
  await f.session.start();
  let closing: Promise<void> | undefined;
  f.changed.mockImplementation((view) => {
    if (!closing && view.capture?.title === "Accepted before close")
      closing = f.session.dispose();
  });
  f.session.capture({
    ...f.session.view.capture!,
    title: "Accepted before close",
  });
  await closing;
  expect(f.row).toMatchObject({ title: "Accepted before close" });
});

it("keeps a newer reentrant source capture checking after an older validated frame is accepted", async () => {
  const f = fixture();
  await f.session.start();
  const raw = f.session.view.capture!.sourceBuffer + "\n";
  f.session.capture({
    ...f.session.view.capture!,
    sourceBuffer: raw,
    sourceDirty: true,
  });
  let edited = false;
  f.changed.mockImplementation((view) => {
    if (!edited && view.capture && !view.capture.sourceDirty) {
      edited = true;
      f.session.capture({
        ...view.capture,
        sourceBuffer: raw + "note later",
        sourceDirty: true,
      });
    }
  });
  const snapshot = captureRitualSourceIdentitySnapshot(
    EditorState.create({ doc: raw, extensions: ritualSourceIdentityHistory }),
  );
  expect(
    f.session.validated({
      snapshot,
      document: parseRitualSemanticV2Json(f.base.documentJson)!,
    }),
  ).toBe(true);
  expect(f.session.view).toMatchObject({
    sourceStatus: "checking",
    capture: { sourceBuffer: raw + "note later", sourceDirty: true },
  });
  await f.session.dispose();
});

it("exports latest source separately when confirmation retains a non-JSON future row", async () => {
  const f = fixture();
  await f.session.start();
  vi.mocked(f.ports.transport.save).mockResolvedValue(accepted(f));
  let unsupported: unknown;
  f.store.confirm.mockImplementation(async () => {
    unsupported = { ...(f.row as SemanticDraftV2), future: undefined };
    f.seed(unsupported);
    return "retained-unsupported";
  });
  expect(await f.session.save(() => flush(f))).toBe("pending");
  expect(f.session.view.phase).toBe("recovery");
  const writes = f.store.save.mock.calls.length;
  f.session.capture({
    ...f.session.view.capture!,
    title: "Latest live title",
    sourceBuffer: "note incomplete(\ud800",
    sourceDirty: true,
  });
  const exported = JSON.parse(f.session.exportJson());
  expect(exported.retained).toBeNull();
  expect(exported.retainedRequiresCompatibleEditor).toBe(true);
  expect(exported.live).toMatchObject({
    title: "Latest live title",
    sourceBuffer: "note incomplete(\ud800",
    sourceDirty: true,
  });
  expect(f.row).toEqual(unsupported);
  expect(Object.hasOwn(f.row as object, "future")).toBe(true);
  expect(f.store.save).toHaveBeenCalledTimes(writes);
  await f.session.dispose();
});

it("admits a fresh actual base in the local writer queue before enabling editing", async () => {
  const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
    async () => true,
  );
  const f = fixture(undefined, true, {}, { admit });
  const gate = deferred<void>();
  const queued = f.writer.run(() => gate.promise);
  const run = vi.spyOn(f.writer, "run");
  const started = f.session.start();
  try {
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(admit).not.toHaveBeenCalled();
    expect(f.session.view.phase).toBe("loading");
    gate.resolve();
    await queued;
    await started;
    expect(admit).toHaveBeenCalledExactlyOnceWith({
      kind: "fresh",
      base: f.base,
    });
    expect(Object.isFrozen(admit.mock.calls[0][0])).toBe(true);
    expect(f.session.view.phase).toBe("editing");
    expect(f.store.save).not.toHaveBeenCalled();
  } finally {
    gate.resolve();
    await started;
    await f.session.dispose();
  }
});

it.each([false, "throw"] as const)(
  "retains recovery and never enables editing on admission %s",
  async (response) => {
    const admit = vi.fn(async () => {
      if (response === "throw") throw Error("Synthetic local recovery failure");
      return false;
    });
    const f = fixture(undefined, true, {}, { admit });
    try {
      await f.session.start();
      expect(f.session.view).toMatchObject({
        phase: "recovery",
        issue: response === "throw" ? "handoff" : "upgrade-operation",
        writable: false,
      });
      expect(
        f.changed.mock.calls.some(([view]) => view.phase === "editing"),
      ).toBe(false);
      expect(f.store.save).not.toHaveBeenCalled();
      expect(f.store.clear).not.toHaveBeenCalled();
      expect(f.writer.dispose).toHaveBeenCalled();
    } finally {
      await f.session.dispose();
    }
  },
);

it.each([true, false])(
  "gives restored source drafts only reject-only admission (%s)",
  async (accepted) => {
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => accepted,
    );
    const f = fixture(undefined, true, {}, { admit });
    const original = f.draft();
    f.seed(original);
    try {
      await f.session.start();
      expect(admit).toHaveBeenCalledExactlyOnceWith({
        kind: "restored",
        ownerId: f.base.ownerId,
        ritualId: f.base.ritualId,
      });
      expect(f.session.view.phase).toBe(accepted ? "editing" : "recovery");
      if (!accepted) {
        expect(f.session.view.issue).toBe("upgrade-operation");
        expect(f.writer.dispose).toHaveBeenCalled();
      }
      expect(f.row).toEqual(original);
      expect(f.store.clear).not.toHaveBeenCalled();
    } finally {
      await f.session.dispose();
    }
  },
);

it.each(["read-only", "print", "projection", "base-conflict"] as const)(
  "does not admit a failed %s startup",
  async (failure) => {
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => true,
    );
    const f = fixture(undefined, failure !== "read-only", {}, { admit });
    if (failure === "print")
      f.ports.print = vi
        .fn()
        .mockRejectedValue(Error("Synthetic projection unavailable"));
    if (failure === "projection") {
      const different = processRitualSourceV2Work({
        id: 1,
        source: "//- magickli-ritual-pug 2\nnote Different",
        identities: [],
      });
      expect(different.ok).toBe(true);
      f.parser.request.mockResolvedValue(different);
    }
    if (failure === "base-conflict")
      f.seed(f.draft({ baseVersion: f.base.baseVersion + 1 }));
    try {
      await f.session.start();
      expect(admit).not.toHaveBeenCalled();
      expect(f.session.view.phase).not.toBe("editing");
      expect(f.store.save).not.toHaveBeenCalled();
    } finally {
      await f.session.dispose();
    }
  },
);

it.each(["lost", "disposed", "access"] as const)(
  "cannot enable editing after admission awaits across %s",
  async (ending) => {
    const entered = deferred<void>(),
      answer = deferred<boolean>();
    const admit = vi.fn(async () => {
      entered.resolve();
      return answer.promise;
    });
    const f = fixture(undefined, true, {}, { admit });
    const started = f.session.start();
    await entered.promise;
    let closing: Promise<void> | undefined;
    if (ending === "lost") f.loseOwnership();
    else if (ending === "disposed") closing = f.session.dispose();
    else f.deactivate();
    answer.resolve(true);
    try {
      await started;
      await closing;
      expect(
        f.changed.mock.calls.some(([view]) => view.phase === "editing"),
      ).toBe(false);
      expect(f.store.save).not.toHaveBeenCalled();
      if (ending === "lost")
        expect(f.session.view).toMatchObject({
          phase: "read-only",
          issue: "ownership",
        });
    } finally {
      answer.resolve(true);
      await f.session.dispose();
    }
  },
);

it.each(["row", "unavailable"] as const)(
  "keeps baseline fresh %s behavior with reject-only admission",
  async (failure) => {
    for (const accepted of [true, false]) {
      const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
        async () => accepted,
      );
      const f = fixture(undefined, true, {}, { admit });
      if (failure === "row") f.ports.now = () => Number.NaN;
      else f.session.status("unavailable");
      try {
        await f.session.start();
        expect(admit).toHaveBeenCalledExactlyOnceWith({
          kind: "restored",
          ownerId: f.base.ownerId,
          ritualId: f.base.ritualId,
        });
        expect(f.session.view.phase).toBe(accepted ? "editing" : "recovery");
        expect(f.session.view.issue).toBe(
          !accepted
            ? "upgrade-operation"
            : failure === "row"
              ? "draft-limit"
              : null,
        );
        if (failure === "unavailable")
          expect(f.session.view.sourceStatus).toBe("unavailable");
        expect(f.store.save).not.toHaveBeenCalled();
        expect(f.store.clear).not.toHaveBeenCalled();
      } finally {
        await f.session.dispose();
      }
    }
  },
);

it.each(["x".repeat(500), "", "Title\nsecond line", "\u0002", "\ufffe\uffff"])(
  "proves usable boundary title through fresh row admission and Save (%#)",
  async (title) => {
    expect(usableRitualTitleV2(title)).toBe(true);
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => true,
    );
    const f = fixture(undefined, true, { title }, { admit });
    try {
      await f.session.start();
      expect(f.session.view.phase).toBe("editing");
      expect(admit).toHaveBeenCalledExactlyOnceWith({
        kind: "fresh",
        base: f.base,
      });
      await f.session.save(() => flush(f));
      expect(f.ports.transport.save).toHaveBeenCalledWith(
        expect.objectContaining({ version: 4, title }),
        expect.any(AbortSignal),
      );
    } finally {
      await f.session.dispose();
    }
  },
);

it("retains a restored pending request with a different base when admission refuses", async () => {
  const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
    async () => false,
  );
  const f = fixture(undefined, true, {}, { admit });
  const original = f.draft({
    baseVersion: 0,
    pending: {
      version: 4,
      kind: "save",
      expectedActorId: f.base.ownerId,
      ritualId: f.base.ritualId,
      expectedRevisionId: f.base.baseRevisionId,
      expectedVersion: 0,
      operationId: createUuidV7(),
      source: f.base.documentJson,
    },
  });
  f.seed(original);
  try {
    await f.session.start();
    expect(admit).toHaveBeenCalledExactlyOnceWith({
      kind: "restored",
      ownerId: f.base.ownerId,
      ritualId: f.base.ritualId,
    });
    expect(f.session.view).toMatchObject({
      phase: "recovery",
      issue: "upgrade-operation",
    });
    expect(f.row).toEqual(original);
    expect(f.store.clear).not.toHaveBeenCalled();
    expect(f.store.save).not.toHaveBeenCalled();
    expect(f.writer.dispose).toHaveBeenCalled();
  } finally {
    await f.session.dispose();
  }
});

it.each([true, false])(
  "captures startup admission once at construction (%s)",
  async (enabled) => {
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => true,
    );
    const replacement = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => false,
    );
    const f = fixture(undefined, true, {}, enabled ? { admit } : {});
    f.hostOptions.admit = replacement;
    try {
      await f.session.start();
      expect(replacement).not.toHaveBeenCalled();
      expect(admit).toHaveBeenCalledTimes(enabled ? 1 : 0);
      expect(f.session.view.phase).toBe("editing");
    } finally {
      await f.session.dispose();
    }
  },
);
