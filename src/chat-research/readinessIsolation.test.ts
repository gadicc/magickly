import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const handlers = vi.hoisted(() => ({
  local: vi.fn(),
  managed: vi.fn(),
  operator: vi.fn(),
}));
vi.mock("./localServer", () => ({
  handleLocalResearchRequest: handlers.local,
}));
vi.mock("./managedServer", () => ({
  handleManagedResearchRequest: handlers.managed,
}));
vi.mock("./operatorServer", () => ({
  handleOperatorResearchRequest: handlers.operator,
}));

import { readResearchManagedCleanupDeployment } from "./managedCleanupDeployment";
import { createManagedResearchCleanupServer } from "./managedCleanupServer";
import { handleResearchRequest } from "./webServer";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it.each(["api", "catalog", "answers/read", "answers/list"])(
  "denies %s before all normal/private bootstrap in readiness, even with conflicting flags",
  async (path) => {
    vi.stubEnv("MAGICKLI_PRIVATE_RESEARCH_READINESS", "1");
    vi.stubEnv("MAGICKLI_PRIVATE_RESEARCH_MANAGED", "1");
    vi.stubEnv("MAGICKLI_PRIVATE_RESEARCH_OPERATOR", "1");
    const response = await handleResearchRequest(
      new Request("https://research.example.test/chat/research/" + path, {
        method: "POST",
        body: "{}",
      }),
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(handlers.local).not.toHaveBeenCalled();
    expect(handlers.managed).not.toHaveBeenCalled();
    expect(handlers.operator).not.toHaveBeenCalled();
  },
);
it("denies the separate cleanup entry before cleanup config, bearer or credential reads", async () => {
  const env = {
    MAGICKLI_PRIVATE_RESEARCH_READINESS: "1",
    MAGICKLI_PRIVATE_RESEARCH_MANAGED_CLEANUP: "1",
    get MAGICKLI_MANAGED_CLEANUP_DEPLOYMENT_JSON(): never {
      throw Error("Private cleanup config loaded");
    },
    get CRON_SECRET(): never {
      throw Error("Private token loaded");
    },
    get MAGICKLI_MANAGED_CLEANUP_DATABASE_URL(): never {
      throw Error("Private DB credential loaded");
    },
  };
  expect(readResearchManagedCleanupDeployment(env)).toBeNull();
  const response = await createManagedResearchCleanupServer(env)(
    new Request("https://research.example.test/chat/research/cleanup"),
  );
  expect(response.status).toBe(404);
  expect(response.headers.get("cache-control")).toContain("no-store");
});
