import { parseRitualPublicationRequest } from "../offline/ritualPublicationContract";
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import {
  createSemanticDraftStore,
  StaleSemanticDraftError,
  UnsupportedSemanticDraftError,
} from "./semanticDraftStore";
import {
  clearSemanticDraftV2,
  confirmSemanticSaveV2,
  loadSemanticDraftV2,
  loadSemanticPublicationV2,
  saveSemanticDraftV2,
} from "./semanticDraftV2";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";

const fixture = (): SemanticDraftV2 => {
  const ownerId = createUuidV7(),
    ritualId = createUuidV7(),
    baseRevisionId = createUuidV7(),
    documentJson =
      '{\r\n "format":"magickli-ritual","version":2,"nodes":[]\r\n}';
  return {
    ownerId,
    ritualId,
    baseRevisionId,
    baseVersion: 1,
    title: "Synthetic",
    documentJson,
    sourceBuffer: "//- magickli-ritual-pug 2\r\n",
    sourceDialect: "pug-v2",
    sourceDirty: false,
    sourceConflict: true,
    visualRecovery: {
      format: "magickli-ritual-visual-recovery",
      version: 1,
      editorJson: "{ incomplete\r\n",
    },
    pending: {
      version: 4,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: ownerId,
      ritualId,
      expectedRevisionId: baseRevisionId,
      expectedVersion: 1,
      source: documentJson,
      title: "Synthetic",
    },
    updatedAt: 1,
  };
};
const store = {
  saveSemanticDraft: saveSemanticDraftV2,
  loadSemanticDraft: loadSemanticDraftV2,
  confirmSemanticSave: confirmSemanticSaveV2,
  clearSemanticDraft: clearSemanticDraftV2,
  loadSemanticPublication: loadSemanticPublicationV2,
};
const create = () => {
  const draft = fixture();
  const receipt = {
    version: 1 as const,
    operationId: draft.pending!.operationId,
    expectedActorId: draft.ownerId,
    ritualId: draft.ritualId,
    expectedRevisionId: createUuidV7(),
    expectedVersion: 2,
  };
  return { draft, store, receipt };
};
it("an older reader retains both conflicted forms instead of overwriting, clearing or confirming them away", async () => {
  const { draft, receipt } = create();
  draft.sourceDirty = true;
  draft.sourceBuffer += "note(Incomplete=\ud800";
  const name = "magickli-harness-conflict-legacy:" + createUuidV7();
  const prepare = (row: unknown) =>
    readSemanticDraftV2(row, draft.ownerId, draft.ritualId);
  const policy = { retainOnConfirm: () => true, rejectStaleSaves: true };
  const current = createSemanticDraftStore<SemanticDraftV2>(
    name,
    prepare,
    policy,
  );
  // The previous validator refused every dirty Source + Visual combination.
  const legacy = createSemanticDraftStore<SemanticDraftV2>(
    name,
    (row) => (row.visualRecovery && row.sourceDirty ? null : prepare(row)),
    policy,
  );
  await current.saveSemanticDraft(draft);
  const oldCompatible = { ...draft, sourceDirty: false };
  await expect(legacy.saveSemanticDraft(oldCompatible)).rejects.toBeInstanceOf(
    UnsupportedSemanticDraftError,
  );
  await expect(
    legacy.clearSemanticDraftIfUnchanged(oldCompatible),
  ).rejects.toBeInstanceOf(UnsupportedSemanticDraftError);
  expect(await legacy.confirmSemanticSave(receipt)).toBe(
    "retained-unsupported",
  );
  expect(
    await current.loadSemanticDraft(draft.ownerId, draft.ritualId),
  ).toEqual(draft);
  expect(
    await legacy.loadSemanticPublication(draft.ownerId, draft.ritualId),
  ).toEqual(receipt);
});
it("owns and freezes an envelope while retaining incomplete raw bytes and exact pending source", () => {
  const draft = fixture(),
    original = structuredClone(draft),
    restored = readSemanticDraftV2(draft, draft.ownerId, draft.ritualId)!;
  expect(restored).toEqual(original);
  expect(Object.isFrozen(restored.visualRecovery)).toBe(true);
  expect(Object.isFrozen(restored.pending)).toBe(true);
  (draft.visualRecovery as { editorJson: string }).editorJson = "changed";
  expect(restored.visualRecovery!.editorJson).toBe(
    original.visualRecovery!.editorJson,
  );
  expect(restored.pending!.source).toBe(original.documentJson);
});
it("accepts old missing-envelope rows but rejects unmarked divergent source and visual buffers", () => {
  const draft = fixture();
  const { visualRecovery: _raw, ...old } = draft;
  expect(readSemanticDraftV2(old, draft.ownerId, draft.ritualId)).toEqual(old);
  expect(
    readSemanticDraftV2(
      { ...draft, sourceDirty: true, sourceConflict: false },
      draft.ownerId,
      draft.ritualId,
    ),
  ).toBeNull();
  expect(readSemanticDraftV2(draft, createUuidV7(), draft.ritualId)).toBeNull();
  expect(readSemanticDraftV2(draft, draft.ownerId, createUuidV7())).toBeNull();
});
it("rejects unknown-envelope data and never reads its getters", () => {
  const draft = fixture(),
    getter = vi.fn(() => "{content}"),
    accessor = { ...draft.visualRecovery! };
  Object.defineProperty(accessor, "editorJson", {
    enumerable: true,
    get: getter,
  });
  for (const visualRecovery of [
    undefined,
    null,
    { ...draft.visualRecovery, version: 2 },
    { ...draft.visualRecovery, version: "1" },
    { ...draft.visualRecovery, extra: true },
    accessor,
  ])
    expect(
      readSemanticDraftV2(
        { ...draft, visualRecovery },
        draft.ownerId,
        draft.ritualId,
      ),
    ).toBeNull();
  expect(getter).not.toHaveBeenCalled();
});
it.each([false, true])(
  "keeps malformed bytes through atomic confirmation and stale-write rejection (dirty Source=%s)",
  async (sourceDirty) => {
    const { draft, store, receipt } = create(),
      expected = structuredClone({ ...draft, sourceDirty });
    draft.sourceDirty = sourceDirty;
    const writing = store.saveSemanticDraft(draft);
    (draft.visualRecovery as { editorJson: string }).editorJson = "mutated";
    await writing;
    expect(
      await store.loadSemanticDraft(draft.ownerId, draft.ritualId),
    ).toEqual(expected);
    expect(await store.confirmSemanticSave(receipt)).toBe("retained-recovery");
    const retained = await store.loadSemanticDraft(
      draft.ownerId,
      draft.ritualId,
    );
    expect(retained).toEqual({
      ...expected,
      pending: null,
      baseRevisionId: receipt.expectedRevisionId,
      baseVersion: 2,
    });
    await expect(store.saveSemanticDraft(expected)).rejects.toBeInstanceOf(
      StaleSemanticDraftError,
    );
    expect(
      await store.loadSemanticDraft(draft.ownerId, draft.ritualId),
    ).toEqual(retained);
  },
);
it("uses an explicit newer recovery follow-up and keeps its bytes instead of merging older raw state", async () => {
  const { draft, store, receipt } = create();
  await store.saveSemanticDraft(draft);
  const follow = {
    ...draft,
    baseRevisionId: receipt.expectedRevisionId,
    baseVersion: 2,
    pending: null,
    visualRecovery: {
      ...draft.visualRecovery!,
      editorJson: "newer \ud800\r\n",
    },
  };
  expect(await store.confirmSemanticSave(receipt, follow)).toBe(true);
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    follow,
  );
});
it("retains future envelopes on save, clear and confirmation while recording the monotonic receipt", async () => {
  const { draft, receipt } = create();
  const name = "magickli-semantic-editor-v2";
  await store.saveSemanticDraft(draft);
  const { default: Dexie } = await import("dexie"),
    raw = new Dexie(name);
  await raw.open();
  const future = {
    ...draft,
    visualRecovery: { ...draft.visualRecovery!, version: 2 },
  };
  await raw.table("drafts").put(future);
  await expect(store.saveSemanticDraft(draft)).rejects.toBeInstanceOf(
    UnsupportedSemanticDraftError,
  );
  await expect(store.clearSemanticDraft(draft)).rejects.toBeInstanceOf(
    UnsupportedSemanticDraftError,
  );
  expect(await store.confirmSemanticSave(receipt)).toBe("retained-unsupported");
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    future,
  );
  expect(
    await store.loadSemanticPublication(draft.ownerId, draft.ritualId),
  ).toEqual(receipt);
  expect(
    await store.loadSemanticDraft(createUuidV7(), draft.ritualId),
  ).toBeUndefined();
  raw.close();
});

