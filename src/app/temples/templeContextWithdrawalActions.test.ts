// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  actor: vi.fn(),
  factory: vi.fn(),
  db: { synthetic: true },
}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mock.actor }));
vi.mock("@/db/neonFull", () => ({ db: mock.db }));
vi.mock("@/temples/templeContextWithdrawalSql", () => ({
  createSqlTempleContextWithdrawalService: mock.factory,
}));

import {
  openTempleContextWithdrawalAction,
  withdrawEarlierTempleContextsAction,
} from "./templeContextWithdrawalActions";

beforeEach(() => {
  vi.resetAllMocks();
  mock.actor.mockResolvedValue("synthetic-actor");
  mock.factory.mockImplementation(
    (_db: unknown, getActor: () => Promise<string | null>) => ({
      open: async (input: unknown) => ({
        ok: false,
        code: await getActor(),
        input,
      }),
      withdraw: async (input: unknown) => ({
        ok: false,
        code: await getActor(),
        input,
      }),
    }),
  );
});
describe("thin current-session withdrawal server actions", () => {
  it.each([
    openTempleContextWithdrawalAction,
    withdrawEarlierTempleContextsAction,
  ])(
    "binds the actual fresh-session callback and passes owned validation to the service",
    async (action) => {
      const input = { synthetic: "untrusted input" };
      await action(input);
      mock.actor.mockResolvedValueOnce(null);
      await action(input);
      expect(mock.factory).toHaveBeenCalledTimes(2);
      expect(mock.factory).toHaveBeenCalledWith(mock.db, mock.actor);
      expect(mock.actor).toHaveBeenCalledTimes(2);
    },
  );
  it.each([
    openTempleContextWithdrawalAction,
    withdrawEarlierTempleContextsAction,
  ])("never exposes an internal factory error", async (action) => {
    mock.factory.mockImplementationOnce(() => {
      throw Error("Synthetic private database error");
    });
    expect(await action({})).toEqual({ ok: false, code: "UNAVAILABLE" });
  });
});
