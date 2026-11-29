import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readinessDeploymentFixture } from "./readinessDeployment.fixture";
import { createResearchReadinessPageReader } from "./readinessSession";

const now = 1900000000000,
  deployment = readinessDeploymentFixture(now);
const headers = () =>
  new Headers({ host: "research.example.test", cookie: "synthetic-cookie" });
const session = () => ({
  user: { id: deployment.operatorId },
  session: {
    id: "019aa111-0000-7000-8000-000000000002",
    userId: deployment.operatorId,
    expiresAt: new Date(now + 120000),
  },
});
const setup = () => {
  const reserve = vi.fn(
      async (_request: Request, _now: Date, _check: () => void) => true,
    ),
    readSession = vi.fn(async (_headers: Headers, _check: () => void) =>
      session(),
    );
  return {
    reserve,
    readSession,
    read: createResearchReadinessPageReader({ reserve, readSession }),
  };
};
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
});
afterEach(() => {
  vi.restoreAllMocks();
});
it("reserves before uncached session work and returns only an opaque hint bounded by the readiness lease", async () => {
  const s = setup();
  const value = await s.read(
    deployment,
    headers(),
    new AbortController().signal,
  );
  expect(s.reserve.mock.invocationCallOrder[0]).toBeLessThan(
    s.readSession.mock.invocationCallOrder[0],
  );
  expect(value).toEqual({
    identity: expect.stringMatching(/^[a-f0-9]{64}$/),
    expiresAt: deployment.expiresAtMs,
  });
  expect(JSON.stringify(value)).not.toContain(deployment.operatorId);
});
it.each([
  {},
  { host: "other.example.test", cookie: "x" },
  { host: "research.example.test" },
  { host: "research.example.test", cookie: "x", forwarded: "for=synthetic" },
  { host: "research.example.test", cookie: "x", "x-forwarded-proto": "http" },
  {
    host: "research.example.test",
    cookie: "x",
    "sec-fetch-site": "cross-site",
  },
])("rejects cheap ingress before database readers: %s", async (value) => {
  const s = setup();
  expect(
    await s.read(
      deployment,
      new Headers(value as Record<string, string>),
      new AbortController().signal,
    ),
  ).toBeNull();
  expect(s.reserve).not.toHaveBeenCalled();
  expect(s.readSession).not.toHaveBeenCalled();
});
it("refuses an expired or not-yet-valid readiness lease before budget/auth work", async () => {
  for (const d of [
    { ...deployment, expiresAtMs: now },
    { ...deployment, beginsAtMs: now + 1 },
  ]) {
    const s = setup();
    expect(await s.read(d, headers(), new AbortController().signal)).toBeNull();
    expect(s.reserve).not.toHaveBeenCalled();
  }
});
it("does not read a session when the atomic quota is refused", async () => {
  const s = setup();
  s.reserve.mockResolvedValue(false);
  expect(
    await s.read(deployment, headers(), new AbortController().signal),
  ).toBeNull();
  expect(s.readSession).not.toHaveBeenCalled();
});
it.each(["other-user", "expired", "missing", "wrong-user-link"])(
  "does not reveal readiness for %s",
  async (fault) => {
    const s = setup();
    const value = session();
    if (fault === "other-user")
      value.user.id = "019aa111-0000-7000-8000-000000000003";
    if (fault === "expired") value.session.expiresAt = new Date(now);
    if (fault === "wrong-user-link")
      value.session.userId = "019aa111-0000-7000-8000-000000000003";
    s.readSession.mockResolvedValue(
      fault === "missing" ? (null as never) : value,
    );
    expect(
      await s.read(deployment, headers(), new AbortController().signal),
    ).toBeNull();
  },
);
it("caps a hint by an earlier genuine session expiry", async () => {
  const s = setup();
  s.readSession.mockResolvedValue({
    ...session(),
    session: { ...session().session, expiresAt: new Date(now + 1000) },
  });
  expect(
    (await s.read(deployment, headers(), new AbortController().signal))
      ?.expiresAt,
  ).toBe(now + 1000);
});
it("does not start session work after expiry or cancellation during the quota await", async () => {
  for (const fault of ["expiry", "abort"]) {
    vi.mocked(Date.now).mockReturnValue(now);
    const s = setup(),
      controller = new AbortController();
    s.reserve.mockImplementation(async () => {
      if (fault === "expiry")
        vi.mocked(Date.now).mockReturnValue(deployment.expiresAtMs);
      else controller.abort();
      return true;
    });
    expect(await s.read(deployment, headers(), controller.signal)).toBeNull();
    expect(s.readSession).not.toHaveBeenCalled();
  }
});
it("refuses a session response returned after the original lease or a backwards wall clock", async () => {
  for (const next of [deployment.expiresAtMs, now - 1]) {
    vi.mocked(Date.now).mockReturnValue(now);
    const s = setup();
    s.readSession.mockImplementation(async () => {
      vi.mocked(Date.now).mockReturnValue(next);
      return session();
    });
    expect(
      await s.read(deployment, headers(), new AbortController().signal),
    ).toBeNull();
  }
});
it("captures the descriptor and request headers before the first await", async () => {
  const s = setup(),
    d = { ...deployment },
    h = headers();
  s.reserve.mockImplementation(async () => {
    d.operatorId = "019aa111-0000-7000-8000-000000000003";
    h.set("cookie", "changed");
    return true;
  });
  expect(await s.read(d, h, new AbortController().signal)).not.toBeNull();
  expect(s.readSession.mock.calls[0][0].get("cookie")).toBe("synthetic-cookie");
});
it("does not leak quota/auth exceptions", async () => {
  const s = setup();
  s.readSession.mockRejectedValue(Error("private diagnostic"));
  expect(
    await s.read(deployment, headers(), new AbortController().signal),
  ).toBeNull();
});
