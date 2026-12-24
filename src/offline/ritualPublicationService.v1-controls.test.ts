import { expect, expectTypeOf, it, vi } from "vitest";
import { createPublicationServicePorts } from "../../tests/ritualPublicationServicePorts";
import type { PreparedRitualBundle } from "./prepareRitualBundle";
import type { R2RitualBundleStorage } from "./r2RitualBundleStorage";
import {
  failedRitualPublication,
  type RitualPublicationResult,
} from "./ritualPublicationContract";
import { createRitualPublicationService } from "./ritualPublicationService";
import type {
  RitualBundleClaimResult,
  RitualBundleOperation,
  RitualBundleReservationResult,
} from "./sqlRitualBundlePublications";
import type { RitualPublicationSelection } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));

it("pins the full V1 successful sequence, safe receipt, port inputs and byte wiping before extraction", async () => {
  const s = createPublicationServicePorts(),
    signal = new AbortController().signal;
  await expect(s.publish(s.request, signal)).resolves.toStrictEqual({
    ok: true,
    state: "completed",
    replayed: false,
    receipt: s.publicReceipt,
  });
  expect(s.events).toEqual([
    "select",
    "prepare",
    "select",
    "initiate",
    "claim",
    "select",
    "copy:0",
    "storage:0",
    "select",
    "copy:1",
    "storage:1",
    "select",
    "publish",
    "dispose",
  ]);
  expect(s.loadSelection).toHaveBeenNthCalledWith(
    1,
    {
      expectedActorId: s.ids.actor,
      ritualId: s.ids.ritual,
      expectedRevisionId: s.ids.revision,
      expectedVersion: 3,
    },
    signal,
  );
  expect(s.buildPrepared).toHaveBeenCalledWith(
    { selection: s.selection, operationId: s.ids.operation },
    signal,
  );
  expect(s.publisher.initiate).toHaveBeenCalledWith(
    { operationId: s.ids.operation, expectedActorId: s.ids.actor },
    s.value,
    signal,
  );
  expect(s.publisher.claim).toHaveBeenCalledWith(
    { operationId: s.ids.operation, expectedActorId: s.ids.actor },
    signal,
  );
  expect(s.copies).toHaveLength(2);
  expect(s.copies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
    true,
  );
  expect(s.value.dispose).toHaveBeenCalledOnce();
  expect(s.publisher.releaseClaim).not.toHaveBeenCalled();
});
it("pins V1 completed-at-claim recovery with no storage or release", async () => {
  const s = createPublicationServicePorts();
  s.publisher.claim.mockImplementationOnce(async () => {
    s.events.push("claim-completed");
    return { kind: "completed", receipt: s.receipt };
  });
  await expect(s.publish(s.request)).resolves.toStrictEqual({
    ok: true,
    state: "completed",
    replayed: true,
    receipt: s.publicReceipt,
  });
  expect(s.events).toEqual([
    "select",
    "prepare",
    "select",
    "initiate",
    "claim-completed",
    "dispose",
  ]);
  expect(s.publisher.claim).toHaveBeenCalledOnce();
  expect(s.storage.ensureAsset).not.toHaveBeenCalled();
  expect(s.publisher.publish).not.toHaveBeenCalled();
  expect(s.publisher.releaseClaim).not.toHaveBeenCalled();
});
it("pins V1 image-free publication with the final editor recheck", async () => {
  const s = createPublicationServicePorts();
  s.claim.assets = [];
  await expect(s.publish(s.request)).resolves.toMatchObject({
    ok: true,
    receipt: s.publicReceipt,
  });
  expect(s.events).toEqual([
    "select",
    "prepare",
    "select",
    "initiate",
    "claim",
    "select",
    "publish",
    "dispose",
  ]);
  expect(s.loadSelection).toHaveBeenCalledTimes(3);
  expect(s.storage.ensureAsset).not.toHaveBeenCalled();
  expect(s.publisher.publish).toHaveBeenCalledWith(
    s.claim,
    [],
    expect.any(AbortSignal),
  );
});
it.each([2, 3, 4, 5])(
  "pins V1 changed selection at load %s and the early-return/claimed-cleanup distinction",
  async (at) => {
    const s = createPublicationServicePorts();
    s.loadSelection.mockImplementation(async () => {
      s.events.push("select");
      return {
        ...structuredClone(s.selection),
        ...(s.loadSelection.mock.calls.length === at
          ? { title: "Synthetic changed selection" }
          : {}),
      };
    });
    await expect(s.publish(s.request)).resolves.toStrictEqual(
      failedRitualPublication("STALE"),
    );
    expect(s.storage.ensureAsset).toHaveBeenCalledTimes(Math.max(0, at - 3));
    expect(s.publisher.publish).not.toHaveBeenCalled();
    expect(s.value.dispose).toHaveBeenCalledOnce();
    expect(s.copies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
      true,
    );
    if (at === 2) {
      expect(s.publisher.initiate).not.toHaveBeenCalled();
      expect(s.publisher.releaseClaim).not.toHaveBeenCalled();
      expect(s.events.at(-1)).toBe("dispose");
    } else {
      expect(s.publisher.releaseClaim).toHaveBeenCalledOnce();
      expect(s.events.slice(-2)).toEqual(["release", "dispose"]);
    }
  },
);
it("pins V1 provider failure, copy wiping and original failure when release also throws", async () => {
  const s = createPublicationServicePorts(),
    signal = new AbortController().signal;
  s.storage.ensureAsset.mockImplementationOnce(async () => {
    s.events.push("provider-failure");
    throw {
      code: "MISSING_BYTES",
      message: "synthetic protected provider detail",
    };
  });
  s.publisher.releaseClaim.mockImplementationOnce(async () => {
    s.events.push("release-failure");
    throw new Error("synthetic cleanup detail");
  });
  await expect(s.publish(s.request, signal)).resolves.toStrictEqual(
    failedRitualPublication("INCOMPLETE"),
  );
  expect(s.events).toEqual([
    "select",
    "prepare",
    "select",
    "initiate",
    "claim",
    "select",
    "copy:0",
    "provider-failure",
    "release-failure",
    "dispose",
  ]);
  expect(s.copies).toHaveLength(1);
  expect([...s.copies[0]]).toEqual([0, 0, 0]);
  expect(s.publisher.releaseClaim).toHaveBeenCalledWith(s.claim, signal);
  expect(s.publisher.publish).not.toHaveBeenCalled();
});
it("pins V1 SQL failure after both copies are wiped and awaited release before disposal", async () => {
  const s = createPublicationServicePorts();
  s.publisher.publish.mockImplementationOnce(async () => {
    s.events.push("publish-failure");
    expect(s.copies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
      true,
    );
    throw { code: "EXPIRED" };
  });
  await expect(s.publish(s.request)).resolves.toStrictEqual(
    failedRitualPublication("EXPIRED"),
  );
  expect(s.events.slice(-3)).toEqual(["publish-failure", "release", "dispose"]);
  expect(s.value.dispose).toHaveBeenCalledOnce();
});
it("preserves missing-copy delegation to existing-object storage recovery", async () => {
  const s = createPublicationServicePorts();
  vi.mocked(s.value.copyBytes).mockReturnValueOnce(null);
  await expect(s.publish(s.request)).resolves.toMatchObject({ ok: true });
  expect(s.storage.ensureAsset).toHaveBeenNthCalledWith(
    1,
    { claim: s.claim, assetKey: s.ids.assets[0], bytes: undefined },
    expect.any(AbortSignal),
  );
  expect(s.copies).toHaveLength(1);
  expect([...s.copies[0]]).toEqual([0, 0, 0]);
});
it("attempts V1 cleanup on the original aborted signal without replacing ABORTED", async () => {
  const s = createPublicationServicePorts(),
    controller = new AbortController();
  s.storage.ensureAsset.mockImplementationOnce(async () => {
    controller.abort();
    throw { code: "ABORTED" };
  });
  s.publisher.releaseClaim.mockImplementationOnce(async (_claim, signal) => {
    s.events.push("release-aborted");
    expect(signal).toBe(controller.signal);
    expect(signal!.aborted).toBe(true);
    throw { code: "ABORTED" };
  });
  await expect(s.publish(s.request, controller.signal)).resolves.toStrictEqual(
    failedRitualPublication("ABORTED"),
  );
  expect(s.events.slice(-2)).toEqual(["release-aborted", "dispose"]);
  expect(s.copies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
    true,
  );
});
it("keeps V1 storage method reads lazy and preserves their receiver", async () => {
  const s = createPublicationServicePorts(),
    original = s.storage.ensureAsset;
  const replacement = vi.fn<
    Parameters<
      typeof createRitualPublicationService
    >[0]["storage"]["ensureAsset"]
  >(async function (this: typeof s.storage, ...args) {
    expect(this).toBe(s.storage);
    return original(...args);
  });
  s.ports.storage.ensureAsset = replacement;
  await expect(s.publish(s.request)).resolves.toMatchObject({ ok: true });
  expect(replacement).toHaveBeenCalledTimes(2);
});
it.each([
  ["INVALID_REQUEST", "INVALID_REQUEST"],
  ["INVALID_INPUT", "INVALID_REQUEST"],
  ["AUTH_REQUIRED", "AUTH_REQUIRED"],
  ["ACTOR_CHANGED", "ACTOR_CHANGED"],
  ["FORBIDDEN", "FORBIDDEN"],
  ["STALE", "STALE"],
  ["SNAPSHOT_MISMATCH", "STALE"],
  ["INCOMPLETE", "INCOMPLETE"],
  ["MISSING_BYTES", "INCOMPLETE"],
  ["EXPIRED", "EXPIRED"],
  ["OPERATION_CONFLICT", "OPERATION_CONFLICT"],
  ["BUSY", "BUSY"],
  ["ABORTED", "ABORTED"],
  ["TIMEOUT", "ABORTED"],
  ["UNKNOWN", "UNAVAILABLE"],
] as const)(
  "pins V1 public error mapping %s -> %s before any owned preparation",
  async (incoming, expected) => {
    const s = createPublicationServicePorts();
    s.loadSelection.mockRejectedValueOnce({
      code: incoming,
      message: "synthetic protected detail",
    });
    await expect(s.publish(s.request)).resolves.toStrictEqual(
      failedRitualPublication(expected),
    );
    expect(s.buildPrepared).not.toHaveBeenCalled();
    expect(s.publisher.initiate).not.toHaveBeenCalled();
    expect(s.publisher.releaseClaim).not.toHaveBeenCalled();
    expect(s.value.dispose).not.toHaveBeenCalled();
  },
);
it.each([null, "synthetic secret error", new Error("synthetic secret error")])(
  "maps V1 unclassified errors without leaking them",
  async (error) => {
    const s = createPublicationServicePorts();
    s.loadSelection.mockRejectedValueOnce(error);
    await expect(s.publish(s.request)).resolves.toStrictEqual(
      failedRitualPublication("UNAVAILABLE"),
    );
  },
);

