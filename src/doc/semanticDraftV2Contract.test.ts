import { expect, it } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { readSemanticDraftV2 } from "./semanticDraftV2Contract";

it("keeps current content budgets independent of a valid pending request at the same CAS base", () => {
  const ownerId = createUuidV7(),
    ritualId = createUuidV7(),
    baseRevisionId = createUuidV7();
  const compact = '{"format":"magickli-ritual","version":2,"nodes":[]}';
  const documentJson = " ".repeat(4 * 1024 * 1024 - compact.length) + compact;
  const pendingSource = " ".repeat(1024 * 1024 - compact.length) + compact;
  const frame = {
    ownerId,
    ritualId,
    baseRevisionId,
    baseVersion: 1,
    title: "t".repeat(40_000),
    documentJson,
    sourceBuffer: "x".repeat(4 * 1024 * 1024),
    sourceDialect: "pug-v2",
    sourceDirty: true,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
  };
  const pending = {
    version: 4,
    kind: "save",
    operationId: createUuidV7(),
    expectedActorId: ownerId,
    ritualId,
    expectedRevisionId: baseRevisionId,
    expectedVersion: 1,
    title: "p".repeat(500),
    source: pendingSource,
  };
  expect(readSemanticDraftV2(frame, ownerId, ritualId)).not.toBeNull();
  expect(
    readSemanticDraftV2({ ...frame, pending }, ownerId, ritualId),
  ).not.toBeNull();
  for (const change of [
    { title: frame.title + "x" },
    { sourceBuffer: frame.sourceBuffer + "x" },
  ]) {
    expect(
      readSemanticDraftV2({ ...frame, ...change }, ownerId, ritualId),
    ).toBeNull();
    expect(
      readSemanticDraftV2({ ...frame, ...change, pending }, ownerId, ritualId),
    ).toBeNull();
  }
  expect(
    readSemanticDraftV2(
      { ...frame, documentJson: documentJson + " " },
      ownerId,
      ritualId,
    ),
  ).toBeNull();
  expect(
    readSemanticDraftV2(
      { ...frame, documentJson: documentJson + " ", pending },
      ownerId,
      ritualId,
    ),
  ).toBeNull();
  expect(
    readSemanticDraftV2(
      { ...frame, pending: { ...pending, title: pending.title + "p" } },
      ownerId,
      ritualId,
    ),
  ).toBeNull();
  expect(
    readSemanticDraftV2(
      { ...frame, pending: { ...pending, source: pending.source + " " } },
      ownerId,
      ritualId,
    ),
  ).toBeNull();
});