it("retains incomplete source through the same actual v2 acknowledgement guard", async () => {
  const { draft, receipt } = create();
  const { visualRecovery: _raw, ...source } = draft;
  source.sourceDirty = true;
  source.sourceBuffer = "//- magickli-ritual-pug 2\r\nnote(incomplete=";
  await saveSemanticDraftV2(source);
  expect(await confirmSemanticSaveV2(receipt)).toBe("retained-recovery");
  expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual({
    ...source,
    baseRevisionId: receipt.expectedRevisionId,
    baseVersion: 2,
    pending: null,
  });
  expect(await confirmSemanticSaveV2(receipt)).toBe("retained-recovery");
});
it("accepts an explicit valid follow-up that deliberately resolves and removes visual recovery", async () => {
  const { draft, receipt } = create();
  await saveSemanticDraftV2(draft);
  const { visualRecovery: _raw, ...resolved } = draft;
  const follow = {
    ...resolved,
    baseRevisionId: receipt.expectedRevisionId,
    baseVersion: 2,
    pending: null,
    sourceConflict: false,
  };
  expect(await confirmSemanticSaveV2(receipt, follow)).toBe(true);
  expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
    follow,
  );
});

it.each([
  "visual",
  "source",
  "conflict",
  "dual",
  "clean",
  "semantic",
  "title",
  "trivia",
  "untitled-request",
])(
  "retains the durable %s case independently of other recovery flags",
  async (kind) => {
    const { draft, receipt } = create();
    draft.sourceConflict = false;
    if (kind !== "visual" && kind !== "dual") delete draft.visualRecovery;
    if (kind === "source") draft.sourceDirty = true;
    if (kind === "conflict") draft.sourceConflict = true;
    if (kind === "dual") {
      draft.sourceDirty = true;
      draft.sourceConflict = true;
      draft.sourceBuffer += "note(Incomplete=\ud800";
    }
    if (kind === "semantic")
      draft.documentJson = JSON.stringify({
        format: "magickli-ritual",
        version: 2,
        nodes: [{ kind: "text", text: "New valid unsent words" }],
      });
    if (kind === "title") draft.title = "New unsent title";
    if (kind === "trivia") draft.sourceBuffer += "\r\n";
    if (kind === "untitled-request") {
      const { title: _title, ...pending } = draft.pending!;
      draft.pending = pending;
    }
    const expected = structuredClone(draft);
    await saveSemanticDraftV2(draft);
    expect(await confirmSemanticSaveV2(receipt)).toBe("retained-recovery");
    const rebased = {
      ...expected,
      baseRevisionId: receipt.expectedRevisionId,
      baseVersion: 2,
      pending: null,
    };
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      rebased,
    );
    expect(await confirmSemanticSaveV2(receipt)).toBe("retained-recovery");
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      rebased,
    );
  },
);
it.each([false, true])(
  "reports a retained old base whose pending operation no longer matches (replacement %s)",
  async (replacement) => {
    const { draft, receipt } = create();
    draft.pending = replacement
      ? { ...draft.pending!, operationId: createUuidV7() }
      : null;
    await saveSemanticDraftV2(draft);
    expect(await confirmSemanticSaveV2(receipt)).toBe("retained-unrebased");
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      draft,
    );
    expect(
      await loadSemanticPublicationV2(draft.ownerId, draft.ritualId),
    ).toEqual(receipt);
    await expect(saveSemanticDraftV2(draft)).rejects.toBeInstanceOf(
      StaleSemanticDraftError,
    );
  },
);
it("rejects a stored-base rollback even when no confirmation exists", async () => {
  const { draft } = create();
  draft.pending = null;
  draft.baseVersion = 3;
  await saveSemanticDraftV2(draft);
  await expect(
    saveSemanticDraftV2({ ...draft, baseVersion: 2 }),
  ).rejects.toBeInstanceOf(StaleSemanticDraftError);
  expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
    draft,
  );
});

