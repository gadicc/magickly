import "fake-indexeddb/auto";
import { EditorState } from "@codemirror/state";
import Dexie from "dexie";
import { describe, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import {
  loadSemanticDraft,
  loadSemanticPublication,
  saveSemanticDraft,
} from "./semanticDraft";
import { UnsupportedSemanticDraftError } from "./semanticDraftStore";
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

const documentJson =
  '{\r\n "format": "magickli-ritual", "version": 2, "nodes": []\r\n}\r\n';
function fixture(): SemanticDraftV2 {
  const ownerId = createUuidV7(),
    ritualId = createUuidV7(),
    baseRevisionId = createUuidV7();
  return {
    ownerId,
    ritualId,
    baseRevisionId,
    baseVersion: 1,
    title: "Synthetic draft",
    documentJson,
    sourceBuffer: "//- magickli-ritual-pug 2\r\nnote(incomplete=",
    sourceDialect: "pug-v2",
    sourceDirty: true,
    sourceConflict: true,
    pending: {
      version: 4,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: ownerId,
      ritualId,
      expectedRevisionId: baseRevisionId,
      expectedVersion: 1,
      title: "Synthetic draft",
      source: documentJson,
    },
    updatedAt: 1,
  };
}
const receipt = (draft: SemanticDraftV2) => ({
  version: 1 as const,
  operationId: draft.pending!.operationId,
  expectedActorId: draft.ownerId,
  ritualId: draft.ritualId,
  expectedRevisionId: createUuidV7(),
  expectedVersion: 2,
});

describe("version-2 draft recovery", () => {
  it("persists optional LF ownership hints without changing raw source or pending bytes", async () => {
    const draft = fixture();
    const entries = [
      {
        at: draft.sourceBuffer.replace(/\r\n?/g, "\n").length,
        id: "Person0000000001",
      },
    ];
    draft.sourceIdentities = entries;
    const expected = structuredClone(draft);
    const writing = saveSemanticDraftV2(draft);
    entries[0].at = 0;
    await writing;
    const raw = await loadSemanticDraftV2(draft.ownerId, draft.ritualId);
    expect(raw).toEqual(expected);
    const restored = readSemanticDraftV2(raw, draft.ownerId, draft.ritualId)!;
    expect(restored.sourceBuffer).toBe(expected.sourceBuffer);
    expect(restored.pending).toEqual(expected.pending);
    expect(restored.sourceIdentities).toEqual(expected.sourceIdentities);
    expect(Object.isFrozen(restored.sourceIdentities)).toBe(true);
    expect(Object.isFrozen(restored.sourceIdentities![0])).toBe(true);
    for (const sourceIdentities of [
      undefined,
      [{ at: draft.sourceBuffer.length, id: "Person0000000001" }],
      [{ at: 0, id: "invalid" }],
    ]) {
      expect(
        readSemanticDraftV2(
          { ...expected, sourceIdentities },
          draft.ownerId,
          draft.ritualId,
        ),
      ).toBeNull();
    }
    const without = fixture();
    expect(
      readSemanticDraftV2(without, without.ownerId, without.ritualId),
    ).toStrictEqual(without);
    expect(
      Object.hasOwn(
        readSemanticDraftV2(without, without.ownerId, without.ritualId)!,
        "sourceIdentities",
      ),
    ).toBe(false);
  });

  it("bounds hints by actual CodeMirror normalization for all physical line endings", () => {
    for (const separator of ["\r\n", "\r", "\r\r\n"]) {
      const draft = { ...fixture(), sourceBuffer: `first${separator}second` };
      const length = EditorState.create({ doc: draft.sourceBuffer }).doc.length;
      const hints = [{ at: length, id: "Person0000000001" }];
      const restored = readSemanticDraftV2(
        { ...draft, sourceIdentities: hints },
        draft.ownerId,
        draft.ritualId,
      )!;
      expect(restored.sourceBuffer).toBe(draft.sourceBuffer);
      expect(restored.sourceIdentities).toStrictEqual(hints);
      expect(
        readSemanticDraftV2(
          { ...draft, sourceIdentities: [{ ...hints[0], at: length + 1 }] },
          draft.ownerId,
          draft.ritualId,
        ),
      ).toBeNull();
    }
  });

  it("updates supported records and clears supported or missing slots", async () => {
    const draft = { ...fixture(), pending: null };
    await saveSemanticDraftV2(draft);
    const updated = { ...draft, title: "Later supported work", updatedAt: 2 };
    await saveSemanticDraftV2(updated);
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      updated,
    );
    expect(await clearSemanticDraftV2(updated)).toBe(true);
    expect(
      await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
    ).toBeUndefined();
    await expect(clearSemanticDraftV2(updated)).resolves.toBe(false);
  });

  it("snapshots a save and follow-up before callers can mutate them", async () => {
    const draft = fixture();
    const expected = structuredClone(draft);
    const writing = saveSemanticDraftV2(draft);
    draft.title = "Later mutation";
    draft.sourceBuffer = "Later bytes";
    draft.pending = null;
    await writing;
    expect(
      await loadSemanticDraftV2(expected.ownerId, expected.ritualId),
    ).toEqual(expected);
    const confirmed = receipt(expected);
    const followUp: SemanticDraftV2 = {
      ...expected,
      baseRevisionId: confirmed.expectedRevisionId,
      baseVersion: 2,
      pending: null,
    };
    const followUpSnapshot = structuredClone(followUp);
    const confirming = confirmSemanticSaveV2(confirmed, followUp);
    followUp.sourceBuffer = "Mutated during confirmation";
    followUp.pending = expected.pending;
    followUp.baseVersion = 99;
    await confirming;
    expect(
      await loadSemanticDraftV2(expected.ownerId, expected.ritualId),
    ).toEqual(followUpSnapshot);
  });

  it("owns restored editable data and freezes its exact pending request", () => {
    const raw = fixture();
    const original = structuredClone(raw);
    const restored = readSemanticDraftV2(raw, raw.ownerId, raw.ritualId)!;
    restored.sourceBuffer = "Edited recovered text";
    expect(Object.isFrozen(restored.pending)).toBe(true);
    expect(() => {
      (restored.pending as { source: string }).source = "Changed request";
    }).toThrow();
    restored.pending = null;
    expect(raw).toEqual(original);
  });

  it("records confirmations while retaining unsupported drafts with unrelated or absent pending operations", async () => {
    for (const pending of [null, { version: 5, operationId: createUuidV7() }]) {
      const draft = fixture();
      await saveSemanticDraftV2(draft);
      const unsupported = { ...draft, sourceDialect: "future", pending };
      const raw = new Dexie("magickli-semantic-editor-v2");
      await raw.open();
      await raw.table("drafts").put(unsupported);
      raw.close();
      const confirmed = receipt(draft);
      expect(await confirmSemanticSaveV2(confirmed)).toBe(
        "retained-unsupported",
      );
      expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
        unsupported,
      );
      expect(
        await loadSemanticPublicationV2(draft.ownerId, draft.ritualId),
      ).toEqual(confirmed);
    }
  });

  it("preserves exact incomplete source and pending request bytes across a module reload", async () => {
    const draft = fixture();
    const before = JSON.stringify(draft.pending);
    await saveSemanticDraftV2(draft);
    vi.resetModules();
    const reloaded = await import("./semanticDraftV2");
    const raw = await reloaded.loadSemanticDraftV2(
      draft.ownerId,
      draft.ritualId,
    );
    expect(raw).toEqual(draft);
    const restored = readSemanticDraftV2(raw, draft.ownerId, draft.ritualId)!;
    expect(JSON.stringify(restored.pending)).toBe(before);
    expect(restored.sourceBuffer).toBe(draft.sourceBuffer);
    expect(restored.documentJson).toBe(documentJson);
    expect(readSemanticDraftV2(raw, createUuidV7(), draft.ritualId)).toBeNull();
    expect(
      await reloaded.loadSemanticDraftV2(createUuidV7(), draft.ritualId),
    ).toBeUndefined();
  });

  it("isolates an older tab's writes and confirmations from the v2 slot", async () => {
    const draft = { ...fixture(), sourceDirty: false, sourceConflict: false };
    await saveSemanticDraftV2(draft);
    const old = {
      ...draft,
      sourceDialect: "pug" as const,
      documentJson: '{"format":"magickli-ritual","version":1,"nodes":[]}',
      pending: null,
    };
    await saveSemanticDraft(old);
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      draft,
    );
    const confirmed = receipt(draft);
    expect(await confirmSemanticSaveV2(confirmed)).toBe("retained-recovery");
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual({
      ...draft,
      baseRevisionId: confirmed.expectedRevisionId,
      baseVersion: confirmed.expectedVersion,
      pending: null,
    });
    expect(
      await clearSemanticDraftV2({
        ...draft,
        baseRevisionId: confirmed.expectedRevisionId,
        baseVersion: confirmed.expectedVersion,
        pending: null,
      }),
    ).toBe(true);
    expect(
      await loadSemanticDraftV2(draft.ownerId, draft.ritualId),
    ).toBeUndefined();
    expect(
      await loadSemanticPublicationV2(draft.ownerId, draft.ritualId),
    ).toEqual(confirmed);
    expect(await loadSemanticDraft(draft.ownerId, draft.ritualId)).toEqual(old);
    expect(
      await loadSemanticPublication(draft.ownerId, draft.ritualId),
    ).toBeUndefined();
  });

  it("retains valid follow-up source atomically and refuses a late competing confirmation", async () => {
    const draft = fixture();
    await saveSemanticDraftV2(draft);
    const confirmed = receipt(draft);
    const followUp: SemanticDraftV2 = {
      ...draft,
      baseRevisionId: confirmed.expectedRevisionId,
      baseVersion: confirmed.expectedVersion,
      pending: null,
      updatedAt: 2,
    };
    expect(await confirmSemanticSaveV2(confirmed, followUp)).toBe(true);
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      followUp,
    );
    expect(
      await confirmSemanticSaveV2({
        ...confirmed,
        operationId: createUuidV7(),
        expectedVersion: 1,
      }),
    ).toBe(false);
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      followUp,
    );
  });

  it("retains unsupported stored data for download even when a receipt names its operation", async () => {
    const draft = fixture();
    await saveSemanticDraftV2(draft);
    const unsupported = {
      ...draft,
      pending: { ...draft.pending!, version: 5 },
    };
    const raw = new Dexie("magickli-semantic-editor-v2");
    await raw.open();
    await raw.table("drafts").put(unsupported);
    raw.close();
    const loaded = await loadSemanticDraftV2(draft.ownerId, draft.ritualId);
    expect(loaded).toEqual(unsupported);
    expect(
      readSemanticDraftV2(loaded, draft.ownerId, draft.ritualId),
    ).toBeNull();
    await expect(saveSemanticDraftV2(draft)).rejects.toBeInstanceOf(
      UnsupportedSemanticDraftError,
    );
    await expect(clearSemanticDraftV2(draft)).rejects.toBeInstanceOf(
      UnsupportedSemanticDraftError,
    );
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      unsupported,
    );
    const confirmed = receipt(draft);
    const followUp: SemanticDraftV2 = {
      ...draft,
      baseRevisionId: confirmed.expectedRevisionId,
      baseVersion: 2,
      pending: null,
    };
    expect(await confirmSemanticSaveV2(confirmed, followUp)).toBe(
      "retained-unsupported",
    );
    expect(await loadSemanticDraftV2(draft.ownerId, draft.ritualId)).toEqual(
      unsupported,
    );
    expect(
      await loadSemanticPublicationV2(draft.ownerId, draft.ritualId),
    ).toEqual(confirmed);
  });

  it("refuses version mismatches without normalizing a request or reading getters", () => {
    const draft = fixture();
    for (const invalid of [
      { ...draft, sourceDialect: "pug" },
      {
        ...draft,
        documentJson: documentJson.replace('"version": 2', '"version": 1'),
      },
      { ...draft, pending: { ...draft.pending!, version: 3 } },
      {
        ...draft,
        pending: {
          ...draft.pending!,
          source: documentJson.replace('"version": 2', '"version": 1'),
        },
      },
      { ...draft, pending: { ...draft.pending!, expectedVersion: 2 } },
      { ...draft, extra: "unknown" },
    ])
      expect(
        readSemanticDraftV2(invalid, draft.ownerId, draft.ritualId),
      ).toBeNull();
    const getter = vi.fn(() => draft.documentJson);
    expect(
      readSemanticDraftV2(
        {
          ...draft,
          get documentJson() {
            return getter();
          },
        },
        draft.ownerId,
        draft.ritualId,
      ),
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    const inComposition = {
      ...draft,
      sourceBuffer: draft.sourceBuffer + "\ud800",
    };
    expect(
      readSemanticDraftV2(inComposition, draft.ownerId, draft.ritualId)
        ?.sourceBuffer,
    ).toBe(inComposition.sourceBuffer);
  });
});
