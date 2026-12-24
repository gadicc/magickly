import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createUuidV7 } from "../lib/ids";
import {
  createSemanticDraftStore,
  StaleSemanticDraftError,
} from "./semanticDraftStore";

const create = () => {
  const ownerId = createUuidV7(),
    ritualId = createUuidV7(),
    baseRevisionId = createUuidV7(),
    operationId = createUuidV7();
  const draft = {
    ownerId,
    ritualId,
    baseRevisionId,
    baseVersion: 1,
    pending: { operationId },
    visualRecovery: { editorJson: "{ incomplete\r\n" },
    title: "Synthetic",
  };
  const receipt = {
    version: 1 as const,
    expectedActorId: ownerId,
    ritualId,
    operationId,
    expectedRevisionId: createUuidV7(),
    expectedVersion: 2,
  };
  type Draft = Omit<typeof draft, "pending" | "visualRecovery"> & {
    pending: { operationId: string } | null;
    visualRecovery?: { editorJson: string };
  };
  const store = createSemanticDraftStore<Draft>(
    "synthetic-recovery-" + createUuidV7(),
    (value) => structuredClone(value),
    {
      retainOnConfirm: (value) => Object.hasOwn(value, "visualRecovery"),
      rejectStaleSaves: true,
    },
  );
  return { store, draft, receipt };
};
it("atomically rebases and retains visual recovery when a confirmation omits its follow-up", async () => {
  const { store, draft, receipt } = create();
  await store.saveSemanticDraft(draft);
  expect(await store.confirmSemanticSave(receipt)).toBe("retained-recovery");
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual({
    ...draft,
    baseRevisionId: receipt.expectedRevisionId,
    baseVersion: 2,
    pending: null,
  });
  expect(
    await store.loadSemanticPublication(draft.ownerId, draft.ritualId),
  ).toEqual(receipt);
});
it("uses a checked explicit follow-up with its newer recovery bytes", async () => {
  const { store, draft, receipt } = create();
  await store.saveSemanticDraft(draft);
  const follow = {
    ...draft,
    baseRevisionId: receipt.expectedRevisionId,
    baseVersion: 2,
    pending: null,
    visualRecovery: { editorJson: "newer incomplete" },
  };
  expect(await store.confirmSemanticSave(receipt, follow)).toBe(true);
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    follow,
  );
});
it("rejects an old queued autosave after confirmation without regressing the durable record", async () => {
  const { store, draft, receipt } = create();
  await store.saveSemanticDraft(draft);
  await store.confirmSemanticSave(receipt);
  const retained = await store.loadSemanticDraft(draft.ownerId, draft.ritualId);
  await expect(store.saveSemanticDraft(draft)).rejects.toBeInstanceOf(
    StaleSemanticDraftError,
  );
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    retained,
  );
});
it("still deletes a confirmed draft with no visual recovery", async () => {
  const { store, draft, receipt } = create();
  const { visualRecovery: _recovery, ...plain } = draft;
  await store.saveSemanticDraft(plain);
  expect(await store.confirmSemanticSave(receipt)).toBe(true);
  expect(
    await store.loadSemanticDraft(draft.ownerId, draft.ritualId),
  ).toBeUndefined();
});
it("returns a distinct unrebased result while retaining the exact row and recording its receipt", async () => {
  const { draft, receipt } = create();
  const store = createSemanticDraftStore<typeof draft>(
    "synthetic-failed-rebase-" + createUuidV7(),
    (value) => (value.baseVersion === 1 ? structuredClone(value) : null),
    { retainOnConfirm: () => true, rejectStaleSaves: true },
  );
  await store.saveSemanticDraft(draft);
  expect(await store.confirmSemanticSave(receipt)).toBe("retained-unrebased");
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    draft,
  );
  expect(
    await store.loadSemanticPublication(draft.ownerId, draft.ritualId),
  ).toEqual(receipt);
  await expect(store.saveSemanticDraft(draft)).rejects.toBeInstanceOf(
    StaleSemanticDraftError,
  );
  expect(await store.confirmSemanticSave(receipt)).toBe("retained-unrebased");
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    draft,
  );
});
it("replays an already retained acknowledgement idempotently", async () => {
  const { draft, store, receipt } = create();
  await store.saveSemanticDraft(draft);
  expect(await store.confirmSemanticSave(receipt)).toBe("retained-recovery");
  const retained = await store.loadSemanticDraft(draft.ownerId, draft.ritualId);
  expect(await store.confirmSemanticSave(receipt)).toBe("retained-recovery");
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    retained,
  );
});
it("pins same-base last-writer-wins; host serialization and single-writer ownership are required", async () => {
  const { draft, store } = create();
  const newer = { ...draft, title: "newer", updatedAt: 2 },
    older = { ...draft, pending: null, title: "older", updatedAt: 1 };
  await store.saveSemanticDraft(newer);
  await store.saveSemanticDraft(older);
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    older,
  );
});
it("rejects a same-version mismatched revision against the confirmation watermark", async () => {
  const { draft, store, receipt } = create();
  await store.saveSemanticDraft(draft);
  await store.confirmSemanticSave(receipt);
  await expect(
    store.saveSemanticDraft({
      ...draft,
      baseVersion: 2,
      baseRevisionId: createUuidV7(),
      pending: null,
    }),
  ).rejects.toBeInstanceOf(StaleSemanticDraftError);
});
it("aborts confirmation atomically if a trusted retention predicate throws", async () => {
  const { draft, receipt } = create();
  const store = createSemanticDraftStore<typeof draft>(
    "synthetic-throwing-policy-" + createUuidV7(),
    (value) => structuredClone(value),
    {
      retainOnConfirm: () => {
        throw Error("Synthetic guard failure");
      },
    },
  );
  await store.saveSemanticDraft(draft);
  await expect(store.confirmSemanticSave(receipt)).rejects.toThrow(
    "Synthetic guard failure",
  );
  expect(await store.loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(
    draft,
  );
  expect(
    await store.loadSemanticPublication(draft.ownerId, draft.ritualId),
  ).toBeUndefined();
});
