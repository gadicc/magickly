// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { TempleContextRequest } from "./templeContextContract";
import { createTempleContextHttpHandler } from "./templeContextHttp";

vi.mock("server-only", () => ({}));
const id = "019b085a-0000-7000-8000-000000000001";
const request: TempleContextRequest = {
  version: 1,
  requestId: id,
  expectedActorId: id,
  templeId: null,
  ritualId: id,
  locale: "en",
  expectedContentSha256: "a".repeat(64),
};
const post = (body: string) =>
  new Request("https://example.invalid/api/rituals/temple-context", {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
  });
describe("standalone context POST boundary", () => {
  it("passes an owned exact request to a fresh issuer for every call", async () => {
    const issue = vi.fn(async (value: TempleContextRequest) => ({
      version: 1 as const,
      requestId: value.requestId,
      ownerId: value.expectedActorId,
      templeId: value.templeId,
      ritualId: value.ritualId,
      locale: "en" as const,
      contentSha256: value.expectedContentSha256,
      kind: "authentication-required" as const,
    }));
    const handler = createTempleContextHttpHandler(issue);
    for (let i = 0; i < 2; i++) {
      const response = await handler(post(JSON.stringify(request)));
      expect(response.status).toBe(200);
      expect((await response.json()).kind).toBe("authentication-required");
      expect(response.headers.get("cache-control")).toBe(
        "private, no-store, max-age=0",
      );
    }
    expect(issue).toHaveBeenCalledTimes(2);
    expect(issue.mock.calls[0][0]).toEqual(request);
    expect(Object.isFrozen(issue.mock.calls[0][0])).toBe(true);
  });
  it.each([null, "text/plain", "application/x-www-form-urlencoded"])(
    "rejects a simple request media type %j before issuer work",
    async (contentType) => {
      const issue = vi.fn(),
        headers: Record<string, string> = {};
      if (contentType !== null) headers["content-type"] = contentType;
      const response = await createTempleContextHttpHandler(issue)(
        new Request("https://example.invalid/api/rituals/temple-context", {
          method: "POST",
          headers,
          body: new TextEncoder().encode(JSON.stringify(request)),
        }),
      );
      expect(response.status).toBe(400);
      expect(issue).not.toHaveBeenCalled();
    },
  );
  it.each([
    "{}",
    "not json",
    JSON.stringify({ ...request, templeId: "slug" }),
    JSON.stringify({ ...request, accountEpoch: id }),
    JSON.stringify(request).replace('"version":1', '"version":2,"version":1'),
    " ".repeat(4097),
  ])("refuses invalid request before invoking the issuer: %s", async (body) => {
    const issue = vi.fn();
    const response = await createTempleContextHttpHandler(issue)(post(body));
    expect(response.status).toBe(400);
    expect(issue).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it.each([
    async () => null,
    async () => {
      throw Error("Synthetic internal failure");
    },
  ])(
    "keeps unexpected issuer failures unavailable and private",
    async (issue) => {
      const response = await createTempleContextHttpHandler(issue)(
        post(JSON.stringify(request)),
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "UNAVAILABLE" });
      expect(response.headers.get("vary")).toBe("Cookie");
    },
  );
});