it("pins matching receipt and rebased-draft ID/version domains; real v2 rebase failure is defensive", () => {
  const { draft, receipt } = create();
  for (const expectedRevisionId of [
    receipt.expectedRevisionId,
    receipt.expectedRevisionId.toUpperCase(),
    "019bf2f0-0000-4000-8000-00000000000a",
    "",
    null,
  ]) {
    const publication = parseRitualPublicationRequest({
      ...receipt,
      expectedRevisionId,
    });
    const rebased = readSemanticDraftV2(
      {
        ...draft,
        pending: null,
        baseRevisionId: expectedRevisionId,
        baseVersion: 2,
      },
      draft.ownerId,
      draft.ritualId,
    );
    expect(Boolean(rebased)).toBe(Boolean(publication));
  }
  for (const expectedVersion of [
    0,
    Number.MAX_SAFE_INTEGER,
    -0,
    -1,
    Number.MAX_SAFE_INTEGER + 1,
    Infinity,
    "2",
    undefined,
  ]) {
    const publication = parseRitualPublicationRequest({
      ...receipt,
      expectedVersion,
    });
    const rebased = readSemanticDraftV2(
      {
        ...draft,
        pending: null,
        baseRevisionId: receipt.expectedRevisionId,
        baseVersion: expectedVersion,
      },
      draft.ownerId,
      draft.ritualId,
    );
    expect(Boolean(rebased)).toBe(Boolean(publication));
  }
});
it("retains whole-draft and pending Proxies as unsupported rather than dropping clone protection", () => {
  const { draft } = create();
  expect(
    readSemanticDraftV2(new Proxy(draft, {}), draft.ownerId, draft.ritualId),
  ).toBeNull();
  expect(
    readSemanticDraftV2(
      { ...draft, pending: new Proxy(draft.pending!, {}) },
      draft.ownerId,
      draft.ritualId,
    ),
  ).toBeNull();
});
it.each([false, true])(
  "does not clear newer work through an obsolete cleanup decision (new pending %s)",
  async (newPending) => {
    const { draft } = create();
    draft.pending = null;
    await saveSemanticDraftV2(draft);
    const reviewed = readSemanticDraftV2(
      await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
      draft.ownerId,
      draft.ritualId,
    )!;
    const newer = {
      ...draft,
      title: newPending ? draft.title : "Newer same-base work",
      updatedAt: draft.updatedAt,
      pending: newPending
        ? {
            version: 4 as const,
            kind: "save" as const,
            operationId: createUuidV7(),
            expectedActorId: draft.ownerId,
            ritualId: draft.ritualId,
            expectedRevisionId: draft.baseRevisionId,
            expectedVersion: draft.baseVersion,
            source: draft.documentJson,
          }
        : null,
    };
    await saveSemanticDraftV2(newer);
    expect(await clearSemanticDraftV2(reviewed)).toBe(false);
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      newer,
    );
  },
);

