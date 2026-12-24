import { expect, expectTypeOf, it, vi } from "vitest";
import {
  failedRitualPublication,
  type RitualPublicationRequestV1,
  type RitualPublicationResult,
} from "./ritualPublicationContract";
import {
  createRitualPublicationDispatch,
  type RitualPublicationDispatchServices,
  type RitualPublicationService,
} from "./ritualPublicationService";
import type {
  createSqlRitualPublicationProfileProbe,
  RitualPublicationSelectionRequest,
} from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));

const id = (n: number) =>
  `019af011-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
function setup(profile: 1 | 2 = 1) {
  const request: RitualPublicationRequestV1 = {
    version: 1,
    operationId: id(1),
    expectedActorId: id(2),
    ritualId: id(3),
    expectedRevisionId: id(4),
    expectedVersion: 7,
  };
  const result1: RitualPublicationResult = {
    ok: true,
    state: "completed",
    replayed: false,
    receipt: {
      operationId: request.operationId,
      ritualId: request.ritualId,
      bundleId: id(5),
      publishedAtMs: 100,
    },
  };
  const result2: RitualPublicationResult = {
    ...result1,
    receipt: { ...result1.receipt, bundleId: id(6) },
  };
  const probe = vi.fn<RitualPublicationDispatchServices["probe"]>(
    async function (
      this: RitualPublicationDispatchServices,
      _input: RitualPublicationSelectionRequest,
      _signal?: AbortSignal,
    ) {
      expect(this).toBe(services);
      return profile;
    },
  );
  const profile1 = vi.fn<RitualPublicationService>(async function (
    this: RitualPublicationDispatchServices,
    _input: unknown,
    _signal?: AbortSignal,
  ) {
    expect(this).toBe(services);
    return result1;
  });
  const profile2 = vi.fn<RitualPublicationService>(async function (
    this: RitualPublicationDispatchServices,
    _input: unknown,
    _signal?: AbortSignal,
  ) {
    expect(this).toBe(services);
    return result2;
  });
  const services = { probe, profile1, profile2 },
    run = createRitualPublicationDispatch(services);
  return { request, result1, result2, probe, profile1, profile2, run };
}
for (const profile of [1, 2] as const) {
  it(`dispatches only profile ${profile}, preserving request, signal, result and receivers`, async () => {
    const s = setup(profile),
      controller = new AbortController();
    const result = await s.run(s.request, controller.signal),
      chosen = profile === 1 ? s.profile1 : s.profile2,
      other = profile === 1 ? s.profile2 : s.profile1;
    expect(result).toBe(profile === 1 ? s.result1 : s.result2);
    expect(s.probe).toHaveBeenCalledExactlyOnceWith(
      {
        expectedActorId: s.request.expectedActorId,
        ritualId: s.request.ritualId,
        expectedRevisionId: s.request.expectedRevisionId,
        expectedVersion: s.request.expectedVersion,
      },
      controller.signal,
    );
    expect(chosen).toHaveBeenCalledExactlyOnceWith(
      s.request,
      controller.signal,
    );
    expect(other).not.toHaveBeenCalled();
    expect(chosen.mock.calls[0][0]).not.toBe(s.request);
  });
  it(`keeps profile ${profile} failure without trying another service`, async () => {
    const s = setup(profile),
      result = failedRitualPublication("UNAVAILABLE"),
      chosen = profile === 1 ? s.profile1 : s.profile2,
      other = profile === 1 ? s.profile2 : s.profile1;
    chosen.mockResolvedValueOnce(result);
    expect(await s.run(s.request)).toBe(result);
    expect(chosen).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
  });
}
it("rejects malformed requests before probing", async () => {
  const s = setup();
  expect(await s.run(null)).toStrictEqual(
    failedRitualPublication("INVALID_REQUEST"),
  );
  expect(s.probe).not.toHaveBeenCalled();
  expect(s.profile1).not.toHaveBeenCalled();
  expect(s.profile2).not.toHaveBeenCalled();
});
it.each(["FORBIDDEN", "unknown"] as const)(
  "maps %s probe failure without invoking a service",
  async (kind) => {
    const s = setup();
    s.probe.mockRejectedValueOnce(
      kind === "FORBIDDEN"
        ? Object.assign(new Error("synthetic"), { code: kind })
        : new Error("synthetic unknown"),
    );
    expect(await s.run(s.request)).toStrictEqual(
      failedRitualPublication(
        kind === "FORBIDDEN" ? "FORBIDDEN" : "UNAVAILABLE",
      ),
    );
    expect(s.profile1).not.toHaveBeenCalled();
    expect(s.profile2).not.toHaveBeenCalled();
  },
);
it("fails closed on an impossible probe callback value", async () => {
  const s = setup();
  // Defensive callback fault only; the real SQL probe has a literal1|2 return.
  s.probe.mockResolvedValueOnce(JSON.parse("3"));
  expect(await s.run(s.request)).toStrictEqual(
    failedRitualPublication("UNAVAILABLE"),
  );
  expect(s.profile1).not.toHaveBeenCalled();
  expect(s.profile2).not.toHaveBeenCalled();
});
it("owns normalized input while the asynchronous probe is pending", async () => {
  const s = setup(2),
    expected = structuredClone(s.request);
  let finish!: (p: 1 | 2) => void;
  s.probe.mockImplementationOnce(
    () =>
      new Promise<1 | 2>((resolve) => {
        finish = resolve;
      }),
  );
  const pending = s.run(s.request);
  s.request.operationId = id(50);
  s.request.expectedActorId = id(51);
  finish(2);
  await pending;
  expect(s.profile2.mock.calls[0][0]).toStrictEqual(expected);
  expect(s.probe.mock.calls[0][0]).toStrictEqual({
    expectedActorId: expected.expectedActorId,
    ritualId: expected.ritualId,
    expectedRevisionId: expected.expectedRevisionId,
    expectedVersion: expected.expectedVersion,
  });
  expect(s.profile1).not.toHaveBeenCalled();
});
it("creates one default signal and preserves a chosen service rejection", async () => {
  const s = setup(),
    error = new Error("synthetic chosen failure");
  s.profile1.mockRejectedValueOnce(error);
  await expect(s.run(s.request)).rejects.toBe(error);
  const signal = s.probe.mock.calls[0][1];
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(s.profile1.mock.calls[0][1]).toBe(signal);
  expect(s.profile2).not.toHaveBeenCalled();
});
it("pins the numeric SQL route and common dispatch result without parameter-variance assumptions", () => {
  expectTypeOf<
    ReturnType<typeof createSqlRitualPublicationProfileProbe>
  >().toEqualTypeOf<RitualPublicationDispatchServices["probe"]>();
  expectTypeOf<
    Awaited<ReturnType<RitualPublicationDispatchServices["probe"]>>
  >().toEqualTypeOf<1 | 2>();
  expectTypeOf<
    ReturnType<typeof createRitualPublicationDispatch>
  >().toEqualTypeOf<RitualPublicationService>();
  expectTypeOf<RitualPublicationDispatchServices["probe"]>().not.toBeAny();
  expectTypeOf<
    Awaited<ReturnType<RitualPublicationService>>
  >().toEqualTypeOf<RitualPublicationResult>();
});
