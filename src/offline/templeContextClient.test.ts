// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { isPrivateRuntimeUrl } from "./privateRequests";
import {
  fetchTempleContext,
  TEMPLE_CONTEXT_FETCH_TIMEOUT_MS,
  TEMPLE_CONTEXT_PATH,
} from "./templeContextClient";
import type { TempleContextRequest } from "./templeContextContract";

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
const schema = readRitualParticipantBindingSchema(
  JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {
      stolistes: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
    },
    children: [
      {
        type: "person",
        referenceId: createRitualNodeId(),
        role: "stolistes",
        form: "title",
      },
    ],
  }),
)!;
const body = {
  version: 1,
  requestId: id,
  ownerId: id,
  templeId: null,
  ritualId: id,
  locale: "en",
  contentSha256: request.expectedContentSha256,
  kind: "unavailable",
};
const origin = "https://example.invalid";
function response(
  options: {
    url?: string;
    redirected?: boolean;
    status?: number;
    policy?: string;
    media?: string;
  } = {},
) {
  const reply = new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    headers: {
      "cache-control": options.policy ?? "private, no-store, max-age=0",
      "content-type": options.media ?? "application/json",
    },
  });
  Object.defineProperty(reply, "url", {
    value: options.url ?? origin + TEMPLE_CONTEXT_PATH,
  });
  Object.defineProperty(reply, "redirected", {
    value: options.redirected ?? false,
  });
  return reply;
}
beforeEach(() => vi.stubGlobal("location", { origin }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("exact private context fetch", () => {
  it("posts only the seven owned request fields with uncached same-origin JSON settings", async () => {
    const fetcher = vi.fn(async () => response());
    expect((await fetchTempleContext(request, schema, [], fetcher))?.kind).toBe(
      "unavailable",
    );
    const [url, options] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(TEMPLE_CONTEXT_PATH);
    expect(options).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    });
    expect(JSON.parse(options.body as string)).toEqual(request);
    expect(
      isPrivateRuntimeUrl(new URL(origin + TEMPLE_CONTEXT_PATH), origin),
    ).toBe(true);
  });
  it.each([
    { url: "https://other.invalid" + TEMPLE_CONTEXT_PATH },
    { url: origin + TEMPLE_CONTEXT_PATH + "?cache=1" },
    { url: origin + "/api/other" },
    { redirected: true },
    { policy: "public, max-age=60" },
    { media: "text/plain" },
    { status: 403 },
  ])(
    "rejects untrusted transport without turning it into a denial %j",
    async (options) => {
      expect(
        await fetchTempleContext(
          request,
          schema,
          [],
          vi.fn(async () => response(options)),
        ),
      ).toBeNull();
    },
  );
  it("an already-aborted content/context operation makes no request", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn();
    expect(
      await fetchTempleContext(request, schema, [controller.signal], fetcher),
    ).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([0, 1])(
    "either independent signal aborts the in-flight request and listeners are removed: %i",
    async (index) => {
      const controllers = [new AbortController(), new AbortController()],
        removed = controllers.map((controller) =>
          vi.spyOn(controller.signal, "removeEventListener"),
        );
      const fetcher = vi.fn(
        (_url: unknown, options?: RequestInit) =>
          new Promise<Response>((_resolve, reject) =>
            options?.signal?.addEventListener(
              "abort",
              () => reject(new DOMException("Synthetic abort", "AbortError")),
              { once: true },
            ),
          ),
      );
      const pending = fetchTempleContext(
        request,
        schema,
        controllers.map((c) => c.signal),
        fetcher,
      );
      controllers[index].abort();
      expect(await pending).toBeNull();
      for (const spy of removed)
        expect(spy).toHaveBeenCalledWith("abort", expect.any(Function));
    },
  );
  it("a stalled check ends as unavailable after its own request budget", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(
      (_url: unknown, options?: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          options?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Synthetic timeout", "AbortError")),
            { once: true },
          ),
        ),
    );
    const pending = fetchTempleContext(request, schema, [], fetcher);
    await vi.advanceTimersByTimeAsync(TEMPLE_CONTEXT_FETCH_TIMEOUT_MS);
    expect(await pending).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("removes its abort links after success and never returns a reply after cancellation", async () => {
    const controller = new AbortController();
    const removed = vi.spyOn(controller.signal, "removeEventListener");
    expect(
      (
        await fetchTempleContext(
          request,
          schema,
          [controller.signal],
          vi.fn(async () => response()),
        )
      )?.kind,
    ).toBe("unavailable");
    expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(
      await fetchTempleContext(
        request,
        schema,
        [controller.signal],
        vi.fn(async () => {
          controller.abort();
          return response();
        }),
      ),
    ).toBeNull();
  });
});
