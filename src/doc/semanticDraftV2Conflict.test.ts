import { expect, it } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { readSemanticDraftV2 } from "./semanticDraftV2Contract";

function fixture() {
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
  };
  const documentJson = '{"format":"magickli-ritual","version":2,"nodes":[]}';
  return {
    ...base,
    title: "Synthetic conflict",
    documentJson,
    sourceBuffer: "incomplete Source \ud800",
    sourceIdentities: [],
    sourceDialect: "pug-v2",
    sourceDirty: true,
    sourceConflict: true,
    visualRecovery: {
      format: "magickli-ritual-visual-recovery",
      version: 1,
      editorJson: "synthetic retained Visual \ud800",
    },
    pending: {
      version: 4,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: base.ownerId,
      ritualId: base.ritualId,
      expectedRevisionId: base.baseRevisionId,
      expectedVersion: 1,
      source: documentJson,
      title: "Exact earlier sealed name",
    },
    updatedAt: 1,
  };
}
it.each([
  [false, false, true],
  [false, true, true],
  [true, false, false],
  [true, true, true],
])(
  "checks dirty=%s/conflict=%s with Visual recovery (accepted=%s)",
  (sourceDirty, sourceConflict, accepted) => {
    const row = { ...fixture(), sourceDirty, sourceConflict };
    const checked = readSemanticDraftV2(row, row.ownerId, row.ritualId);
    if (!accepted) expect(checked).toBeNull();
    else {
      expect(checked).toEqual(row);
      expect(checked).not.toBe(row);
      expect(checked!.pending).toEqual(row.pending);
      expect(Object.isFrozen(checked!.pending)).toBe(true);
      expect(checked!.sourceBuffer).toBe(row.sourceBuffer);
      expect(checked!.visualRecovery!.editorJson).toBe(
        row.visualRecovery.editorJson,
      );
    }
  },
);
it("does not use a conflict marker to bypass recovery or identity validation", () => {
  const row = fixture();
  for (const invalid of [
    { visualRecovery: { ...row.visualRecovery, version: 2 } },
    { visualRecovery: { ...row.visualRecovery, extra: "unknown" } },
    {
      sourceIdentities: [
        { at: row.sourceBuffer.length + 1, id: "Person0000000001" },
      ],
    },
    { pending: { ...row.pending, expectedVersion: 2 } },
  ]) {
    expect(
      readSemanticDraftV2({ ...row, ...invalid }, row.ownerId, row.ritualId),
    ).toBeNull();
  }
});
