// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  factory: vi.fn(),
  list: vi.fn(),
  prepareCreate: vi.fn(),
  create: vi.fn(),
  privacy: vi.fn(),
  clearLabel: vi.fn(),
  redactEnteredParticipant: vi.fn(),
  withdraw: vi.fn(),
  titles: vi.fn(),
  db: { synthetic: true },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: mocks.db }));
vi.mock("@/temples/ceremonySql", () => ({
  createSqlCeremonyService: mocks.factory,
}));
vi.mock("@/temples/ritualOfficeMappingChooserSql", () => ({
  readSelectedTempleRitualTitles: mocks.titles,
}));

import { TempleRitualScopeFailure } from "@/temples/templeRitualScopeSql";
import {
  clearCeremonyLabelAction,
  createCeremonyAction,
  eraseCeremonyEntryAction,
  listCeremoniesAction,
  prepareCeremonyCreateAction,
  readCeremonyPrivacyAction,
  withdrawCeremonyRevisionAction,
} from "./ceremonyAdminActions";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const input = () => ({
  version: 1,
  expectedActorId: id(1),
  templeId: id(2),
  before: null,
});
const privacyInput = () => ({
  version: 1,
  expectedActorId: id(1),
  ceremonyId: id(3),
  afterRevision: 0,
});
const row = (n = 3, ritual = 5) => ({
  ceremonyId: id(n),
  ritualId: id(ritual),
  label: null,
  performanceInstantMs: 0,
  timeZone: "UTC",
  headVersion: 2,
  latestRevision: 1,
  latestRetained: true,
  retainedCopies: true,
});
const direct = [
  { kind: "prepareCreate", action: prepareCeremonyCreateAction },
  { kind: "privacy", action: readCeremonyPrivacyAction },
  { kind: "clearLabel", action: clearCeremonyLabelAction },
  { kind: "redactEnteredParticipant", action: eraseCeremonyEntryAction },
  { kind: "withdraw", action: withdrawCeremonyRevisionAction },
] as const;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.factory.mockReturnValue(mocks);
  mocks.list.mockResolvedValue({
    ok: true,
    ceremonies: [
      { ...row(), private: "SYNTHETIC_PRIVATE_DETAIL" },
      row(4, 6),
      row(7, 5),
    ],
    nextCursor: null,
  });
  mocks.titles.mockResolvedValue({
    templeId: id(2),
    rituals: [
      {
        id: id(5),
        title: "Synthetic title",
        private: "SYNTHETIC_PRIVATE_DETAIL",
      },
    ],
  });
  mocks.privacy.mockResolvedValue({
    ok: true,
    snapshot: {
      ceremonyId: id(3),
      templeId: id(2),
      ritualId: id(5),
      headVersion: 1,
      latestRevision: 0,
      label: null,
      performanceInstantMs: 0,
      timeZone: "UTC",
      enteredDraftEntries: [],
      unmanagedDraftChoices: false,
    },
    revisions: [],
  });
});
describe("admin action projections and current-authority delegation", () => {
  it.each(direct)(
    "delegates $kind with the verified server actor function, not a claimed client identity",
    async ({ kind, action }) => {
      const value = Object.freeze(
        kind === "privacy" ? privacyInput() : { synthetic: "request" },
      );
      mocks[kind].mockResolvedValue({ ok: false, code: "ACCOUNT_CHANGED" });
      expect(await action(value)).toEqual({
        ok: false,
        code: "ACCOUNT_CHANGED",
      });
      expect(mocks.factory).toHaveBeenCalledWith(mocks.db, mocks.actor);
      expect(mocks[kind]).toHaveBeenCalledWith(value);
    },
  );
  it.each(direct)(
    "hides $kind transport failures",
    async ({ kind, action }) => {
      mocks[kind].mockRejectedValue(new Error("SYNTHETIC_PRIVATE_DETAIL"));
      expect(await action(kind === "privacy" ? privacyInput() : {})).toEqual({
        ok: false,
        code: "UNAVAILABLE",
      });
    },
  );
  it("prepares one bounded sorted title set and emits only closed list/title metadata", async () => {
    const result = await listCeremoniesAction(input());
    expect(result.ok).toBe(true);
    expect(mocks.titles).toHaveBeenCalledWith(mocks.db, mocks.actor, {
      version: 1,
      expectedActorId: id(1),
      templeId: id(2),
      ritualIds: [id(5), id(6)],
    });
    expect(mocks.factory).toHaveBeenCalledWith(mocks.db, mocks.actor);
    expect(mocks.list).toHaveBeenCalledWith(input());
    if (!result.ok) throw new Error("Expected list");
    expect(result.templeId).toBe(id(2));
    expect(result.ceremonies[0]).toEqual(row());
    expect(result.titles).toEqual([{ id: id(5), title: "Synthetic title" }]);
    expect(JSON.stringify(result)).not.toContain("SYNTHETIC_PRIVATE_DETAIL");
  });
  it.each([
    "NOT_FOUND",
    "NOT_AUTHENTICATED",
    "ACCOUNT_CHANGED",
    "INVALID_REQUEST",
  ] as const)(
    "discards earlier list metadata after a known title-lookup %s denial",
    async (code) => {
      mocks.titles.mockRejectedValue(new TempleRitualScopeFailure(code));
      expect(await listCeremoniesAction(input())).toEqual({ ok: false, code });
    },
  );
  it("keeps authorized list metadata when only title transport is unavailable", async () => {
    mocks.titles.mockRejectedValue(new Error("SYNTHETIC_PRIVATE_DETAIL"));
    const result = await listCeremoniesAction(input());
    expect(result.ok && result.titles).toBeNull();
    expect(result.ok && result.ceremonies).toHaveLength(3);
    expect(JSON.stringify(result)).not.toContain("SYNTHETIC_PRIVATE_DETAIL");
  });
  it("rejects a mismatched title scope and never looks titles up for an empty page", async () => {
    mocks.titles.mockResolvedValue({ templeId: id(99), rituals: [] });
    expect(await listCeremoniesAction(input())).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
    mocks.titles.mockClear();
    mocks.list.mockResolvedValue({
      ok: true,
      ceremonies: [],
      nextCursor: null,
    });
    expect(await listCeremoniesAction(input())).toEqual({
      ok: true,
      templeId: id(2),
      ceremonies: [],
      nextCursor: null,
      titles: null,
    });
    expect(mocks.titles).not.toHaveBeenCalled();
  });
  it("refuses inexact list requests before any service or title call", async () => {
    expect(await listCeremoniesAction({ ...input(), extra: true })).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
    expect(mocks.factory).not.toHaveBeenCalled();
    expect(mocks.titles).not.toHaveBeenCalled();
  });
  it("projects a large-role Create reply explicitly instead of forwarding the full draft", async () => {
    const value = Object.freeze({ synthetic: "create" });
    mocks.create.mockResolvedValue({
      ok: true,
      replayed: false,
      snapshot: {
        ceremonyId: id(3),
        templeId: id(2),
        ritualId: id(5),
        headVersion: 1,
        latestRevision: 0,
        label: null,
        draft: {
          contentSha256: "a".repeat(64),
          performanceInstantMs: 0,
          timeZone: "UTC",
          bindings: [{ role: "r".repeat(2_000_000), kind: "fallback" }],
        },
        enteredForms: "SYNTHETIC_PRIVATE_DETAIL",
      },
    });
    const result = await createCeremonyAction(value);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result).length).toBeLessThan(600);
    expect(JSON.stringify(result)).not.toMatch(
      /bindings|enteredForms|SYNTHETIC_PRIVATE_DETAIL/,
    );
    expect(mocks.create).toHaveBeenCalledWith(value);
    expect(mocks.factory).toHaveBeenCalledWith(mocks.db, mocks.actor);
  });
  it("reloads the privacy title under current selected-temple scope instead of retaining an earlier match", async () => {
    const first = await readCeremonyPrivacyAction(privacyInput());
    expect(first.ok && first.title).toBe("Synthetic title");
    expect(mocks.titles).toHaveBeenCalledWith(mocks.db, mocks.actor, {
      version: 1,
      expectedActorId: id(1),
      templeId: id(2),
      ritualIds: [id(5)],
    });
    mocks.titles.mockResolvedValue({ templeId: id(2), rituals: [] });
    const next = await readCeremonyPrivacyAction(privacyInput());
    expect(next.ok && next.title).toBeNull();
  });
  it.each([
    "NOT_FOUND",
    "NOT_AUTHENTICATED",
    "ACCOUNT_CHANGED",
    "INVALID_REQUEST",
  ] as const)(
    "discards privacy metadata after a known decoration %s denial",
    async (code) => {
      mocks.titles.mockRejectedValue(new TempleRitualScopeFailure(code));
      expect(await readCeremonyPrivacyAction(privacyInput())).toEqual({
        ok: false,
        code,
      });
    },
  );
  it("keeps privacy controls available with no title on a transient title fault", async () => {
    mocks.titles.mockRejectedValue(new Error("SYNTHETIC_PRIVATE_DETAIL"));
    const result = await readCeremonyPrivacyAction(privacyInput());
    expect(result.ok && result.title).toBeNull();
    expect(result.ok && result.snapshot.ceremonyId).toBe(id(3));
    expect(JSON.stringify(result)).not.toContain("SYNTHETIC_PRIVATE_DETAIL");
  });
  it("hides synchronous factory and Create transport failures", async () => {
    mocks.create.mockRejectedValue(new Error("SYNTHETIC_PRIVATE_DETAIL"));
    expect(await createCeremonyAction({})).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
    mocks.factory.mockImplementation(() => {
      throw new Error("SYNTHETIC_PRIVATE_DETAIL");
    });
    expect(await listCeremoniesAction(input())).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
  });
});
