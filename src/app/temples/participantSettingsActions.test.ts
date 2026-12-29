// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  factory: vi.fn(),
  db: { synthetic: true },
}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: mocks.db }));
vi.mock("@/temples/participantSettingsSql", () => ({
  createSqlParticipantSettingsService: mocks.factory,
}));

import {
  readParticipantSettingsAction,
  saveParticipantSettingsAction,
} from "./participantSettingsActions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.factory.mockReturnValue({ read: mocks.read, save: mocks.save });
});
describe("thin self-settings server boundaries", () => {
  it.each(["read", "save"] as const)(
    "delegates exact %s data to fresh authorization, without trusting a client actor",
    async (kind) => {
      const input = Object.freeze({ synthetic: "explicit boundary input" }),
        result = { ok: false, code: "ACCOUNT_CHANGED" };
      mocks[kind].mockResolvedValue(result);
      expect(
        await (kind === "read"
          ? readParticipantSettingsAction
          : saveParticipantSettingsAction)(input),
      ).toBe(result);
      expect(mocks.factory).toHaveBeenCalledWith(mocks.db, mocks.actor);
      expect(mocks[kind]).toHaveBeenCalledWith(input);
    },
  );
  it.each(["read", "save"] as const)(
    "hides %s transport errors",
    async (kind) => {
      mocks[kind].mockRejectedValue(new Error("SYNTHETIC_PRIVATE_DETAIL"));
      expect(
        await (kind === "read"
          ? readParticipantSettingsAction
          : saveParticipantSettingsAction)({}),
      ).toEqual({ ok: false, code: "UNAVAILABLE" });
    },
  );
});
