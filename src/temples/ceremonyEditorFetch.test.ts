// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { CEREMONY_EDITOR_ACK_MAX_BYTES } from "./ceremonyEditorContract";
import { fetchCeremonyEditorReply } from "./ceremonyEditorFetch";

const actor = "019b085a-0000-7000-8000-000000000001",
  ceremony = "019b085a-0000-7000-8000-000000000002";
const command = { version: 1, expectedActorId: actor, ceremonyId: ceremony },
  origin = "https://synthetic.example",
  url = `${origin}/api/temples/ceremonies/draft`;
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
};
function response(
  body: BodyInit | null = JSON.stringify({ ok: false, code: "NOT_FOUND" }),
  patch: ResponseInit = {},
  replyUrl = url,
) {
  const r = new Response(body, { status: 404, headers, ...patch });
  Object.defineProperty(r, "url", { value: replyUrl });
  return r;
}
const options = (r: Response) => ({
  origin,
  fetcher: vi.fn(async () => r) as unknown as typeof fetch,
});
describe("ceremony editor browser HTTP", () => {
  it("uses no-store same-origin POST without redirects and returns a bounded raw body for closed validation", async () => {
    const opts = options(response()),
      result = await fetchCeremonyEditorReply("draft", command, opts);
    expect(result).toEqual({
      status: 404,
      value: { ok: false, code: "NOT_FOUND" },
    });
    expect(opts.fetcher).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        body: JSON.stringify(command),
      }),
    );
  });
  it("does not send invalid commands or noncanonical origins", async () => {
    const opts = options(response());
    expect(
      await fetchCeremonyEditorReply(
        "draft",
        { ...command, extra: true },
        opts,
      ),
    ).toBeNull();
    expect(
      await fetchCeremonyEditorReply("draft", command, {
        ...opts,
        origin: origin + "/path",
      }),
    ).toBeNull();
    expect(opts.fetcher).not.toHaveBeenCalled();
  });
  it.each([
    { "Content-Type": "text/html" },
    { "Cache-Control": "private, max-age=60" },
    { "Cache-Control": "no-store" },
    { Vary: "Accept" },
    { "X-Content-Type-Options": "" },
  ])(
    "rejects wrong response headers and cancels the body: %j",
    async (patch) => {
      const canceled = vi.fn(),
        stream = new ReadableStream({ cancel: canceled }),
        r = response(stream, { headers: { ...headers, ...patch } });
      expect(
        await fetchCeremonyEditorReply("draft", command, options(r)),
      ).toBeNull();
      expect(canceled).toHaveBeenCalledOnce();
    },
  );
  it("rejects a redirected or wrong endpoint before consuming data", async () => {
    expect(
      await fetchCeremonyEditorReply(
        "draft",
        command,
        options(response(null, {}, origin + "/other")),
      ),
    ).toBeNull();
    const r = response();
    Object.defineProperty(r, "redirected", { value: true });
    expect(
      await fetchCeremonyEditorReply("draft", command, options(r)),
    ).toBeNull();
  });
  it.each(["wrong", "-1", String(CEREMONY_EDITOR_ACK_MAX_BYTES + 1)])(
    "rejects malformed or excessive declared reply length %s",
    async (length) => {
      expect(
        await fetchCeremonyEditorReply(
          "draft",
          command,
          options(
            response("{}", {
              headers: { ...headers, "Content-Length": length },
            }),
          ),
        ),
      ).toBeNull();
    },
  );
  it("counts actual bytes despite an understated length and unlocks canceled streams", async () => {
    const canceled = vi.fn(),
      stream = new ReadableStream({
        pull(c) {
          c.enqueue(new Uint8Array(CEREMONY_EDITOR_ACK_MAX_BYTES + 1));
        },
        cancel: canceled,
      });
    expect(
      await fetchCeremonyEditorReply(
        "draft",
        command,
        options(
          response(stream, { headers: { ...headers, "Content-Length": "1" } }),
        ),
      ),
    ).toBeNull();
    expect(canceled).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
  });
  it.each(["{", new Uint8Array([0xff])])(
    "rejects truncated JSON and invalid UTF-8",
    async (body) => {
      expect(
        await fetchCeremonyEditorReply(
          "draft",
          command,
          options(response(body)),
        ),
      ).toBeNull();
    },
  );
  it("returns uncertainty on thrown network/stream failures", async () => {
    const fetcher = vi.fn(async () => {
      throw Error("synthetic transport");
    }) as unknown as typeof fetch;
    expect(
      await fetchCeremonyEditorReply("draft", command, { origin, fetcher }),
    ).toBeNull();
    expect(
      await fetchCeremonyEditorReply(
        "draft",
        command,
        options(
          response(
            new ReadableStream({
              start(c) {
                c.error(Error("synthetic truncated"));
              },
            }),
          ),
        ),
      ),
    ).toBeNull();
  });
  it("unblocks a held reply on abort and releases its reader", async () => {
    const abort = new AbortController(),
      canceled = vi.fn(),
      stream = new ReadableStream({ cancel: canceled });
    const pending = fetchCeremonyEditorReply("draft", command, {
      ...options(response(stream)),
      signal: abort.signal,
    });
    await Promise.resolve();
    await Promise.resolve();
    abort.abort();
    expect(await pending).toBeNull();
    expect(canceled).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
  });
  it("owns reusable producer chunks before the next read", async () => {
    const bytes = new TextEncoder().encode('{"ok":false,"code":"NOT_FOUND"}');
    let turn = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (turn++ === 0) c.enqueue(bytes);
          else {
            bytes.fill(32);
            c.close();
          }
        },
      },
      { highWaterMark: 0 },
    );
    expect(
      await fetchCeremonyEditorReply(
        "draft",
        command,
        options(response(stream)),
      ),
    ).toMatchObject({ value: { ok: false, code: "NOT_FOUND" } });
  });
});
