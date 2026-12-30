// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES,
  CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES,
} from "./ceremonyEditorContract";
import { createCeremonyEditorHttpHandlers } from "./ceremonyEditorHttp";

vi.mock("server-only", () => ({}));
const id = (n: number) =>
    `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`,
  sha = "a".repeat(64),
  url = "https://synthetic.example.invalid/api/temples/ceremonies/draft";
const account = { version: 1, expectedActorId: id(1), ceremonyId: id(4) };
const saved = () => ({
  ...account,
  expectedHeadVersion: 3,
  expectedContentSha256: sha,
  performanceInstantMs: 0,
  timeZone: "UTC",
  label: null,
  bindings: [{ role: "stolistes", kind: "fallback" }],
  enteredForms: {},
});
const publication = () => ({
  ...account,
  expectedHeadVersion: 3,
  expectedContentSha256: sha,
  operationId: id(9),
});
const head = () => ({
  ceremonyId: id(4),
  templeId: id(2),
  ritualId: id(3),
  headVersion: 3,
  latestRevision: 1,
  label: null,
  draft: {
    contentSha256: sha,
    performanceInstantMs: 0,
    timeZone: "UTC",
    bindings: [{ role: "stolistes", kind: "fallback" as const }],
  },
});
const draft = () => ({
  ok: true as const,
  snapshot: head(),
  enteredForms: {},
  current: {
    kind: "ready" as const,
    contentSha256: sha,
    roles: [
      { role: "stolistes", title: true, grammar: false, officeBindable: true },
    ],
  },
});
const pin = () => ({
  templeId: id(2),
  ceremonyId: id(4),
  ritualId: id(3),
  revision: 2,
  contentSha256: sha,
  locale: "en" as const,
});
const services = { draft: vi.fn(), saveDraft: vi.fn(), publish: vi.fn() },
  actor = vi.fn();
const api = () => createCeremonyEditorHttpHandlers(services, actor);
function request(
  body: unknown = account,
  options: {
    headers?: Record<string, string>;
    method?: string;
    raw?: string;
    stream?: ReadableStream<Uint8Array>;
    signal?: AbortSignal;
  } = {},
) {
  return new Request(url, {
    method: options.method ?? "POST",
    headers: {
      origin: "https://synthetic.example.invalid",
      "content-type": "application/json; charset=utf-8",
      ...options.headers,
    },
    body: options.stream ?? options.raw ?? JSON.stringify(body),
    ...(options.stream ? { duplex: "half" } : {}),
    signal: options.signal,
  } as RequestInit);
}
function privateHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toContain("private");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("pragma")).toBe("no-cache");
  expect(response.headers.get("expires")).toBe("0");
  expect(response.headers.get("vary")).toBe("Cookie");
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
}
async function failure(response: Response, status: number, code: string) {
  privateHeaders(response);
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ ok: false, code });
}
beforeEach(() => {
  vi.resetAllMocks();
  actor.mockResolvedValue(id(1));
  services.draft.mockResolvedValue(draft());
  services.saveDraft.mockImplementation(async (input) => ({
    ok: true,
    unchanged: false,
    snapshot: {
      ...head(),
      headVersion: 4,
      draft: { ...head().draft, bindings: input.bindings },
    },
  }));
  services.publish.mockResolvedValue({
    ok: true,
    pin: pin(),
    payloadSha256: sha,
    withdrawn: false,
    replayed: false,
  });
});

