// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ceremonyContextFixture } from "../../tests/fixtures/ceremonyContext";
import { CEREMONY_CONTEXT_SOURCE_MAX_BYTES } from "./ceremonyContextContract";
import { createCeremonyContextHttpHandler } from "./ceremonyContextHttp";

vi.mock("server-only", () => ({}));
const post = (
  body: unknown,
  headers: HeadersInit = { "content-type": "application/json" },
) =>
  new Request("https://example.invalid/api/rituals/ceremony-context", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
function privateHeaders(reply: Response) {
  expect(reply.headers.get("cache-control")).toContain("private");
  expect(reply.headers.get("cache-control")).toContain("no-store");
  expect(reply.headers.get("vary")).toBe("Cookie");
  expect(reply.headers.get("x-content-type-options")).toBe("nosniff");
  expect(reply.headers.get("content-type")).toMatch(/^application\/json/);
}
describe("protected read-only ceremony context HTTP boundary", () => {
  it("owns the exact command and emits a minimal measured private reply", async () => {
    const { request, available } = ceremonyContextFixture(),
      issue = vi.fn(async (_input: unknown) => available);
    const response = await createCeremonyContextHttpHandler(issue)(
      post(request),
    );
    expect(response.status).toBe(200);
    privateHeaders(response);
    expect(await response.json()).toEqual(available);
    expect(issue).toHaveBeenCalledOnce();
    expect(issue.mock.calls[0][0]).toEqual(request);
    expect(Object.isFrozen(issue.mock.calls[0][0])).toBe(true);
  });
  it.each([
    "method",
    "media",
    "malformed",
    "duplicate",
    "over-length",
    "over-stream",
    "invalid-command",
  ])("refuses %s before calling domain authority", async (kind) => {
    const { request, available } = ceremonyContextFixture(),
      issue = vi.fn(async (_input: unknown) => available),
      handler = createCeremonyContextHttpHandler(issue);
    const response = await handler(
      kind === "method"
        ? new Request("https://example.invalid", { method: "GET" })
        : kind === "media"
          ? post(request, { "content-type": "text/plain" })
          : kind === "malformed"
            ? post("{")
            : kind === "duplicate"
              ? post(
                  JSON.stringify(request).replace(
                    '"version":1,',
                    '"version":1,"version":1,',
                  ),
                )
              : kind === "over-length"
                ? post(request, {
                    "content-type": "application/json",
                    "content-length": "4097",
                  })
                : kind === "over-stream"
                  ? post(" ".repeat(4097))
                  : post({ ...request, latest: true }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "INVALID_REQUEST" });
    privateHeaders(response);
    expect(issue).not.toHaveBeenCalled();
  });
  it.each([
    "extra",
    "wrong-scope",
    "unknown-kind",
    "over-source",
    "throw",
    "null",
  ])("normalizes %s without reflecting issuer details", async (kind) => {
    const { request, available } = ceremonyContextFixture(),
      issue = vi.fn(async () => {
        if (kind === "throw") throw Error("Synthetic private driver detail");
        return kind === "null"
          ? null
          : {
              ...available,
              ...(kind === "extra"
                ? { artifactId: "private" }
                : kind === "wrong-scope"
                  ? { payloadSha256: "f".repeat(64) }
                  : kind === "unknown-kind"
                    ? { kind: "debug" }
                    : {
                        source: "x".repeat(
                          CEREMONY_CONTEXT_SOURCE_MAX_BYTES + 1,
                        ),
                      }),
            };
      });
    const response = await createCeremonyContextHttpHandler(issue)(
      post(request),
    );
    expect(response.status).toBe(503);
    privateHeaders(response);
    expect(await response.json()).toEqual({ error: "UNAVAILABLE" });
  });
  it.each([
    "denied",
    "authentication-required",
    "temporarily-unavailable",
  ] as const)(
    "keeps typed %s separate from an unscoped HTTP error",
    async (kind) => {
      const { request, scope } = ceremonyContextFixture(),
        value = { ...scope, kind },
        response = await createCeremonyContextHttpHandler(async () => value)(
          post(request),
        );
      expect(response.status).toBe(200);
      privateHeaders(response);
      expect(await response.json()).toEqual(value);
    },
  );
  it("returns a canonical withdrawn tombstone with no copied values or authorization", async () => {
    const { request, withdrawn } = ceremonyContextFixture(),
      response = await createCeremonyContextHttpHandler(async () => withdrawn)(
        post(request),
      ),
      value = await response.json();
    expect(value).toEqual(withdrawn);
    expect(value).not.toHaveProperty("source");
    expect(value).not.toHaveProperty("authorization");
    expect(JSON.stringify(value)).not.toContain("nonce");
  });
  it("preserves two full2,000,001-character keys in controlled HTTP bytes without claiming a valid frozen reader profile", async () => {
    const base = ceremonyContextFixture(),
      keys = ["x".repeat(2_000_001), "y".repeat(2_000_001)],
      input = JSON.parse(base.source);
    input.roles = keys.map((role) => ({ ...input.roles[0], role }));
    const source = JSON.stringify(input),
      hash = createHash("sha256").update(source, "utf8").digest("hex"),
      request = { ...base.request, expectedPayloadSha256: hash };
    if (base.available.kind !== "available") throw Error("Fixture");
    const value = {
        ...base.available,
        source,
        payloadSha256: hash,
        authorization: { ...base.available.authorization, payloadSha256: hash },
      },
      response = await createCeremonyContextHttpHandler(async () => value)(
        post(request),
      );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(
      JSON.parse(body.source).roles.map((row: { role: string }) => row.role),
    ).toEqual(keys);
    expect(
      new TextEncoder().encode(JSON.stringify(body)).byteLength,
    ).toBeGreaterThan(4_000_000);
  });
  it("fits worst JSON-string escaping at the retained-source cap", async () => {
    const { request, available } = ceremonyContextFixture();
    // Controlled issuer byte-boundary proof only; canonical/domain integrity is separate.
    // The structural envelope already implies the global cap: this observes capacity,
    // not an otherwise-unreachable over-cap post-serialization rejection.
    const value = {
        ...available,
        source: '"'.repeat(CEREMONY_CONTEXT_SOURCE_MAX_BYTES),
      },
      response = await createCeremonyContextHttpHandler(async () => value)(
        post(request),
      ),
      bytes = new Uint8Array(await response.arrayBuffer());
    expect(response.status).toBe(200);
    expect(bytes.byteLength).toBeGreaterThan(
      2 * CEREMONY_CONTEXT_SOURCE_MAX_BYTES,
    );
    expect(JSON.parse(new TextDecoder().decode(bytes)).source.length).toBe(
      CEREMONY_CONTEXT_SOURCE_MAX_BYTES,
    );
  });
});