it("owns the reviewed cleanup snapshot before an async caller can mutate it", async () => {
  const { draft } = create();
  draft.pending = null;
  await saveSemanticDraftV2(draft);
  const expected = readSemanticDraftV2(
    await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
    draft.ownerId,
    draft.ritualId,
  )!;
  const clearing = clearSemanticDraftV2(expected);
  expected.title = "Caller mutation after dispatch";
  expect(await clearing).toBe(true);
  expect(
    await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
  ).toBeUndefined();
});
it("declines cleanup after an acknowledgement rebases the reviewed row", async () => {
  const { draft, receipt } = create();
  await saveSemanticDraftV2(draft);
  expect(await confirmSemanticSaveV2(receipt)).toBe("retained-recovery");
  expect(await clearSemanticDraftV2(draft)).toBe(false);
  const retained = readSemanticDraftV2(
    await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
    draft.ownerId,
    draft.ritualId,
  )!;
  expect(await clearSemanticDraftV2(retained)).toBe(true);
});

it("clears a supported raw row whose envelope key order predates canonical ownership", async () => {
  const { draft } = create();
  draft.pending = null;
  await saveSemanticDraftV2(draft);
  const { default: Dexie } = await import("dexie"),
    raw = new Dexie("magickli-semantic-editor-v2");
  await raw.open();
  await raw.table("drafts").put({
    ...draft,
    visualRecovery: {
      editorJson: draft.visualRecovery!.editorJson,
      version: 1,
      format: "magickli-ritual-visual-recovery",
    },
  });
  const reviewed = readSemanticDraftV2(
    await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
    draft.ownerId,
    draft.ritualId,
  )!;
  expect(await clearSemanticDraftV2(reviewed)).toBe(true);
  expect(
    await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
  ).toBeUndefined();
  raw.close();
});
