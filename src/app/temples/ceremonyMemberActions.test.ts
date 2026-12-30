// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  list: vi.fn(),
  selected: vi.fn(),
  db: {},
  factory: vi.fn(),
}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: mocks.db }));
vi.mock("@/temples/ceremonyMemberChoicesSql", () => ({
  createSqlCeremonyMemberChoices: mocks.factory,
}));

import {
  listCeremonyMembersAction,
  readCeremonySelectedMembersAction,
} from "./ceremonyMemberActions";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.factory.mockReturnValue({ list: mocks.list, selected: mocks.selected });
});
describe("ceremony member action composition", () => {
  it.each([
    [listCeremonyMembersAction, "list"],
    [readCeremonySelectedMembersAction, "selected"],
  ] as const)(
    "uses the actual verified session getter and forwards closed kernel replies: %s",
    async (action, method) => {
      const request = { synthetic: "raw boundary" },
        result = { ok: false, code: "ACCOUNT_CHANGED" };
      mocks[method].mockResolvedValue(result);
      expect(await action(request)).toBe(result);
      expect(mocks.factory).toHaveBeenCalledWith(mocks.db, mocks.actor);
      expect(mocks[method]).toHaveBeenCalledWith(request);
    },
  );
});
