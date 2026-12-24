import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import {
  RITUAL_OUTPUT_FORMAT,
  RITUAL_OUTPUT_FORMAT_VERSION,
} from "../doc/compileContract";
import type { R2RitualBundleStorage } from "./r2RitualBundleStorage";
import {
  type AuthorizedRitualBundleAsset,
  readSupportedRitualBundleAsset,
  type SupportedRitualBundleAssetReader,
  type SupportedRitualBundleAssetStorageReader,
} from "./readRitualBundleAsset";
import type { RitualBundleManifestAnyV } from "./ritualBundleManifest";
import type {
  RitualHttpServices,
  RitualReadHttpServicesV2,
} from "./ritualHttp";
import type { RitualRenderDescriptorAnyV } from "./ritualReadContractV2";
import type {
  createSqlRitualSupportedBundleReader,
  RitualBundleAssetReadRequest,
  SqlRitualBundleAsset,
  SqlRitualBundleAssetAnyV,
  SqlRitualBundleManifest,
  SqlRitualSupportedBundleManifest,
  SqlRitualSupportedBundleReader,
} from "./sqlRitualBundleReads";

vi.mock("server-only", () => ({}));
const hash = (v: string | Uint8Array) =>
  createHash("sha256").update(v).digest("hex");
const owned: Uint8Array[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  for (const bytes of owned.splice(0)) bytes.fill(0);
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function setup(version: "1" | "2" = "1") {
  // Opaque callback bytes only; the integration owns real PNG/SQL/R2 evidence.
  const bytes = Uint8Array.from([1, 2, 3, 128, 255]);
  owned.push(bytes);
  const id = (n: number) =>
    `019af00f-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
  const input = {
    expectedActorId: id(1),
    ritualId: id(2),
    bundleId: id(3),
    assetKey: id(4),
  };
  const common = {
    ...input,
    operationId: id(5),
    manifestSha256: hash("synthetic manifest"),
    publicationPolicyId: "synthetic-supported-read",
    sha256: hash(bytes),
    mime: "image/png" as const,
    byteSize: bytes.length,
    location: {
      provider: "synthetic-private",
      bucket: "synthetic-private",
      objectKey: "synthetic/object",
    },
    receiptSha256: hash("synthetic receipt"),
  };
  const descriptor = {
    outputFormat: "json-rich-text" as const,
    descriptorSha256: hash("synthetic descriptor"),
    contentSha256: hash("synthetic output"),
  };
  const asset: SqlRitualBundleAssetAnyV =
    version === "1"
      ? { ...common, descriptor: { ...descriptor, outputFormatVersion: "1" } }
      : { ...common, descriptor: { ...descriptor, outputFormatVersion: "2" } };
  const lookup = vi.fn<
    (
      r: RitualBundleAssetReadRequest,
    ) => Promise<SqlRitualBundleAssetAnyV | null>
  >(async () => structuredClone(asset));
  const acquire = vi.fn<SupportedRitualBundleAssetStorageReader["readAsset"]>(
    async () => bytes,
  );
  const run = (
    options?: Parameters<typeof readSupportedRitualBundleAsset>[3],
  ) =>
    readSupportedRitualBundleAsset(
      { getAsset: lookup },
      { readAsset: acquire },
      input,
      options,
    );
  return { bytes, asset, input, lookup, acquire, run };
}
for (const version of ["1", "2"] as const) {
  it(`transfers owned bytes for supported profile ${version}`, async () => {
    const s = setup(version),
      expected = s.bytes.slice();
    const result = await s.run();
    expect(result).toStrictEqual({
      body: expected,
      contentType: s.asset.mime,
      byteSize: expected.length,
      sha256: hash(expected),
    });
    expect(result!.body).toBe(s.bytes);
    expect(s.lookup).toHaveBeenCalledTimes(2);
    expect(s.acquire).toHaveBeenCalledOnce();
    expect(s.acquire.mock.calls[0][0]).toStrictEqual(s.asset);
    expect(s.acquire.mock.calls[0][1].aborted).toBe(true);
  });
  it(`wipes bytes when a callback changes profile ${version} after I/O`, async () => {
    const s = setup(version),
      other = setup(version === "1" ? "2" : "1");
    s.lookup.mockResolvedValueOnce(s.asset).mockResolvedValueOnce(other.asset);
    await expect(s.run()).resolves.toBeNull();
    expect(s.lookup).toHaveBeenCalledTimes(2);
    expect(s.bytes).toStrictEqual(new Uint8Array(s.bytes.length));
    // Immutable pinned SQL returns null instead; this non-null switch is callback evidence.
  });
}
it("forwards pre-abort and invalid timeout before either port", async () => {
  const s = setup(),
    c = new AbortController();
  c.abort();
  await expect(s.run({ signal: c.signal })).resolves.toBeNull();
  await expect(s.run({ timeoutMs: 0 })).rejects.toThrow(RangeError);
  expect(s.lookup).not.toHaveBeenCalled();
  expect(s.acquire).not.toHaveBeenCalled();
});
it("forwards a short deadline and wipes late bytes", async () => {
  const s = setup("2");
  let resolve!: (v: Uint8Array) => void;
  s.acquire.mockImplementationOnce(
    () =>
      new Promise<Uint8Array>((done) => {
        resolve = done;
      }),
  );
  const pending = s.run({ timeoutMs: 10 });
  await vi.advanceTimersByTimeAsync(0);
  expect(s.acquire).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(10);
  await expect(pending).resolves.toBeNull();
  resolve(s.bytes);
  await vi.advanceTimersByTimeAsync(0);
  expect(s.bytes).toStrictEqual(new Uint8Array(s.bytes.length));
  expect(s.lookup).toHaveBeenCalledOnce();
});
type WideAsset = Omit<SqlRitualBundleAsset, "descriptor"> & {
  descriptor: RitualRenderDescriptorAnyV;
};
function typePreflight(asset: WideAsset) {
  // @ts-expect-error Object-valued union does not form the complete outer union.
  const union: SqlRitualBundleAssetAnyV = asset;
  const { descriptor } = asset;
  const narrow: SqlRitualBundleAssetAnyV =
    descriptor.outputFormatVersion === "1"
      ? { ...asset, descriptor }
      : { ...asset, descriptor };
  return { union, narrow };
}
it("pins the nested descriptor union precondition", () => {
  expectTypeOf(typePreflight).not.toBeAny();
});

function compileControls(
  sql: ReturnType<typeof createSqlRitualSupportedBundleReader>,
  storage: R2RitualBundleStorage,
  manifest: SqlRitualSupportedBundleManifest,
) {
  const reader: SupportedRitualBundleAssetReader = sql;
  const objects: SupportedRitualBundleAssetStorageReader = storage;
  const http: Pick<RitualReadHttpServicesV2, "getManifest"> = sql;
  // @ts-expect-error Return covariance prevents an AnyV manifest entering the legacy port.
  const legacy: Pick<RitualHttpServices, "getManifest"> = sql;
  // @ts-expect-error Isolate the versioned manifest value, independent of any port parameter.
  const legacyManifest: SqlRitualBundleManifest = manifest;
  return { reader, objects, http, legacy, legacyManifest };
}
it("pins complete union returns, the new HTTP boundary and default output literals", () => {
  expectTypeOf(compileControls).not.toBeAny();
  expectTypeOf<
    Awaited<ReturnType<SqlRitualSupportedBundleReader["getAsset"]>>
  >().toEqualTypeOf<SqlRitualBundleAssetAnyV | null>();
  expectTypeOf<
    NonNullable<
      Awaited<ReturnType<SqlRitualSupportedBundleReader["getAsset"]>>
    >["descriptor"]
  >().toEqualTypeOf<RitualRenderDescriptorAnyV>();
  expectTypeOf<
    Awaited<ReturnType<typeof readSupportedRitualBundleAsset>>
  >().toEqualTypeOf<AuthorizedRitualBundleAsset | null>();
  expectTypeOf<
    Parameters<typeof readSupportedRitualBundleAsset>[0]
  >().toEqualTypeOf<SupportedRitualBundleAssetReader>();
  expectTypeOf<
    Parameters<typeof readSupportedRitualBundleAsset>[1]
  >().toEqualTypeOf<SupportedRitualBundleAssetStorageReader>();
  expectTypeOf<SqlRitualSupportedBundleReader["getAsset"]>().not.toBeAny();
  expectTypeOf<
    Awaited<ReturnType<SqlRitualSupportedBundleReader["getManifest"]>>
  >().not.toBeAny();
  expectTypeOf<
    NonNullable<
      Awaited<ReturnType<SqlRitualSupportedBundleReader["getManifest"]>>
    >["manifest"]
  >().toEqualTypeOf<RitualBundleManifestAnyV>();
  expectTypeOf<typeof RITUAL_OUTPUT_FORMAT>().toEqualTypeOf<"json-rich-text">();
  expectTypeOf<typeof RITUAL_OUTPUT_FORMAT_VERSION>().toEqualTypeOf<"1">();
  expect(RITUAL_OUTPUT_FORMAT).toBe("json-rich-text");
  expect(RITUAL_OUTPUT_FORMAT_VERSION).toBe("1");
});
