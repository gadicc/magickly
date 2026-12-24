import { describe, expect, it, vi } from "vitest";
import type { SqlRitualSelectDatabase } from "./sqlPolicy";
import { selectSqlRenderedRitualV2 } from "./sqlRenderedV2";

vi.mock("server-only", () => ({}));
const parent = () => ({
  currentRevisionId: "019af004-0000-7000-8000-000000000001",
  currentCompiledArtifactId: "019af004-0000-7000-8000-000000000002",
});
const artifact = () => ({
  artifactId: parent().currentCompiledArtifactId,
  revisionId: parent().currentRevisionId,
  contentJson: '{"children":[]}',
  contentSha256: "a".repeat(64),
  outputFormat: "json-rich-text",
  outputFormatVersion: "2",
});
function database(rows: unknown[] | Promise<unknown[]>) {
  const limit = vi.fn(() => Promise.resolve(rows));
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return {
    tx: { select } as unknown as SqlRitualSelectDatabase,
    select,
    limit,
  };
}

describe("profile2 selected-output driver boundary (no database)", () => {
  it.each(["currentRevisionId", "currentCompiledArtifactId"] as const)(
    "does no query for null %s",
    async (key) => {
      const d = database([]);
      expect(
        await selectSqlRenderedRitualV2(d.tx, { ...parent(), [key]: null }),
      ).toBeNull();
      expect(d.select).not.toHaveBeenCalled();
    },
  );
  it("returns null for missing output and bounds rows to two", async () => {
    const d = database([]);
    expect(await selectSqlRenderedRitualV2(d.tx, parent())).toBeNull();
    expect(d.limit).toHaveBeenCalledExactlyOnceWith(2);
  });
  it("rejects multiple rows rather than selecting the first", async () => {
    const d = database([artifact(), artifact()]);
    await expect(selectSqlRenderedRitualV2(d.tx, parent())).rejects.toThrow(
      new TypeError("Invalid selected profile-2 ritual output"),
    );
  });
  it.each([
    ["artifactId", "wrong"],
    ["revisionId", "wrong"],
    ["outputFormat", "other"],
    ["outputFormatVersion", "1"],
    ["outputFormatVersion", 2],
    ["contentJson", null],
    ["contentSha256", "A".repeat(64)],
    ["contentSha256", "g".repeat(64)],
    ["contentSha256", "a".repeat(63)],
    ["contentSha256", 123],
  ])("rejects impossible driver field %s=%s", async (key, value) => {
    const d = database([{ ...artifact(), [key as string]: value }]);
    await expect(selectSqlRenderedRitualV2(d.tx, parent())).rejects.toThrow(
      new TypeError("Invalid selected profile-2 ritual output"),
    );
  });
  it("owns parent scalars before await and returns a frozen scalar copy", async () => {
    let resolve!: (rows: unknown[]) => void;
    const d = database(
      new Promise<unknown[]>((done) => {
        resolve = done;
      }),
    );
    const input = parent(),
      row = artifact();
    const pending = selectSqlRenderedRitualV2(d.tx, input);
    input.currentRevisionId = "mutated";
    input.currentCompiledArtifactId = "mutated";
    resolve([row]);
    const result = await pending;
    expect(result).toEqual({
      contentJson: row.contentJson,
      contentSha256: row.contentSha256,
    });
    expect(Object.isFrozen(result)).toBe(true);
    row.contentJson = "mutated";
    expect(result?.contentJson).toBe('{"children":[]}');
  });
});
