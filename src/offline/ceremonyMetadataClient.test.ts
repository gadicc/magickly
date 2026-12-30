// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discoveryPage,
  discoveryRequest,
} from "../../tests/fixtures/ceremonyDiscovery";
import {
  CEREMONY_DISCOVERY_PATH,
  CEREMONY_METADATA_FETCH_TIMEOUT_MS,
  CEREMONY_TEMPLES_PATH,
  fetchCeremonyDiscovery,
  fetchOwnTemples,
} from "./ceremonyMetadataClient";

const origin = "https://example.invalid";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
for (const arm of ["directory", "discovery"] as const)
  describe(`${arm} explicit browsing client`, () => {
    const request = discoveryRequest();
    const input = {
      version: 1 as const,
      requestId: request.requestId,
      expectedActorId: request.expectedActorId,
    };
    const value =
      arm === "directory"
        ? {
            version: 1,
            requestId: input.requestId,
            ownerId: input.expectedActorId,
            kind: "available",
            temples: [],
          }
        : discoveryPage(request);
    const path =
      arm === "directory" ? CEREMONY_TEMPLES_PATH : CEREMONY_DISCOVERY_PATH;
    const run = (signals: AbortSignal[], fetcher: typeof fetch) =>
      arm === "directory"
        ? fetchOwnTemples(input, signals, fetcher)
        : fetchCeremonyDiscovery(request, signals, fetcher);
    function reply(
      change: {
        url?: string;
        status?: number;
        media?: string;
        cache?: string;
        redirected?: boolean;
      } = {},
    ) {
      const response = new Response(JSON.stringify(value), {
        status: change.status ?? 200,
        headers: {
          "content-type": change.media ?? "application/json",
          "cache-control": change.cache ?? "private,no-store",
        },
      });
      Object.defineProperties(response, {
        url: { value: change.url ?? origin + path },
        redirected: { value: change.redirected ?? false },
      });
      return response;
    }
    it("posts exact owned metadata with no-store and no authority", async () => {
      vi.stubGlobal("location", { origin });
      const fetcher = vi.fn<typeof fetch>(async () => reply());
      expect(await run([], fetcher)).toEqual(value);
      expect(fetcher.mock.calls[0][0]).toBe(path);
      expect(fetcher.mock.calls[0][1]).toMatchObject({
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
      });
      expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual(
        arm === "directory" ? input : request,
      );
    });
    it.each([
      { url: origin + path + "?cached=1" },
      { url: "https://wrong.invalid" + path },
      { url: origin + "/wrong" },
      { media: "text/plain" },
      { cache: "max-age=60" },
      { redirected: true },
      { status: 401 },
    ])("refuses untrusted transport %j", async (change) => {
      vi.stubGlobal("location", { origin });
      expect(await run([], async () => reply(change))).toBeNull();
    });
    it("does not fetch invalid requests or aborted scopes and rejects late ignored cancellation", async () => {
      vi.stubGlobal("location", { origin });
      const abort = new AbortController(),
        fetcher = vi.fn();
      abort.abort();
      expect(await run([abort.signal], fetcher)).toBeNull();
      expect(
        await fetchOwnTemples({ ...input, requestId: "invalid" }, [], fetcher),
      ).toBeNull();
      expect(
        await fetchCeremonyDiscovery(
          { ...request, templeId: "invalid" },
          [],
          fetcher,
        ),
      ).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
      let done!: (r: Response) => void;
      const pendingAbort = new AbortController();
      const pending = run(
        [pendingAbort.signal],
        () =>
          new Promise<Response>((resolve) => {
            done = resolve;
          }),
      );
      pendingAbort.abort();
      done(reply());
      expect(await pending).toBeNull();
    });
    it("cancels held response bodies at the fixed timeout and handles network failures", async () => {
      vi.stubGlobal("location", { origin });
      expect(
        await run([], async () => {
          throw Error("Synthetic offline");
        }),
      ).toBeNull();
      vi.useFakeTimers();
      const cancel = vi.fn();
      const response = new Response(
        new ReadableStream<Uint8Array>({ cancel }),
        {
          headers: {
            "content-type": "application/json",
            "cache-control": "no-store",
          },
        },
      );
      Object.defineProperty(response, "url", { value: origin + path });
      const pending = run([], async () => response);
      await vi.advanceTimersByTimeAsync(CEREMONY_METADATA_FETCH_TIMEOUT_MS);
      expect(await pending).toBeNull();
      expect(cancel).toHaveBeenCalledOnce();
    });
  });