type Claim = Extract<RitualBundleClaimResult, { kind: "claimed" }>["claim"];
type OriginalFactory = (services: {
  loadSelection(
    request: {
      expectedActorId: string;
      ritualId: string;
      expectedRevisionId: string;
      expectedVersion: number;
    },
    signal?: AbortSignal,
  ): Promise<RitualPublicationSelection>;
  buildPrepared(
    input: { selection: RitualPublicationSelection; operationId: string },
    signal?: AbortSignal,
  ): Promise<PreparedRitualBundle>;
  publisher: {
    initiate(
      request: RitualBundleOperation,
      prepared: PreparedRitualBundle,
      signal?: AbortSignal,
    ): Promise<RitualBundleReservationResult>;
    claim(
      request: RitualBundleOperation,
      signal?: AbortSignal,
    ): Promise<RitualBundleClaimResult>;
    publish(
      claim: Claim,
      receipts: readonly unknown[],
      signal?: AbortSignal,
    ): Promise<{
      operationId: string;
      bundleId: string;
      ritualId: string;
      publishedAtMs: number;
    }>;
    releaseClaim(claim: Claim, signal?: AbortSignal): Promise<void>;
  };
  storage: Pick<R2RitualBundleStorage, "ensureAsset">;
}) => (
  input: unknown,
  signal?: AbortSignal,
) => Promise<RitualPublicationResult>;
it("pins the independently spelled V1 public factory type and non-any ports", () => {
  expectTypeOf<
    typeof createRitualPublicationService
  >().toEqualTypeOf<OriginalFactory>();
  expectTypeOf<
    Parameters<typeof createRitualPublicationService>[0]
  >().not.toBeAny();
  expectTypeOf<
    Parameters<typeof createRitualPublicationService>[0]["buildPrepared"]
  >()
    .parameter(0)
    .not.toBeAny();
  expectTypeOf<
    Parameters<typeof createRitualPublicationService>[0]["buildPrepared"]
  >().returns.not.toBeAny();
  expectTypeOf<
    Awaited<
      ReturnType<
        Parameters<typeof createRitualPublicationService>[0]["buildPrepared"]
      >
    >
  >().not.toBeAny();
});
