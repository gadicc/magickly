// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { ceremonyContextFixture } from "../../tests/fixtures/ceremonyContext";
import {
  CEREMONY_CONTEXT_FETCH_TIMEOUT_MS,
  CEREMONY_CONTEXT_PATH,
  fetchCeremonyContext,
} from "./ceremonyContextClient";
import { isAcceptedCeremonyContextResponse } from "./ceremonyContextTransport";

const origin = "https://example.invalid";
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function reply(
  value: unknown,
  change: {
    url?: string;
    cache?: string;
    status?: number;
    media?: string;
    redirected?: boolean;
  } = {},
) {
  const response = new Response(JSON.stringify(value), {
    status: change.status ?? 200,
    headers: {
      "content-type": change.media ?? "application/json",
      "cache-control": change.cache ?? "private, no-store",
    },
  });
  Object.defineProperties(response, {
    url: { value: change.url ?? origin + CEREMONY_CONTEXT_PATH },
    redirected: { value: change.redirected ?? false },
  });
  return response;
}
function local() {
  vi.stubGlobal("location", { origin });
}
describe("abortable exact-pin ceremony fetch port", () => {
  it("posts only the owned exact identity and accepts an uncached same-origin response", async () => {
    local();
    const { request, available, binding } = ceremonyContextFixture(),
      fetcher = vi.fn<typeof fetch>(async () => reply(available));
    const result = await fetchCeremonyContext(request, binding, [], fetcher);
    expect(result?.kind).toBe("available");
    expect(isAcceptedCeremonyContextResponse(result)).toBe(true);
    expect(fetcher).toHaveBeenCalledOnce();
    const [path, init] = fetcher.mock.calls[0];
    expect(path).toBe(CEREMONY_CONTEXT_PATH);
    expect(init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    });
    expect(JSON.parse(init!.body as string)).toEqual(request);
  });
  it.each([
    { url: "https://elsewhere.invalid" + CEREMONY_CONTEXT_PATH },
    { url: origin + CEREMONY_CONTEXT_PATH + "?cached=1" },
    { url: origin + "/another" },
    { cache: "public,max-age=60" },
    { status: 401 },
    { media: "text/plain" },
    { redirected: true },
  ])("rejects an inexact or untrusted response %j", async (change) => {
    local();
    const { request, available, binding } = ceremonyContextFixture();
    expect(
      await fetchCeremonyContext(request, binding, [], async () =>
        reply(available, change),
      ),
    ).toBeNull();
  });
  it("makes no request for an invalid pin, mismatched local content or already aborted authority", async () => {
    local();
    const { request, binding } = ceremonyContextFixture(),
      fetcher = vi.fn(),
      abort = new AbortController();
    abort.abort();
    expect(
      await fetchCeremonyContext(
        { ...request, pin: { ...request.pin, revision: 0 } },
        binding,
        [],
        fetcher,
      ),
    ).toBeNull();
    expect(
      await fetchCeremonyContext(
        request,
        { ...binding, contentSha256: "f".repeat(64) },
        [],
        fetcher,
      ),
    ).toBeNull();
    expect(
      await fetchCeremonyContext(request, binding, [abort.signal], fetcher),
    ).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects a late response from a fetcher that ignores cancellation", async () => {
    local();
    const { request, available, binding } = ceremonyContextFixture(),
      abort = new AbortController();
    let finish!: (response: Response) => void;
    const fetcher = vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      ),
      pending = fetchCeremonyContext(request, binding, [abort.signal], fetcher);
    abort.abort();
    finish(reply(available));
    expect(await pending).toBeNull();
  });
  it("aborts a held response body at the fixed timeout", async () => {
    local();
    vi.useFakeTimers();
    const { request, binding } = ceremonyContextFixture(),
      cancel = vi.fn(),
      response = new Response(new ReadableStream<Uint8Array>({ cancel }), {
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
      });
    Object.defineProperty(response, "url", {
      value: origin + CEREMONY_CONTEXT_PATH,
    });
    const pending = fetchCeremonyContext(
      request,
      binding,
      [],
      async () => response,
    );
    await vi.advanceTimersByTimeAsync(CEREMONY_CONTEXT_FETCH_TIMEOUT_MS);
    expect(await pending).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("keeps network failures and malformed replies non-authoritative", async () => {
    local();
    const { request, binding } = ceremonyContextFixture();
    expect(
      await fetchCeremonyContext(request, binding, [], async () => {
        throw Error("Synthetic offline");
      }),
    ).toBeNull();
    expect(
      await fetchCeremonyContext(request, binding, [], async () =>
        reply({ error: "denied" }, { status: 403 }),
      ),
    ).toBeNull();
  });
});
