// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import {
  openCurrentRitualOfficeMappingAction,
  saveRitualOfficeMappingAction,
} from "./ritualOfficeMappingActions";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  open: vi.fn(),
  save: vi.fn(),
  factory: vi.fn(),
}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: { synthetic: true } }));
vi.mock("@/temples/ritualOfficeMappingSql", () => ({
  createSqlRitualOfficeMappingService: mocks.factory,
}));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.factory.mockReturnValue({ openCurrent: mocks.open, save: mocks.save });
});
it.each([
  [openCurrentRitualOfficeMappingAction, "open"],
  [saveRitualOfficeMappingAction, "save"],
] as const)(
  "delegates unknown input unchanged and supplies the fresh session reader: %s",
  async (action, name) => {
    const input = { synthetic: "untrusted request" },
      result = { ok: false, code: "INVALID_REQUEST" };
    mocks[name].mockResolvedValue(result);
    expect(await action(input)).toBe(result);
    expect(mocks.factory).toHaveBeenCalledWith(
      { synthetic: true },
      mocks.actor,
    );
    expect(mocks[name]).toHaveBeenCalledWith(input);
    mocks[name].mockRejectedValueOnce(
      new Error("Synthetic private failure details"),
    );
    expect(await action(input)).toEqual({ ok: false, code: "UNAVAILABLE" });
  },
);
