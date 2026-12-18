import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { issueReleaseToken } from "./vercel-oidc.mjs";

const env = {
  GITHUB_ACTIONS: "true",
  GITHUB_OUTPUT: "step-output",
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://identity.example/token?run=1",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-only",
  VERCEL_ORG_ID: "team_example",
};

function harness(...replies: Response[]) {
  const request = vi.fn(async (_url: string, _init: RequestInit) => {
    const response = replies.shift();
    if (!response) throw new Error("private network detail");
    return response;
  });
  const log = vi.fn();
  const append = vi.fn();
  const issue = (overrides = {}) =>
    issueReleaseToken({ ...env, ...overrides }, request, log, append);
  return { issue, request, log, append };
}

describe("Vercel release authentication", () => {
  it("exchanges only the dedicated identity and masks before exporting", async () => {
    const { issue, request, log, append } = harness(
      Response.json({ value: "github.id.token" }),
      Response.json({ access_token: "short-lived" }),
    );
    await issue();
    expect(request).toHaveBeenCalledTimes(2);
    const [[url, github], [endpoint, vercel]] = request.mock.calls;
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      run: "1",
      audience: "https://vercel.com/gadicc/magickly/production-release",
    });
    expect(github.headers).toEqual({ Authorization: "Bearer request-only" });
    expect(endpoint).toBe("https://api.vercel.com/login/oauth/token");
    expect(vercel.method).toBe("POST");
    expect(vercel.headers).toBeUndefined();
    expect(Object.fromEntries(vercel.body as URLSearchParams)).toMatchObject({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: "github.id.token",
      team_id_or_slug: env.VERCEL_ORG_ID,
      policy_id: "pol_51e12b46-c34a-451d-897b-205017f7f958",
    });
    for (const init of [github, vercel]) {
      expect(init.redirect).toBe("error");
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
    expect(log.mock.calls).toEqual([
      ["::add-mask::github.id.token"],
      ["::add-mask::short-lived"],
    ]);
    expect(append).toHaveBeenCalledExactlyOnceWith(
      "step-output",
      "token=short-lived\n",
    );
    expect(log.mock.invocationCallOrder[1]).toBeLessThan(
      append.mock.invocationCallOrder[0],
    );
  });

  it("retries a temporary exchange failure once, never a denial", async () => {
    const { issue, request, append } = harness(
      Response.json({ value: "identity" }),
      new Response(null, { status: 503 }),
      new Response(null, { status: 403 }),
    );
    await expect(issue()).rejects.toThrow("Vercel exchange failed (403)");
    expect(request).toHaveBeenCalledTimes(3);
    expect(append).not.toHaveBeenCalled();
  });

  it.each([
    { GITHUB_ACTIONS: undefined },
    { VERCEL_ORG_ID: "" },
    { ACTIONS_ID_TOKEN_REQUEST_URL: "http://identity.example/" },
    { ACTIONS_ID_TOKEN_REQUEST_TOKEN: "" },
  ])("rejects missing or insecure runner configuration", async (override) => {
    const { issue, request } = harness();
    await expect(issue(override)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    [new Response("private", { status: 403 })],
    [Response.json({ value: "private\ncommand" })],
    [
      Response.json({ value: "identity" }),
      new Response("private", { status: 401 }),
    ],
    [Response.json({ value: "identity" }), new Response("private")],
    [
      Response.json({ value: "identity" }),
      Response.json({ access_token: "private\nkey=value" }),
    ],
    [Response.json({ value: "identity" })],
  ])("fails without leaking data or using a fallback", async (...responses) => {
    const { issue, log, append } = harness(...responses);
    await expect(issue({ VERCEL_TOKEN: "old" })).rejects.toThrow(
      /^(Invalid (GitHub identity|Vercel exchange) response|(GitHub identity|Vercel exchange) failed \((network|401|403)\))$/,
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("private");
    expect(append).not.toHaveBeenCalled();
  });
});

it("both protected release paths scope fresh tokens to provider steps", () => {
  const workflow = readFileSync(".github/workflows/release.yml", "utf8");
  expect(workflow).not.toMatch(/secrets\.VERCEL_TOKEN|GITHUB_ENV|--token\b/);
  const jobs = workflow.split(/^  (?:release|promote_existing):$/m).slice(1);
  expect(jobs).toHaveLength(2);
  for (const [i, job] of jobs.entries()) {
    expect(job).toContain("id-token: write");
    expect(job).toContain("name: Production");
    const phases: string[] = [];
    for (const step of job.split(/^      - /m)) {
      if (step.includes("run: node scripts/vercel-oidc.mjs")) {
        phases.push(/id: (\w+)_auth/.exec(step)?.[1] ?? "");
      }
      const callsProvider =
        /vercel@\S+ (?:pull|env|build|deploy|promote) |node scripts\/(?:existing-promotion(?:-launch)?\.mjs|release-checks\.mjs (?:preflight|staged|promoted))/.test(
          step,
        );
      if (callsProvider) {
        expect(step).toContain(
          "VERCEL_TOKEN: ${{ steps." + phases.at(-1) + "_auth.outputs.token }}",
        );
      } else expect(step).not.toContain("VERCEL_TOKEN");
    }
    expect(phases).toEqual([
      ...(i === 0 ? ["settings", "build", "stage"] : []),
      "checks",
      "promotion",
      "verification",
    ]);
  }
});