describe("bounded private ceremony POST transport", () => {
  it.each([
    "https://other.example.invalid",
    "null",
    "",
    "https://synthetic.example.invalid/path",
  ])("refuses origin %s before auth or domain work", async (origin) => {
    await failure(
      await api().draft(request(account, { headers: { origin } })),
      403,
      "INVALID_ORIGIN",
    );
    expect(actor).not.toHaveBeenCalled();
    expect(services.draft).not.toHaveBeenCalled();
  });
  it.each(["cross-site", "same-site", "none"])(
    "refuses Fetch Metadata %s even with a matching Origin",
    async (site) => {
      await failure(
        await api().save(
          request(saved(), { headers: { "sec-fetch-site": site } }),
        ),
        403,
        "INVALID_ORIGIN",
      );
      expect(services.saveDraft).not.toHaveBeenCalled();
    },
  );
  it("accepts same-origin and omitted Fetch Metadata with the exact origin", async () => {
    for (const headers of [{}, { "sec-fetch-site": "same-origin" }] as Record<
      string,
      string
    >[]) {
      const result = await api().draft(request(account, { headers }));
      expect(result.status).toBe(200);
      privateHeaders(result);
      expect((await result.json()).ok).toBe(true);
    }
  });
  it("refuses a missing Origin and cancels an early-rejected stream without consuming it", async () => {
    const cancelled = vi.fn();
    const body = new ReadableStream<Uint8Array>(
      { cancel: cancelled },
      { highWaterMark: 0 },
    );
    const input = request(account, { stream: body });
    input.headers.delete("origin");
    await failure(await api().draft(input), 403, "INVALID_ORIGIN");
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(input.body?.locked).toBe(false);
  });
  it.each(["text/plain", "application/json-patch+json", "application/jsonx"])(
    "refuses media type %s",
    async (type) => {
      await failure(
        await api().draft(
          request(account, { headers: { "content-type": type } }),
        ),
        415,
        "INVALID_MEDIA_TYPE",
      );
      expect(actor).not.toHaveBeenCalled();
    },
  );
  it.each(["wat", "-1", "1.5", "123,123", ""])(
    "refuses malformed Content-Length %s",
    async (length) => {
      await failure(
        await api().draft(
          request(account, { headers: { "content-length": length } }),
        ),
        400,
        "INVALID_REQUEST",
      );
      expect(actor).not.toHaveBeenCalled();
    },
  );
  it("rejects a claimed oversize before authentication or a stream read", async () => {
    const cancelled = vi.fn(),
      body = new ReadableStream<Uint8Array>(
        { cancel: cancelled },
        { highWaterMark: 0 },
      );
    await failure(
      await api().save(
        request(saved(), {
          stream: body,
          headers: {
            "content-length": String(
              CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES + 1,
            ),
          },
        }),
      ),
      413,
      "BODY_TOO_LARGE",
    );
    expect(actor).not.toHaveBeenCalled();
    expect(cancelled).toHaveBeenCalledTimes(1);
  });
  it("counts actual bytes despite a lying small Content-Length and releases the reader", async () => {
    const cancelled = vi.fn(),
      chunk = new Uint8Array(16 * 1024 + 1),
      body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk);
        },
        cancel: cancelled,
      });
    const input = request(account, {
      stream: body,
      headers: { "content-length": "1" },
    });
    await failure(await api().draft(input), 413, "BODY_TOO_LARGE");
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(input.body?.locked).toBe(false);
    expect(services.draft).not.toHaveBeenCalled();
  });
  it("rejects guests before consuming or buffering their request", async () => {
    actor.mockResolvedValue(null);
    const pull = vi.fn(),
      cancelled = vi.fn(),
      body = new ReadableStream<Uint8Array>(
        { pull, cancel: cancelled },
        { highWaterMark: 0 },
      );
    await failure(
      await api().save(request(saved(), { stream: body })),
      401,
      "NOT_AUTHENTICATED",
    );
    expect(pull).not.toHaveBeenCalled();
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(services.saveDraft).not.toHaveBeenCalled();
  });
  it("checks the account precondition after parsing without using it as auth", async () => {
    await failure(
      await api().save(request({ ...saved(), expectedActorId: id(8) })),
      409,
      "ACCOUNT_CHANGED",
    );
    expect(actor).toHaveBeenCalledTimes(1);
    expect(services.saveDraft).not.toHaveBeenCalled();
  });
  it.each(["{", "null", "[]", "{}"])(
    "rejects invalid command JSON %s",
    async (raw) => {
      await failure(
        await api().draft(request(account, { raw })),
        400,
        "INVALID_REQUEST",
      );
      expect(services.draft).not.toHaveBeenCalled();
    },
  );
  it("rejects invalid UTF-8 and releases the body", async () => {
    const input = request(account, {
      stream: new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array([0xc3, 0x28]));
          c.close();
        },
      }),
    });
    await failure(await api().draft(input), 400, "INVALID_REQUEST");
    expect(input.body?.locked).toBe(false);
  });
  it("unblocks an interrupted body read on AbortSignal and runs no domain mutation", async () => {
    const cancelled = vi.fn(),
      controller = new AbortController(),
      body = new ReadableStream<Uint8Array>(
        { cancel: cancelled },
        { highWaterMark: 0 },
      );
    const input = request(saved(), { stream: body, signal: controller.signal }),
      response = api().save(input);
    await vi.waitFor(() => expect(input.body?.locked).toBe(true));
    controller.abort();
    await failure(await response, 400, "INVALID_REQUEST");
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(input.body?.locked).toBe(false);
    expect(services.saveDraft).not.toHaveBeenCalled();
  });
  it("owns chunk bytes before the producer can reuse its buffer", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(account));
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (++pulls === 1) c.enqueue(bytes);
          else {
            bytes.fill(32);
            c.close();
          }
        },
      },
      { highWaterMark: 0 },
    );
    const response = await api().draft(request(account, { stream: body }));
    expect(response.status).toBe(200);
    expect((await response.json()).ok).toBe(true);
    expect(services.draft.mock.calls[0][0]).toEqual(account);
  });
  it("projects a complete protected draft while dropping future internal fields", async () => {
    const source = draft();
    Object.assign(source, { internal: "not on wire" });
    Object.assign(source.snapshot, { internal: "not on wire" });
    Object.assign(source.current.roles[0], { internal: "not on wire" });
    services.draft.mockResolvedValue(source);
    const response = await api().draft(request());
    privateHeaders(response);
    expect(await response.json()).toEqual(draft());
  });
  it("round trips two-million-character functional keys in bounded copied response chunks", async () => {
    const role = "x".repeat(2_000_000),
      source = draft();
    source.snapshot.draft.bindings[0].role = role;
    source.current.roles[0].role = role;
    services.draft.mockResolvedValue(source);
    const response = await api().draft(request()),
      reader = response.body!.getReader();
    let count = 0,
      total = 0;
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      expect(part.value.byteLength).toBeLessThanOrEqual(64 * 1024);
      count++;
      total += part.value.byteLength;
      text += decoder.decode(part.value, { stream: true });
      part.value.fill(0);
    }
    reader.releaseLock();
    text += decoder.decode();
    expect(count).toBeGreaterThan(2);
    expect(total).toBeLessThan(CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES);
    const value = JSON.parse(text);
    expect(value.snapshot.draft.bindings[0].role).toBe(role);
    expect(value.current.roles[0].role).toBe(role);
  });
  it("passes a multi-MiB owned save to the service and returns only the small acknowledgement", async () => {
    const input = saved();
    input.bindings[0].role = "x".repeat(2_000_000);
    const response = await api().save(request(input));
    privateHeaders(response);
    const text = await response.text();
    expect(text.length).toBeLessThan(600);
    expect(text).not.toContain("bindings");
    expect(services.saveDraft.mock.calls[0][0].bindings[0].role).toBe(
      input.bindings[0].role,
    );
    expect(
      Object.isFrozen(services.saveDraft.mock.calls[0][0].bindings[0]),
    ).toBe(true);
  });
  it("preserves receipt-first replay/withdrawn metadata without reflecting private future fields", async () => {
    services.publish.mockResolvedValue({
      ok: true,
      pin: { ...pin(), internal: "hidden" },
      payloadSha256: sha,
      withdrawn: true,
      replayed: true,
      internal: "hidden",
    });
    const response = await api().publish(request(publication()));
    privateHeaders(response);
    expect(await response.json()).toEqual({
      ok: true,
      pin: pin(),
      payloadSha256: sha,
      withdrawn: true,
      replayed: true,
    });
  });
  it("never coerces an untyped SQL withdrawal value into an acknowledgement", async () => {
    services.publish.mockResolvedValue({
      ok: true,
      pin: pin(),
      payloadSha256: sha,
      withdrawn: "false",
      replayed: true,
    });
    await failure(
      await api().publish(request(publication())),
      503,
      "UNAVAILABLE",
    );
  });
  it("keeps commit-acknowledgement loss as a closed UNAVAILABLE, with no private error details", async () => {
    services.saveDraft.mockRejectedValue(new Error("synthetic private values"));
    await failure(await api().save(request(saved())), 503, "UNAVAILABLE");
  });
  it("does not leak an unknown driver code or accidentally return status200", async () => {
    services.saveDraft.mockResolvedValue({
      ok: false,
      code: "synthetic private driver detail",
    });
    await failure(await api().save(request(saved())), 503, "UNAVAILABLE");
  });
});
