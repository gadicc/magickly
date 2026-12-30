// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compareCeremonyMemberKeys,
  parseListCeremonyMembers,
  parseReadCeremonyMembers,
  readCeremonyMemberPage,
  readCeremonySelectedMembers,
} from "./ceremonyMemberChoices";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const scope = { version: 1, expectedActorId: id(1), templeId: id(2) } as const;
const request = { ...scope, after: null };
const row = (n = 3) => ({
  membershipId: id(n),
  displayName: "Synthetic",
  sortKey: "Synthetic",
  nameTruncated: false,
  motto: null,
  mottoTruncated: false,
});
describe("ceremony member chooser boundaries", () => {
  it("owns exact requests without normalization", () => {
    expect(parseListCeremonyMembers(request)).toEqual(request);
    expect(
      parseListCeremonyMembers({
        ...request,
        after: { sortKey: "  Name\t", membershipId: id(3) },
      })?.after?.sortKey,
    ).toBe("  Name\t");
    expect(
      parseReadCeremonyMembers({ ...scope, membershipIds: [id(3), id(4)] })
        ?.membershipIds,
    ).toEqual([id(3), id(4)]);
  });
  it.each([
    [id(4), id(3)],
    [id(3), id(3)],
    Array.from({ length: 65 }, (_, i) => id(i + 10)),
  ])("rejects unsorted, duplicate or excessive IDs", (ids) => {
    expect(
      parseReadCeremonyMembers({ ...scope, membershipIds: ids }),
    ).toBeNull();
  });
  it("rejects unknown fields, accessors, invalid unicode and excessive cursors", () => {
    let reads = 0;
    expect(parseListCeremonyMembers({ ...request, profile: true })).toBeNull();
    expect(
      parseListCeremonyMembers({
        ...request,
        get after() {
          reads++;
          return null;
        },
      }),
    ).toBeNull();
    expect(reads).toBe(0);
    for (const sortKey of ["x".repeat(129), "\ud800", "x\0"]) {
      expect(
        parseListCeremonyMembers({
          ...request,
          after: { sortKey, membershipId: id(3) },
        }),
      ).toBeNull();
    }
    expect(
      parseListCeremonyMembers({
        ...request,
        after: { sortKey: "😀".repeat(128), membershipId: id(3) },
      }),
    ).not.toBeNull();
  });
  it("orders astral labels by code point as PostgreSQL UTF-8 C collation", () => {
    expect("😀" < "\ue000").toBe(true);
    expect(compareCeremonyMemberKeys("😀", "\ue000")).toBeGreaterThan(0);
    expect(compareCeremonyMemberKeys("a", "aa")).toBeLessThan(0);
  });
  it("owns rows and requires exact last-row cursor", () => {
    const members = Array.from({ length: 50 }, (_, i) => row(i + 3)),
      last = members.at(-1)!;
    const source = {
      ok: true,
      templeId: scope.templeId,
      members,
      nextCursor: { sortKey: last.sortKey, membershipId: last.membershipId },
    };
    const result = readCeremonyMemberPage(source, request);
    expect(result?.ok).toBe(true);
    members[0].displayName = "changed";
    expect(result?.ok && result.members[0].displayName).toBe("Synthetic");
    expect(
      readCeremonyMemberPage(
        {
          ...source,
          nextCursor: { sortKey: "other", membershipId: last.membershipId },
        },
        request,
      ),
    ).toBeNull();
  });
  it("rejects swapped scope, duplicate rows, wrong order, unbounded labels and private fields", () => {
    const source = {
      ok: true,
      templeId: scope.templeId,
      members: [row()],
      nextCursor: null,
    };
    expect(
      readCeremonyMemberPage({ ...source, templeId: id(9) }, request),
    ).toBeNull();
    expect(
      readCeremonyMemberPage({ ...source, members: [row(), row()] }, request),
    ).toBeNull();
    expect(
      readCeremonyMemberPage({ ...source, members: [row(4), row(3)] }, request),
    ).toBeNull();
    expect(
      readCeremonyMemberPage(
        { ...source, members: [{ ...row(), userId: id(8) }] },
        request,
      ),
    ).toBeNull();
    expect(
      readCeremonyMemberPage(
        {
          ...source,
          members: [
            {
              ...row(),
              displayName: "x".repeat(129),
              sortKey: "x".repeat(129),
            },
          ],
        },
        request,
      ),
    ).toBeNull();
  });
  it("enforces the prior page boundary and explicit truncation semantics", () => {
    const source = {
      ok: true,
      templeId: scope.templeId,
      members: [row()],
      nextCursor: null,
    };
    expect(
      readCeremonyMemberPage(source, {
        ...request,
        after: { sortKey: "Synthetic", membershipId: id(3) },
      }),
    ).toBeNull();
    expect(
      readCeremonyMemberPage(
        { ...source, members: [{ ...row(), nameTruncated: true }] },
        request,
      ),
    ).toBeNull();
  });
  it("selected replies are only a sorted unique subset of requested original IDs", () => {
    const selected = { ...scope, membershipIds: [id(3), id(5)] };
    expect(
      readCeremonySelectedMembers(
        { ok: true, templeId: scope.templeId, members: [row(3)] },
        selected,
      )?.ok,
    ).toBe(true);
    expect(
      readCeremonySelectedMembers(
        { ok: true, templeId: scope.templeId, members: [] },
        selected,
      )?.ok,
    ).toBe(true);
    expect(
      readCeremonySelectedMembers(
        { ok: true, templeId: scope.templeId, members: [row(4)] },
        selected,
      ),
    ).toBeNull();
    expect(
      readCeremonySelectedMembers(
        { ok: true, templeId: scope.templeId, members: [row(5), row(3)] },
        selected,
      ),
    ).toBeNull();
  });
  it("keeps failed lookup distinct from absent enrollment", () => {
    expect(
      readCeremonySelectedMembers(
        { ok: false, code: "UNAVAILABLE" },
        { ...scope, membershipIds: [id(3)] },
      ),
    ).toEqual({ ok: false, code: "UNAVAILABLE" });
    expect(
      readCeremonySelectedMembers(
        { ok: false, code: "STALE_BINDING" },
        { ...scope, membershipIds: [id(3)] },
      ),
    ).toBeNull();
  });
});
