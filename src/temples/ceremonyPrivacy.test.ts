// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parsePrepareCeremonyCreate } from "./ceremonyCommands";
import { readCeremonyEnteredDraftPreviews } from "./ceremonyPrivacy";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const candidate = (
  entryId: string,
  rolePreview = "candidate",
  roleTruncated = false,
) => ({ entryId, rolePreview, roleTruncated });
describe("pure ceremony privacy preview ownership", () => {
  it("groups pointers without deduplicating equal truncated previews or inventing people", () => {
    const input = [
      candidate(id(1)),
      candidate(id(2), "x".repeat(128), true),
      candidate(id(2), "x".repeat(128), true),
    ];
    const result = readCeremonyEnteredDraftPreviews(input, false);
    expect(result).toEqual({
      entries: [
        {
          entryId: id(1),
          roles: [{ rolePreview: "candidate", roleTruncated: false }],
        },
        {
          entryId: id(2),
          roles: [
            { rolePreview: "x".repeat(128), roleTruncated: true },
            { rolePreview: "x".repeat(128), roleTruncated: true },
          ],
        },
      ],
      unmanagedDraftChoices: false,
    });
    expect(Object.isFrozen(result?.entries[1].roles)).toBe(true);
    expect(Object.isFrozen(result?.entries[1].roles[0])).toBe(true);
    input[0].rolePreview = "changed";
    expect(result?.entries[0].roles[0].rolePreview).toBe("candidate");
  });
  it("keeps supported IDs erasable while omitting malformed display data", () => {
    const value = readCeremonyEnteredDraftPreviews(
      [
        candidate("invalid"),
        candidate(id(1), "x".repeat(129)),
        { entryId: id(2), rolePreview: null, roleTruncated: false },
      ],
      false,
    );
    expect(value).toEqual({
      entries: [
        { entryId: id(1), roles: [] },
        { entryId: id(2), roles: [] },
      ],
      unmanagedDraftChoices: true,
    });
    expect(readCeremonyEnteredDraftPreviews([], true)).toEqual({
      entries: [],
      unmanagedDraftChoices: true,
    });
  });
  it("accepts the64-row boundary and refuses an unbounded or unowned projection", () => {
    expect(
      readCeremonyEnteredDraftPreviews(
        Array.from({ length: 64 }, (_, i) => candidate(id(i + 1))),
        false,
      )?.entries,
    ).toHaveLength(64);
    for (const value of [
      null,
      {},
      Array.from({ length: 65 }, () => candidate(id(1))),
      [null],
      [{ ...candidate(id(1)), extra: true }],
    ])
      expect(readCeremonyEnteredDraftPreviews(value, false)).toBeNull();
    expect(readCeremonyEnteredDraftPreviews([], null)).toBeNull();
    let reads = 0;
    const row = { ...candidate(id(1)) };
    Object.defineProperty(row, "entryId", {
      enumerable: true,
      get() {
        reads++;
        return id(1);
      },
    });
    expect(readCeremonyEnteredDraftPreviews([row], false)).toBeNull();
    expect(reads).toBe(0);
  });
});
describe("pure current ceremony preparation scope", () => {
  const input = () => ({
    version: 1,
    expectedActorId: id(1),
    templeId: id(2),
    ritualId: id(3),
  });
  it("owns exactly an account and selected scope", () => {
    const value = parsePrepareCeremonyCreate(input());
    expect(value).toEqual(input());
    expect(Object.isFrozen(value)).toBe(true);
  });
  it.each(
    [
      {},
      null,
      [],
      { ...input(), version: 2 },
      { ...input(), role: "candidate" },
      { ...input(), expectedContentSha256: "a".repeat(64) },
      { ...input(), expectedActorId: null },
      { ...input(), ritualId: id(3).toUpperCase() },
    ].map((value) => ({ value })),
  )("refuses extra or invalid scope data: $value", ({ value }) =>
    expect(parsePrepareCeremonyCreate(value)).toBeNull(),
  );
});
