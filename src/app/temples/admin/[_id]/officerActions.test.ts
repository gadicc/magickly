// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  reader: vi.fn(),
  writer: vi.fn(),
}));
vi.mock("@/auth/session", () => ({ getCurrentSqlUserId: mocks.actor }));
vi.mock("@/db/neonFull", () => ({ db: { synthetic: true } }));
vi.mock("@/temples/officerRead", () => ({
  createSqlOfficerReader: () => mocks.reader,
}));
vi.mock("@/temples/officerWrite", () => ({
  createSqlOfficerWriter: () => mocks.writer,
}));

import {
  prepareOfficerAction,
  publishOfficerAction,
  refreshOfficersAction,
} from "./officerActions";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const request = () => ({
  version: 1,
  operationId: id(1),
  expectedActorId: id(2),
  templeId: id(3),
  expectedRevision: 0,
  note: null,
  operations: [
    {
      kind: "addTerm",
      id: id(4),
      label: "Synthetic installation",
      timeZone: "Asia/Jerusalem",
      startsAt: { civil: "2027-04-09T19:00", timeZone: "Asia/Jerusalem" },
      endsAt: null,
    },
  ],
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.actor.mockResolvedValue(id(2));
});
describe("officer admin server actions", () => {
  it("prepares with a verified actor using the actual pure parser and no history read/write", async () => {
    expect(await prepareOfficerAction(request())).toMatchObject({
      ok: true,
      request: {
        operationId: id(1),
        operations: [{ startsAt: "2027-04-09T16:00:00.000Z" }],
      },
    });
    expect(mocks.actor).toHaveBeenCalledOnce();
    expect(mocks.reader).not.toHaveBeenCalled();
    expect(mocks.writer).not.toHaveBeenCalled();
  });
  it("refuses missing and switched sessions before returning prepared commands", async () => {
    mocks.actor.mockResolvedValueOnce(null);
    expect(await prepareOfficerAction(request())).toEqual({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    mocks.actor.mockResolvedValueOnce(id(8));
    expect(await prepareOfficerAction(request())).toEqual({
      ok: false,
      code: "ACCOUNT_CHANGED",
    });
    expect(mocks.writer).not.toHaveBeenCalled();
  });
  it("delegates exact publication input without preparing it again", async () => {
    const input = Object.freeze({ synthetic: "pending canonical bytes" });
    const result = { ok: false, code: "NOT_FOUND" };
    mocks.writer.mockResolvedValue(result);
    expect(await publishOfficerAction(input)).toBe(result);
    expect(mocks.writer.mock.calls[0][0]).toBe(input);
    expect(mocks.reader).not.toHaveBeenCalled();
  });
  it("refreshes only after verifying the expected actor and canonical temple", async () => {
    const result = { ok: false, code: "UNAVAILABLE" };
    mocks.reader.mockResolvedValue(result);
    expect(await refreshOfficersAction(id(3), id(2))).toBe(result);
    expect(mocks.reader).toHaveBeenCalledWith(id(2), id(3));
    mocks.reader.mockClear();
    expect(await refreshOfficersAction(id(3), id(8))).toEqual({
      ok: false,
      code: "ACCOUNT_CHANGED",
    });
    expect(await refreshOfficersAction("route alias", id(2))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(mocks.reader).not.toHaveBeenCalled();
  });
  it("never returns raw session or transport errors", async () => {
    mocks.actor.mockRejectedValueOnce(new Error("SYNTHETIC_PRIVATE_FAILURE"));
    expect(await prepareOfficerAction(request())).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
    mocks.writer.mockRejectedValueOnce(new Error("SYNTHETIC_PRIVATE_FAILURE"));
    expect(await publishOfficerAction({})).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
  });
});
