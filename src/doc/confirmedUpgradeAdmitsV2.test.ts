import { expect, it } from "vitest";
import { confirmedUpgradeAdmitsV2 } from "./confirmedUpgradeAdmitsV2";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import { readRitualUpgradeOperationV2 } from "./ritualUpgradeOperationV2";
import type { SqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";

it("requires the exact repaired title for the accepted head, while preserving source-only and newer-head policies", () => {
  const literal = historic.confirmed;
  const v1 = readRitualUpgradeOperationV2(
    literal,
    literal.ownerId,
    literal.ritualId,
  )!;
  const v2 = readRitualUpgradeOperationV2(
    {
      ...literal,
      version: 2,
      request: { ...literal.request, title: "Chosen" },
    },
    literal.ownerId,
    literal.ritualId,
  )!;
  if (v1.state !== "confirmed" || v2.state !== "confirmed")
    throw Error("Invalid fixture");
  const source: SqlSemanticSourceV2 = {
    title: "Chosen",
    revisionId: literal.outcome.revisionId,
    parentVersion: literal.outcome.version,
    sourceFormat: "magickli-semantic-json",
    sourceFormatVersion: "2",
    source: literal.request.source,
  };
  expect(confirmedUpgradeAdmitsV2(v2, source)).toBe(true);
  for (const title of [null, "", "Other", " Chosen"])
    expect(confirmedUpgradeAdmitsV2(v2, { ...source, title })).toBe(false);
  expect(confirmedUpgradeAdmitsV2(v1, { ...source, title: "Other" })).toBe(
    true,
  );
  expect(
    confirmedUpgradeAdmitsV2(v2, { ...source, source: source.source + " " }),
  ).toBe(false);
  expect(
    confirmedUpgradeAdmitsV2(v2, {
      ...source,
      revisionId: literal.baseRevisionId,
    }),
  ).toBe(false);
  expect(
    confirmedUpgradeAdmitsV2(v2, {
      ...source,
      parentVersion: source.parentVersion - 1,
    }),
  ).toBe(false);
  expect(
    confirmedUpgradeAdmitsV2(v2, {
      ...source,
      title: "Later edit",
      parentVersion: source.parentVersion + 1,
    }),
  ).toBe(true);
});
