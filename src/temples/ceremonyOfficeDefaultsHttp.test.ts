// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS,
  CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES,
} from "./ceremonyOfficeDefaults";
import { fetchCeremonyOfficeDefaults } from "./ceremonyOfficeDefaultsFetch";
import { createCeremonyOfficeDefaultsHttpHandler } from "./ceremonyOfficeDefaultsHttp";

vi.mock("server-only", () => ({}));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const origin = "https://synthetic.example.invalid",
  url = origin + "/api/temples/ceremonies/office-defaults";
const command = {
  version: 1,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  locale: "en",
  expectedContentSha256: "a".repeat(64),
};
const value = () => ({
  ok: true as const,
  templeId: id(2),
  ritualId: id(3),
  contentSha256: command.expectedContentSha256,
  roles: [{ role: "stolistes", office: "stolistes" }],
});
const resolve = vi.fn(),
  actor = vi.fn();
const api = () => createCeremonyOfficeDefaultsHttpHandler(resolve, actor);
function request(
  body: BodyInit = JSON.stringify(command),
  patch: RequestInit = {},
) {
  return new Request(url, {
    method: "POST",
    headers: { origin, "content-type": "application/json; charset=utf-8" },
    body,
    ...patch,
  });
}
function privateHeaders(r: Response) {
  expect(r.headers.get("cache-control")).toContain("private");
  expect(r.headers.get("cache-control")).toContain("no-store");
  expect(r.headers.get("vary")).toBe("Cookie");
  expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  expect(r.headers.get("pragma")).toBe("no-cache");
  expect(r.headers.get("expires")).toBe("0");
}
beforeEach(() => {
  vi.resetAllMocks();
  actor.mockResolvedValue(id(1));
  resolve.mockResolvedValue(value());
});
describe("separate protected office-default read", () => {
  it("projects only exact office choices and streams privately without copied forms or service extras", async () => {
    resolve.mockResolvedValue({
      ...value(),
      privateProfile: "omit",
      roles: [{ role: "stolistes", office: "stolistes", holder: id(9) }],
    });
    const r = await api()(request());
    privateHeaders(r);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(value());
    expect(resolve).toHaveBeenCalledWith(command);
  });
  it.each([
    ["origin", "https://other.example", 403, "INVALID_ORIGIN"],
    ["origin", "", 403, "INVALID_ORIGIN"],
    ["sec-fetch-site", "same-site", 403, "INVALID_ORIGIN"],
    ["sec-fetch-site", "cross-site", 403, "INVALID_ORIGIN"],
    ["sec-fetch-site", "none", 403, "INVALID_ORIGIN"],
    ["content-type", "text/plain", 415, "INVALID_MEDIA_TYPE"],
    ["content-length", "-1", 400, "INVALID_REQUEST"],
    ["content-length", "16385", 413, "BODY_TOO_LARGE"],
  ] as const)(
    "refuses %s=%s before domain work",
    async (key, v, status, code) => {
      const r = await api()(
        request(undefined, {
          headers: { origin, "content-type": "application/json", [key]: v },
        }),
      );
      privateHeaders(r);
      expect(r.status).toBe(status);
      expect(await r.json()).toEqual({ ok: false, code });
      expect(resolve).not.toHaveBeenCalled();
    },
  );
  it("cancels early refused bodies and refuses guests before reading", async () => {
    const cancel = vi.fn(),
      pull = vi.fn();
    actor.mockResolvedValue(null);
    const body = new ReadableStream({ pull, cancel }, { highWaterMark: 0 });
    const r = await api()(request(body, { duplex: "half" } as RequestInit));
    expect(r.status).toBe(401);
    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(resolve).not.toHaveBeenCalled();
  });
  it("checks actor mismatch and closed commands without a resolver call", async () => {
    const a = await api()(
      request(JSON.stringify({ ...command, expectedActorId: id(9) })),
    );
    expect(a.status).toBe(409);
    expect(await a.json()).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    expect(
      (await api()(request(JSON.stringify({ ...command, ceremonyId: id(4) }))))
        .status,
    ).toBe(400);
    expect(resolve).not.toHaveBeenCalled();
  });
  it("counts actual stream bytes independently from declared length and rejects invalid UTF-8", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(16385));
      },
      cancel,
    });
    const r = await api()(
      request(body, {
        duplex: "half",
        headers: {
          origin,
          "content-type": "application/json",
          "content-length": "1",
        },
      } as RequestInit),
    );
    expect(r.status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
    expect((await api()(request(new Uint8Array([255])))).status).toBe(400);
    expect(resolve).not.toHaveBeenCalled();
  });
  it.each(
    Object.entries(CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS).filter(
      ([c]) =>
        !["INVALID_ORIGIN", "INVALID_MEDIA_TYPE", "BODY_TOO_LARGE"].includes(c),
    ),
  )(
    "returns mapping read failure %s with its own status",
    async (code, status) => {
      resolve.mockResolvedValue({ ok: false, code, privateDetail: "omit" });
      const r = await api()(request());
      expect(r.status).toBe(status);
      privateHeaders(r);
      expect(await r.json()).toEqual({ ok: false, code });
    },
  );
  it.each([
    "REVISION_CHANGED",
    "INVALID_SETTINGS",
    "INVALID_HISTORY",
    "INVALID_ORIGIN",
    "__proto__",
  ])("normalizes an impossible service failure %s", async (code) => {
    resolve.mockResolvedValue({ ok: false, code });
    const r = await api()(request());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ ok: false, code: "UNAVAILABLE" });
  });
  it("bounds the complete success before headers and never reflects a thrown cause", async () => {
    resolve.mockResolvedValue({
      ...value(),
      roles: [
        {
          role: "x".repeat(CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES),
          office: null,
        },
      ],
    });
    let r = await api()(request());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ ok: false, code: "UNAVAILABLE" });
    resolve.mockRejectedValue(Error("synthetic private cause"));
    r = await api()(request());
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain("private cause");
  });
  it("keeps exact large role keys and copied stream chunks within the accepted response budget", async () => {
    const key = "x".repeat(2_000_001);
    resolve.mockResolvedValue({
      ...value(),
      roles: [{ role: key, office: null }],
    });
    const r = await api()(request());
    expect(r.status).toBe(200);
    const reader = r.body!.getReader();
    let chunks = 0,
      size = 0;
    for (;;) {
      const n = await reader.read();
      if (n.done) break;
      expect(n.value.byteLength).toBeLessThanOrEqual(65536);
      size += n.value.byteLength;
      chunks++;
    }
    expect(chunks).toBeGreaterThan(30);
    expect(size).toBeGreaterThan(key.length);
  });
  it("uses the separate browser descriptor over the shared headers/bytes/abort transport", async () => {
    resolve.mockResolvedValue({
      ...value(),
      roles: [{ role: "x".repeat(100_000), office: null }],
    });
    const fetcher = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const r = await api()(
        request(init?.body ?? undefined, { signal: init?.signal }),
      );
      Object.defineProperty(r, "url", { value: url });
      return r;
    }) as unknown as typeof fetch;
    const result = await fetchCeremonyOfficeDefaults(command, {
      origin,
      fetcher,
    });
    expect(result?.status).toBe(200);
    expect(fetcher).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        method: "POST",
      }),
    );
    expect(JSON.stringify(result?.value).length).toBeGreaterThan(100000);
    const r = new Response(" ".repeat(16385), {
      status: 409,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private,no-store",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      },
    });
    Object.defineProperty(r, "url", { value: url });
    expect(
      await fetchCeremonyOfficeDefaults(command, {
        origin,
        fetcher: vi.fn(async () => r),
      }),
    ).toBeNull();
  });
});
