import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import type { R2RitualBundleStorage } from "./r2RitualBundleStorage";
import {
  type AuthorizedRitualBundleAsset,
  type RitualBundleAssetReader,
  type RitualBundleAssetReaderV2,
  type RitualBundleAssetStorageReader,
  type RitualBundleAssetStorageReaderV2,
  readRitualBundleAsset,
  readRitualBundleAssetV2,
} from "./readRitualBundleAsset";
import type { RitualBundlePublicationClaim } from "./ritualBundlePublication";
import type {
  createSqlRitualBundlePublisherV2,
  SqlRitualBundlePublisherOptions,
} from "./sqlRitualBundlePublications";
import type {
  createSqlRitualBundleReader,
  createSqlRitualBundleReaderV2,
  RitualBundleAssetReadRequest,
  SqlRitualBundleAsset,
  SqlRitualBundleAssetAnyV,
  SqlRitualBundleAssetV2,
} from "./sqlRitualBundleReads";

vi.mock("server-only", () => ({}));
const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const owned: Uint8Array[] = [];
type Options = NonNullable<Parameters<typeof readRitualBundleAsset>[3]>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  for (const bytes of owned.splice(0)) bytes.fill(0);
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function fixture() {
  // Opaque callback bytes/lookup shapes test orchestration only. The separate
  // integration uses genuine PNG/SVG preparation, SQL and the storage adapter.
  const bytes = Uint8Array.from([1, 2, 3, 128, 255]);
  owned.push(bytes);
  const id = (n: number) =>
    `019af00c-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
  const request = {
    expectedActorId: id(1),
    ritualId: id(2),
    bundleId: id(3),
    assetKey: id(4),
  };
  const asset: SqlRitualBundleAsset = {
    ...request,
    operationId: id(5),
    manifestSha256: hash("opaque manifest"),
    descriptor: {
      descriptorSha256: hash("opaque descriptor"),
      contentSha256: hash("opaque rendering"),
      outputFormat: "json-rich-text",
      outputFormatVersion: "1",
    },
    publicationPolicyId: "synthetic-asset-seam",
    sha256: hash(bytes),
    mime: "image/png",
    byteSize: bytes.length,
    location: {
      provider: "synthetic-private",
      bucket: "synthetic-private",
      objectKey: "synthetic/object",
    },
    receiptSha256: hash("opaque receipt"),
  };
  return { request, asset, bytes };
}
function ports<A extends SqlRitualBundleAssetAnyV>(
  asset: A,
  bytes: Uint8Array,
) {
  const lookup = vi.fn<
    (input: RitualBundleAssetReadRequest) => Promise<A | null>
  >(async () => structuredClone(asset));
  const acquire = vi.fn<
    (input: A, signal: AbortSignal) => Promise<Uint8Array | null>
  >(async () => bytes);
  return {
    asset,
    bytes,
    lookup,
    acquire,
    reader: { getAsset: lookup },
    storage: { readAsset: acquire },
  };
}
function setup1() {
  const f = fixture(),
    p = ports(f.asset, f.bytes);
  return {
    ...p,
    request: f.request,
    run: (options?: Options) =>
      readRitualBundleAsset(p.reader, p.storage, f.request, options),
  };
}
function setup2() {
  const f = fixture();
  const asset: SqlRitualBundleAssetV2 = {
    ...f.asset,
    descriptor: { ...f.asset.descriptor, outputFormatVersion: "2" },
  };
  const p = ports(asset, f.bytes);
  return {
    ...p,
    request: f.request,
    run: (options?: Options) =>
      readRitualBundleAssetV2(p.reader, p.storage, f.request, options),
  };
}
for (const { name, setup } of [
  { name: "V1", setup: setup1 },
  { name: "V2", setup: setup2 },
]) {
  it(`${name} wrapper transfers exact owned bytes through the shared core`, async () => {
    const s = setup(),
      original = s.bytes.slice();
    const result = await s.run();
    expect(result).toStrictEqual({
      body: original,
      contentType: s.asset.mime,
      byteSize: original.length,
      sha256: hash(original),
    });
    expect(result!.body).toBe(s.bytes);
    expect(s.lookup).toHaveBeenCalledTimes(2);
    expect(s.acquire).toHaveBeenCalledOnce();
    expect(s.acquire.mock.calls[0][1].aborted).toBe(true);
    expect(s.bytes).toStrictEqual(original);
  });
  it(`${name} wrapper passes a pre-aborted parent without calling either port`, async () => {
    const s = setup(),
      controller = new AbortController();
    controller.abort();
    const result = s.run({ signal: controller.signal });
    expect(result).toBeInstanceOf(Promise);
    await expect(result).resolves.toBeNull();
    expect(s.lookup).not.toHaveBeenCalled();
    expect(s.acquire).not.toHaveBeenCalled();
  });
  it(`${name} wrapper preserves invalid-timeout Promise rejection before ports`, async () => {
    const s = setup(),
      result = s.run({ timeoutMs: 0 });
    expect(result).toBeInstanceOf(Promise);
    await expect(result).rejects.toThrow(RangeError);
    expect(s.lookup).not.toHaveBeenCalled();
    expect(s.acquire).not.toHaveBeenCalled();
  });
  it(`${name} wrapper preserves a short deadline and wipes late storage bytes`, async () => {
    const s = setup();
    let finish!: (bytes: Uint8Array | null) => void;
    const late = new Promise<Uint8Array | null>((resolve) => {
      finish = resolve;
    });
    s.acquire.mockImplementationOnce(() => late);
    const pending = s.run({ timeoutMs: 10 });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.acquire).toHaveBeenCalledOnce();
    const child = s.acquire.mock.calls[0][1];
    expect(child.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    await expect(pending).resolves.toBeNull();
    expect(child.aborted).toBe(true);
    finish(s.bytes);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.bytes).toStrictEqual(new Uint8Array(s.bytes.length));
    expect(s.lookup).toHaveBeenCalledOnce();
  });
}
it("V2 wrapper reaches the complete descriptor comparison and wipes on a hash-field change", async () => {
  const s = setup2(),
    changed = structuredClone(s.asset);
  // The field exists in BOTH descriptor versions. This is a local callback
  // seam, not a claim that pinned immutable SQL can return a changed non-null row.
  changed.descriptor.contentSha256 = hash(
    "synthetic changed descriptor2 binding",
  );
  s.lookup
    .mockResolvedValueOnce(structuredClone(s.asset))
    .mockResolvedValueOnce(changed);
  await expect(s.run()).resolves.toBeNull();
  expect(s.lookup).toHaveBeenCalledTimes(2);
  expect(s.bytes).toStrictEqual(new Uint8Array(s.bytes.length));
});

function compileControls(
  reader1: RitualBundleAssetReader,
  reader2: RitualBundleAssetReaderV2,
  storage1: RitualBundleAssetStorageReader,
  storage2: RitualBundleAssetStorageReaderV2,
  actual: R2RitualBundleStorage,
  sql1: ReturnType<typeof createSqlRitualBundleReader>,
  sql2: ReturnType<typeof createSqlRitualBundleReaderV2>,
) {
  type ReturnOnly2 = Omit<RitualBundleAssetReader, "getAsset"> & {
    getAsset(
      input: Parameters<RitualBundleAssetReader["getAsset"]>[0],
    ): ReturnType<RitualBundleAssetReaderV2["getAsset"]>;
  };
  type ReturnOnly1 = Omit<RitualBundleAssetReaderV2, "getAsset"> & {
    getAsset(
      input: Parameters<RitualBundleAssetReaderV2["getAsset"]>[0],
    ): ReturnType<RitualBundleAssetReader["getAsset"]>;
  };
  const only2: ReturnOnly2 = reader2,
    only1: ReturnOnly1 = reader1;
  // @ts-expect-error Only the reader return changes: descriptor2 cannot enter wrapper1.
  const badReader1: Parameters<typeof readRitualBundleAsset>[0] = only2;
  // @ts-expect-error Only the reader return changes in the reverse direction.
  const badReader2: Parameters<typeof readRitualBundleAssetV2>[0] = only1;
  type ParameterOnly1 = Omit<RitualBundleAssetStorageReaderV2, "readAsset"> & {
    readAsset(
      asset: SqlRitualBundleAsset,
      signal: Parameters<RitualBundleAssetStorageReaderV2["readAsset"]>[1],
    ): ReturnType<RitualBundleAssetStorageReaderV2["readAsset"]>;
  };
  type ParameterOnly2 = Omit<RitualBundleAssetStorageReader, "readAsset"> & {
    readAsset(
      asset: SqlRitualBundleAssetV2,
      signal: Parameters<RitualBundleAssetStorageReader["readAsset"]>[1],
    ): ReturnType<RitualBundleAssetStorageReader["readAsset"]>;
  };
  const taking1: ParameterOnly1 = storage1,
    taking2: ParameterOnly2 = storage2;
  // @ts-expect-error Only the storage asset parameter changes: literals1/2 are disjoint.
  const badStorage2: Parameters<typeof readRitualBundleAssetV2>[1] = taking1;
  // @ts-expect-error The reverse storage substitution is also invalid.
  const badStorage1: Parameters<typeof readRitualBundleAsset>[1] = taking2;
  const actual1: RitualBundleAssetStorageReader = actual,
    actual2: RitualBundleAssetStorageReaderV2 = actual;
  const actualSql1: RitualBundleAssetReader = sql1,
    actualSql2: RitualBundleAssetReaderV2 = sql2;
  void [
    badReader1,
    badReader2,
    badStorage1,
    badStorage2,
    actual1,
    actual2,
    actualSql1,
    actualSql2,
  ];
}
void compileControls;
it("pins concrete non-any ports, common bytes and explicit storage/claim/location compatibility", () => {
  type ByteResult = Promise<AuthorizedRitualBundleAsset | null>;
  expectTypeOf<
    ReturnType<typeof readRitualBundleAsset>
  >().toEqualTypeOf<ByteResult>();
  expectTypeOf<
    ReturnType<typeof readRitualBundleAssetV2>
  >().toEqualTypeOf<ByteResult>();
  expectTypeOf<
    Parameters<R2RitualBundleStorage["readAsset"]>[0]
  >().toEqualTypeOf<SqlRitualBundleAssetAnyV>();
  type Claim2 = Extract<
    Awaited<
      ReturnType<ReturnType<typeof createSqlRitualBundlePublisherV2>["claim"]>
    >,
    { kind: "claimed" }
  >["claim"];
  expectTypeOf<Claim2>().toEqualTypeOf<RitualBundlePublicationClaim>();
  expectTypeOf<
    Parameters<R2RitualBundleStorage["ensureAsset"]>[0]["claim"]
  >().toEqualTypeOf<Claim2>();
  expectTypeOf<
    Parameters<R2RitualBundleStorage["locations"]>[0]["asset"]
  >().toEqualTypeOf<
    Parameters<SqlRitualBundlePublisherOptions["locations"]>[0]["asset"]
  >();
  expectTypeOf<typeof readRitualBundleAssetV2>().parameter(0).not.toBeAny();
  expectTypeOf<typeof readRitualBundleAssetV2>().parameter(1).not.toBeAny();
  expectTypeOf<typeof readRitualBundleAssetV2>().parameter(2).not.toBeAny();
  expectTypeOf<typeof readRitualBundleAssetV2>().parameter(3).not.toBeAny();
  expectTypeOf<RitualBundleAssetReaderV2["getAsset"]>().not.toBeAny();
  expectTypeOf<RitualBundleAssetReaderV2["getAsset"]>()
    .parameter(0)
    .not.toBeAny();
  expectTypeOf<
    Awaited<ReturnType<RitualBundleAssetReaderV2["getAsset"]>>
  >().not.toBeAny();
  expectTypeOf<RitualBundleAssetStorageReaderV2["readAsset"]>().not.toBeAny();
  expectTypeOf<RitualBundleAssetStorageReaderV2["readAsset"]>()
    .parameter(0)
    .not.toBeAny();
  expectTypeOf<RitualBundleAssetStorageReaderV2["readAsset"]>()
    .parameter(1)
    .not.toBeAny();
  expectTypeOf<
    Awaited<ReturnType<RitualBundleAssetStorageReaderV2["readAsset"]>>
  >().not.toBeAny();
});
