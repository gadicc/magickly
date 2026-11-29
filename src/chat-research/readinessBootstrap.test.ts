/** Real bootstrap adapters, fabricated counters/auth; no live database or environment credentials. */
import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  reserve: vi.fn(),
  subject: vi.fn(),
  fresh: vi.fn(),
  db: {},
  auth: {},
}));
vi.mock("../db/neon", () => ({ db: m.db }));
vi.mock("../limits/counters", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../limits/counters")>()),
  reserveTogether: m.reserve,
}));
vi.mock("../limits/request", () => ({ requestClientSubject: m.subject }));
vi.mock("../auth/runtime", () => ({ sqlAuth: m.auth }));
vi.mock("../auth/sqlAuth", () => ({ getFreshSqlSession: m.fresh }));
vi.mock("./managedBootstrap", () => {
  throw Error("Managed private startup must not load");
});
vi.mock("./catalog", () => {
  throw Error("Private catalog must not load");
});

import {
  RESEARCH_READINESS_CLIENT,
  RESEARCH_READINESS_POOL,
} from "../limits/policies";
import { readResearchReadinessPageSession } from "./readinessBootstrap";
import { readinessDeploymentFixture } from "./readinessDeployment.fixture";

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it("uses existing atomic client/pool counters then normal uncached non-refreshing auth without managed configuration", async () => {
  const now = Date.now(),
    d = readinessDeploymentFixture(now),
    headers = new Headers({
      host: new URL(d.origin).host,
      cookie: "synthetic",
    });
  m.subject.mockReturnValue("synthetic-client-subject");
  m.reserve.mockResolvedValue({ ok: true });
  m.fresh.mockResolvedValue({
    user: { id: d.operatorId },
    session: {
      id: "019aa111-0000-7000-8000-000000000002",
      userId: d.operatorId,
      expiresAt: new Date(now + 120000),
    },
  });
  expect(
    await readResearchReadinessPageSession(
      d,
      headers,
      new AbortController().signal,
    ),
  ).toMatchObject({ expiresAt: d.expiresAtMs });
  expect(m.subject).toHaveBeenCalledWith(
    expect.any(Request),
    RESEARCH_READINESS_CLIENT,
    expect.any(Date),
  );
  expect(m.reserve).toHaveBeenCalledWith(
    m.db,
    [
      {
        subject: "synthetic-client-subject",
        limit: RESEARCH_READINESS_CLIENT.limit,
      },
      {
        subject: RESEARCH_READINESS_POOL.subject,
        limit: RESEARCH_READINESS_POOL.limit,
      },
    ],
    1,
    expect.any(Date),
  );
  expect(m.fresh).toHaveBeenCalledWith(m.auth, expect.any(Headers));
});
it("does not reach auth after quota refusal", async () => {
  const d = readinessDeploymentFixture(Date.now());
  m.subject.mockReturnValue("synthetic");
  m.reserve.mockResolvedValue({ ok: false });
  expect(
    await readResearchReadinessPageSession(
      d,
      new Headers({ host: new URL(d.origin).host, cookie: "synthetic" }),
      new AbortController().signal,
    ),
  ).toBeNull();
  expect(m.fresh).not.toHaveBeenCalled();
});
