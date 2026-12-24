import { describe, expect, it, vi } from "vitest";
import type { SqlRitualSelectDatabase } from "./sqlPolicy";
import { selectSqlReadRenderIdentity } from "./sqlReadRendered";

vi.mock("server-only", () => ({}));

const parent = {
  id: "01994a00-0000-7000-8000-000000000001",
  currentRevisionId: "01994a00-0000-7000-8000-000000000002",
  currentCompiledArtifactId: "01994a00-0000-7000-8000-000000000003",
};
const artifact = {
  artifactId: parent.currentCompiledArtifactId,
  revisionId: parent.currentRevisionId,
  contentSha256: "a".repeat(64),
  outputFormat: "json-rich-text",
  outputFormatVersion: "2",
};
// Inject impossible driver results only. Actual predicates/FKs are tested on
// PGlite in permissionCheck.test; this adapter makes no SQL-behavior claim.
const driverFault = (row: unknown): SqlRitualSelectDatabase =>
  ({
    select: () => ({ from: () => ({ where: async () => [row] }) }),
  }) as unknown as SqlRitualSelectDatabase;

describe("selected read identity driver fault containment", () => {
  it.each([
    { artifactId: parent.id },
    { revisionId: parent.id },
    { outputFormat: "html" },
    { outputFormatVersion: "3" },
    { contentSha256: "bad-hash" },
  ])("rejects impossible artifact result %j", async (patch) => {
    await expect(
      selectSqlReadRenderIdentity(
        driverFault({ ...artifact, ...patch }),
        parent,
      ),
    ).rejects.toThrow("Invalid selected ritual identity");
  });
  it.each([
    { ritualId: parent.currentRevisionId },
    { revisionId: parent.id },
    { contentSha256: "bad-hash" },
  ])("rejects impossible archive result %j", async (patch) => {
    const row = {
      ritualId: parent.id,
      revisionId: parent.currentRevisionId,
      contentSha256: "a".repeat(64),
      ...patch,
    };
    await expect(
      selectSqlReadRenderIdentity(driverFault(row), {
        ...parent,
        currentCompiledArtifactId: null,
      }),
    ).rejects.toThrow("Invalid selected ritual identity");
  });
  it("owns selection inputs before an asynchronous driver response", async () => {
    const mutable = { ...parent };
    const tx = {
      select: () => ({
        from: () => ({
          where: async () => {
            mutable.id = parent.currentRevisionId;
            mutable.currentRevisionId = parent.id;
            mutable.currentCompiledArtifactId = parent.id;
            return [artifact];
          },
        }),
      }),
    } as unknown as SqlRitualSelectDatabase;
    expect(await selectSqlReadRenderIdentity(tx, mutable)).toEqual({
      source: "artifact",
      ...artifact,
    });
  });
});
