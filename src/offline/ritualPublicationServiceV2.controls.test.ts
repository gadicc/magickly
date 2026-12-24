import { expect, it, vi } from "vitest";
import { createPublicationServicePorts } from "../../tests/ritualPublicationServicePorts";
import type { PreparedRitualBundleV2 } from "./prepareRitualBundle";
import { failedRitualPublication } from "./ritualPublicationContract";
import {
  createRitualPublicationServiceV2,
  type RitualPublicationServicesV2,
} from "./ritualPublicationService";
import type { RitualPublicationSelectionV2 } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));

function setup() {
  // Reuse only opaque orchestration doubles. Actual parsing, profile-2 bytes,
  // SQL policy and storage are proved by the separate integration/adapter cases.
  // The frozen pre-extraction V1 helper remains unchanged.
  const s = createPublicationServicePorts();
  const selection: RitualPublicationSelectionV2 = {
    ...s.selection,
    currentCompiledArtifactId: s.ids.artifact,
    descriptor: { ...s.selection.descriptor, outputFormatVersion: "2" },
  };
  const prepared: PreparedRitualBundleV2 = {
    ...s.value,
    manifest: {} as PreparedRitualBundleV2["manifest"],
  };
  const loadSelection = vi.fn<RitualPublicationServicesV2["loadSelection"]>(
    async () => {
      s.events.push("select");
      return structuredClone(selection);
    },
  );
  const buildPrepared = vi.fn<RitualPublicationServicesV2["buildPrepared"]>(
    async () => {
      s.events.push("prepare");
      return prepared;
    },
  );
  const initiate = vi.fn<RitualPublicationServicesV2["publisher"]["initiate"]>(
    async () => {
      s.events.push("initiate");
      return { kind: "reserved", replayed: false, reservation: s.reservation };
    },
  );
  const ports: RitualPublicationServicesV2 = {
    loadSelection,
    buildPrepared,
    publisher: { ...s.publisher, initiate },
    storage: s.storage,
  };
  return {
    ...s,
    selection,
    prepared,
    loadSelection,
    buildPrepared,
    ports,
    publish: createRitualPublicationServiceV2(ports),
  };
}

it("recovers completed-at-claim through concrete V2 ports without uploading or releasing", async () => {
  const s = setup();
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
  expect(s.storage.ensureAsset).not.toHaveBeenCalled();
  expect(s.publisher.publish).not.toHaveBeenCalled();
  expect(s.publisher.releaseClaim).not.toHaveBeenCalled();
  expect(s.prepared.dispose).toHaveBeenCalledOnce();
});

it("delegates missing V2 copies with undefined bytes and preserves signal/receipt identity on success", async () => {
  const s = setup(),
    signal = new AbortController().signal;
  vi.mocked(s.prepared.copyBytes).mockReturnValue(null);
  await expect(s.publish(s.request, signal)).resolves.toStrictEqual({
    ok: true,
    state: "completed",
    replayed: false,
    receipt: s.publicReceipt,
  });
  for (let i = 0; i < s.ids.assets.length; i++) {
    expect(s.storage.ensureAsset).toHaveBeenNthCalledWith(
      i + 1,
      { claim: s.claim, assetKey: s.ids.assets[i], bytes: undefined },
      signal,
    );
  }
  const receipts = await Promise.all(
    s.storage.ensureAsset.mock.results.map((result) => result.value),
  );
  expect(s.publisher.publish).toHaveBeenCalledWith(s.claim, receipts, signal);
  expect(s.publisher.releaseClaim).not.toHaveBeenCalled();
  expect(s.prepared.dispose).toHaveBeenCalledOnce();
});

it("mirrors SQL EDIT loss between V2 objects and releases with the exact supplied signal", async () => {
  const s = setup(),
    signal = new AbortController().signal;
  s.loadSelection.mockImplementation(async () => {
    s.events.push("select");
    if (s.loadSelection.mock.calls.length === 4)
      throw Object.assign(new Error("synthetic EDIT denial"), {
        code: "FORBIDDEN",
      });
    return structuredClone(s.selection);
  });
  await expect(s.publish(s.request, signal)).resolves.toStrictEqual(
    failedRitualPublication("FORBIDDEN"),
  );
  expect(s.storage.ensureAsset).toHaveBeenCalledOnce();
  expect(s.storage.ensureAsset.mock.calls[0][1]).toBe(signal);
  expect(s.publisher.publish).not.toHaveBeenCalled();
  expect(s.publisher.releaseClaim).toHaveBeenCalledWith(s.claim, signal);
  expect(s.events.slice(-3)).toEqual(["select", "release", "dispose"]);
  expect(s.copies).toHaveLength(1);
  expect(s.copies[0]).toEqual(new Uint8Array(3));
});

it("passes the same V2 signal to storage, a failing publisher and claim cleanup", async () => {
  const s = setup(),
    signal = new AbortController().signal;
  s.publisher.publish.mockRejectedValueOnce(
    Object.assign(new Error("synthetic publication expiry"), {
      code: "EXPIRED",
    }),
  );
  await expect(s.publish(s.request, signal)).resolves.toStrictEqual(
    failedRitualPublication("EXPIRED"),
  );
  expect(s.storage.ensureAsset).toHaveBeenCalledTimes(2);
  expect(
    s.storage.ensureAsset.mock.calls.every((args) => args[1] === signal),
  ).toBe(true);
  expect(s.publisher.publish.mock.calls[0][2]).toBe(signal);
  expect(s.publisher.releaseClaim).toHaveBeenCalledWith(s.claim, signal);
  expect(s.prepared.dispose).toHaveBeenCalledOnce();
  expect(s.copies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
    true,
  );
});
