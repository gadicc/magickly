// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { ritualHeldRecoveryPermission } from "../../tests/fixtures/ritualHeldRecoveryV2";
import { createUuidV7 } from "../lib/ids";
import type { RitualPermissionRequestV1 } from "../offline/permissionContract";
import { resetRitualCheckSupportForTests } from "../offline/ritualClientTransport";
import { createRitualHeldRecoveryAccessV2 } from "./ritualHeldRecoveryAccessV2";

afterEach(() => {
  resetRitualCheckSupportForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function request(): RitualPermissionRequestV1 {
  return {
    version: 1,
    requestId: createUuidV7(),
    expectedActorId: createUuidV7(),
    ritualId: createUuidV7(),
  };
}
function response(input: RitualPermissionRequestV1) {
  const result = new Response(
    JSON.stringify({
      version: 2,
      requestId: input.requestId,
      ownerId: input.expectedActorId,
      ritualId: input.ritualId,
      permission: ritualHeldRecoveryPermission(input),
      routeAlias: null,
      bundle: null,
    }),
    {
      headers: {
        "content-type": "application/json",
        "cache-control": "private, no-store",
      },
    },
  );
  Object.defineProperty(result, "url", {
    value: location.origin + "/api/rituals/permission",
  });
  return result;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
it("constructs without IO and uses the existing permission-only check with V1 grants", async () => {
  const input = request(),
    fetcher = vi.fn<typeof fetch>(async () => response(input));
  vi.stubGlobal("fetch", fetcher);
  const access = createRitualHeldRecoveryAccessV2(() => true);
  expect(fetcher).not.toHaveBeenCalled();
  const result = await access.verify(input, new AbortController().signal);
  expect(result).toMatchObject({
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    kind: "granted",
    editor: null,
    rendered: { kind: "temporarily-unavailable" },
  });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/rituals/permission",
    expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify({ ...input, version: 2 }),
    }),
  );
  expect(
    Object.keys(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).sort(),
  ).toEqual(["expectedActorId", "requestId", "ritualId", "version"]);
});
it("does not invoke fetch for a retired or aborted action", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(
    await createRitualHeldRecoveryAccessV2(() => false).verify(
      request(),
      new AbortController().signal,
    ),
  ).toBeNull();
  const controller = new AbortController();
  controller.abort();
  expect(
    await createRitualHeldRecoveryAccessV2(() => true).verify(
      request(),
      controller.signal,
    ),
  ).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
it("drops a valid response after the presentation generation retires", async () => {
  const input = request(),
    pending = deferred<Response>();
  let current = true;
  const fetcher = vi.fn<typeof fetch>(async () => pending.promise);
  vi.stubGlobal("fetch", fetcher);
  const checking = createRitualHeldRecoveryAccessV2(() => current).verify(
    input,
    new AbortController().signal,
  );
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  current = false;
  pending.resolve(response(input));
  expect(await checking).toBeNull();
});
it("has a ten-second deadline even if fetch ignores abort", async () => {
  vi.useFakeTimers();
  const pending = deferred<Response>(),
    fetcher = vi.fn<typeof fetch>(async () => pending.promise);
  vi.stubGlobal("fetch", fetcher);
  const checking = createRitualHeldRecoveryAccessV2(() => true).verify(
    request(),
    new AbortController().signal,
  );
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await checking).toBeNull();
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it("links parent cancellation without waiting for a noncooperative fetch", async () => {
  const pending = deferred<Response>(),
    fetcher = vi.fn<typeof fetch>(async () => pending.promise),
    controller = new AbortController();
  vi.stubGlobal("fetch", fetcher);
  const checking = createRitualHeldRecoveryAccessV2(() => true).verify(
    request(),
    controller.signal,
  );
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  controller.abort();
  expect(await checking).toBeNull();
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
});
it("does not accept a different nonce as a fresh grant", async () => {
  const input = request();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response({ ...input, requestId: createUuidV7() })),
  );
  expect(
    await createRitualHeldRecoveryAccessV2(() => true).verify(
      input,
      new AbortController().signal,
    ),
  ).toMatchObject({ kind: "temporarily-unavailable" });
});
it("fails closed on transport errors without exposing diagnostics", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("Synthetic private diagnostic");
    }),
  );
  expect(
    await createRitualHeldRecoveryAccessV2(() => true).verify(
      request(),
      new AbortController().signal,
    ),
  ).toMatchObject({ kind: "temporarily-unavailable" });
});

it("preserves the existing exact old-server fallback without fetching authoring source", async () => {
  const input = request(),
    old = new Response('{"error":"invalid-request"}', {
      status: 400,
      headers: {
        "content-type": "application/json",
        "cache-control": "private, no-store",
      },
    });
  Object.defineProperty(old, "url", {
    value: location.origin + "/api/rituals/permission",
  });
  const legacy = new Response(
    JSON.stringify({
      version: 1,
      requestId: input.requestId,
      ownerId: input.expectedActorId,
      ritualId: input.ritualId,
      routeAlias: null,
      permission: ritualHeldRecoveryPermission(input),
      bundle: null,
    }),
    {
      headers: {
        "content-type": "application/json",
        "cache-control": "private, no-store",
      },
    },
  );
  Object.defineProperty(legacy, "url", {
    value: location.origin + "/api/rituals/permission",
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(old)
    .mockResolvedValueOnce(legacy);
  vi.stubGlobal("fetch", fetcher);
  expect(
    await createRitualHeldRecoveryAccessV2(() => true).verify(
      input,
      new AbortController().signal,
    ),
  ).toMatchObject({ kind: "granted" });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(
    fetcher.mock.calls.map(
      ([, options]) => JSON.parse(options!.body as string).version,
    ),
  ).toEqual([2, 1]);
  expect(
    fetcher.mock.calls.every(([path]) => path === "/api/rituals/permission"),
  ).toBe(true);
});
