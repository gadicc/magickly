// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  factory: vi.fn(),
  read: vi.fn(),
  set: vi.fn(),
  db: { synthetic: true },
}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: mocks.db }));
vi.mock("@/temples/ceremonyConsentSql", () => ({
  createSqlCeremonyConsentService: mocks.factory,
}));

import {
  readCeremonyConsentAction,
  setCeremonyConsentAction,
} from "./ceremonyConsentActions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.factory.mockReturnValue({ read: mocks.read, set: mocks.set });
});
describe("independent consent action boundaries (authority remains in actual SQL tests)", () => {
  it.each(["read", "set"] as const)(
    "binds %s to the real server actor reader and preserves safe refusal",
    async (kind) => {
      const input = Object.freeze({ expectedActorId: "not-authentication" });
      mocks[kind].mockResolvedValue({ ok: false, code: "ACCOUNT_CHANGED" });
      expect(
        await (kind === "read"
          ? readCeremonyConsentAction
          : setCeremonyConsentAction)(input),
      ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
      expect(mocks.factory).toHaveBeenCalledWith(mocks.db, mocks.actor);
      expect(mocks[kind]).toHaveBeenCalledWith(input);
    },
  );
  it.each(["read", "set"] as const)(
    "never returns %s driver details",
    async (kind) => {
      mocks[kind].mockRejectedValue(new Error("SYNTHETIC_PRIVATE_DETAIL"));
      expect(
        await (kind === "read"
          ? readCeremonyConsentAction
          : setCeremonyConsentAction)({}),
      ).toEqual({ ok: false, code: "UNAVAILABLE" });
    },
  );
});
