import { Readable } from "node:stream";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { and, eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import {
  bundleSchema,
  clearRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import { createPublicationPlanFixture } from "../../tests/ritualPublicationPlanFixtures";
import { userGroupGrants } from "../db/schema/memberships";
import { ritualCompiledArtifacts, rituals } from "../db/schema/rituals";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { createR2RitualBundleStorage } from "./r2RitualBundleStorage";
import {
  readRitualBundleAsset,
  readRitualBundleAssetV2,
} from "./readRitualBundleAsset";
import {
  bundleTextSha256,
  type RitualBundleStorageReceiptV1,
} from "./ritualBundlePublication";
import { createRitualPublicationPlanBuilderV2 } from "./ritualPublicationPlan";
import { createSqlRitualBundlePublisherV2 } from "./sqlRitualBundlePublications";
import {
  createSqlRitualBundleReader,
  createSqlRitualBundleReaderV2,
  type RitualBundleAssetReadRequest,
} from "./sqlRitualBundleReads";
import { createSqlRitualPublicationSelectionReaderV2 } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
// Initialize WASM outside a test clock and before the throwing network guard.
// This proves SQL + owned SDK transport, not native concurrency or cloud access.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const { db } = h;
const id = (n: number) =>
  `019af00d-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T14:00:00.000Z"),
  POLICY = "synthetic-asset-read2";
let f: RitualBundleFixture;
let files: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
const cleanup: (() => void | Promise<void>)[] = [];
beforeAll(async () => {
  files = await createPublicationPlanFixture();
});
beforeEach(async () => {
  await clearRitualBundleFixture(db);
  let serial = 0;
  f = await seedRitualBundleFixture(db, {
    images: false,
    scope: "group",
    generateId: () => id(++serial),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network acquisition");
    }),
  );
});
afterEach(async () => {
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
  f?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await files?.dispose();
  await h.close();
});
interface Request {
  method: string;
  hostname: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}

it("delivers genuine publisher2 PNG/SVG through SQL/R2 and withholds/wipes after READ revocation during GET", async () => {
  const content = readProfile2();
  content.children.splice(
    content.children.length - 1,
    1,
    { type: "img", src: files.alias + "#png" },
    { type: "img", src: "/pics/candidate-hexagram.svg#svg" },
  );
  const contentJson = JSON.stringify(content);
  // Synthetic selected output2 tests delivery, not source/compiler applicability.
  await db.insert(ritualCompiledArtifacts).values({
    ...f.artifact,
    id: id(1000),
    outputFormatVersion: "2",
    compilerVersion: "synthetic-asset-read-output2",
    contentJson,
    contentSha256: bundleTextSha256(contentJson),
  });
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: id(1000) })
    .where(eq(rituals.id, f.parent.id));
  const selection = await createSqlRitualPublicationSelectionReaderV2(
    db,
    async () => f.actors.creator,
  )({
    expectedActorId: f.actors.creator,
    ritualId: f.parent.id,
    expectedRevisionId: f.revision.id,
    expectedVersion: f.parent.version,
  });
  const operation = {
    operationId: id(2000),
    expectedActorId: f.actors.creator,
  };
  const prepared = await createRitualPublicationPlanBuilderV2({
    publicDirectory: files.publicDirectory,
    environment: {},
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unexpected private acquisition");
    },
    loadLegacySources: async () => {
      throw new Error("Unexpected legacy acquisition");
    },
  })({ selection, operationId: operation.operationId });
  cleanup.push(() => prepared.dispose());
  const requests: Request[] = [],
    streams: Readable[] = [],
    transportBytes: Uint8Array[] = [],
    returned: Uint8Array[] = [];
  const objects = new Map<
    string,
    { bytes: Uint8Array; headers: Record<string, string> }
  >();
  let beforeStoredGet: (() => Promise<void>) | undefined;
  const response = (
    statusCode: number,
    headers: Record<string, string> = {},
    bytes?: Uint8Array,
  ) => {
    const chunks = bytes ? [Buffer.from(bytes)] : [];
    transportBytes.push(...chunks);
    const body = Readable.from(chunks);
    streams.push(body);
    return { response: { statusCode, headers, body } };
  };
  const failure = (status = 404, code = "NoSuchKey") =>
    response(
      status,
      { "content-type": "application/xml" },
      Buffer.from(`<Error><Code>${code}</Code></Error>`),
    );
  const handle = vi.fn(async (request: Request) => {
    requests.push(request);
    const key = request.hostname + request.path;
    if (request.method === "GET") {
      const object = objects.get(key);
      if (!object) return failure();
      const held = beforeStoredGet;
      beforeStoredGet = undefined;
      await held?.();
      return response(
        200,
        {
          ...Object.fromEntries(
            Object.entries(object.headers).filter(([name]) =>
              name.startsWith("x-amz-meta-"),
            ),
          ),
          "content-type": object.headers["content-type"],
          "content-length": String(object.bytes.length),
        },
        object.bytes,
      );
    }
    if (request.method === "PUT") {
      if (objects.has(key)) return failure(412, "PreconditionFailed");
      if (!(request.body instanceof Uint8Array))
        throw new Error("Expected bounded SDK bytes");
      transportBytes.push(request.body);
      objects.set(key, {
        bytes: Uint8Array.from(request.body),
        headers: { ...request.headers },
      });
      return response(200);
    }
    throw new Error("Unexpected synthetic transport operation");
  });
  cleanup.push(() => {
    for (const bytes of returned) bytes.fill(0);
    for (const stream of streams) stream.destroy();
    for (const bytes of transportBytes) bytes.fill(0);
    for (const object of objects.values()) object.bytes.fill(0);
    objects.clear();
  });
  const bucket = "synthetic-asset-read",
    bundlePrefix = "ritual-bundles";
  const api = createR2RitualBundleStorage(
    {
      kind: "r2",
      endpoint:
        "https://00000000000000000000000000000000.r2.cloudflarestorage.com",
      bucket,
      credentials: {
        accessKeyId: "SYNTHETIC",
        secretAccessKey: "synthetic-only",
      },
      bundlePrefix,
      reservedPrefixes: ["ritual-staging", "ritual-files"],
    },
    { requestHandler: { handle }, now: () => TIME },
  );
  cleanup.push(() => api.destroy());
  // Capture only the actual adapter's returned ownership, without replacing its
  // verification algorithm. These exact buffers must be wiped on final denial.
  const realRead = api.readAsset.bind(api);
  const reads = vi.spyOn(api, "readAsset").mockImplementation((...args) =>
    realRead(...args).then((bytes) => {
      if (bytes) returned.push(bytes);
      return bytes;
    }),
  );
  const viewer = f.actors.member; // Non-creator, no admin/owner fallback.
  expect(viewer).not.toBe(f.actors.creator);
  const sql = createSqlRitualBundleReaderV2(db, async () => viewer, {
    acceptedPublicationPolicyIds: [POLICY],
  });
  const lookup = vi.fn((input: RitualBundleAssetReadRequest) =>
    sql.getAsset(input),
  );
  const reader = { getAsset: lookup };
  const request = (assetKey: string) => ({
    expectedActorId: viewer,
    ritualId: f.parent.id,
    bundleId: prepared.manifest.bundleId,
    assetKey,
  });
  expect(
    await readRitualBundleAssetV2(
      reader,
      api,
      request(prepared.manifest.assets[0].key),
    ),
  ).toBeNull();
  expect(lookup).toHaveBeenCalledOnce();
  expect(reads).not.toHaveBeenCalled();
  expect(requests).toEqual([]);

  const publisher = createSqlRitualBundlePublisherV2(
    db,
    async () => f.actors.creator,
    {
      publicationPolicyId: POLICY,
      now: () => TIME,
      intentDurationMs: 60000,
      claimDurationMs: 10000,
      locations: api.locations,
    },
  );
  await publisher.initiate(operation, prepared);
  const claimed = await publisher.claim(operation);
  if (claimed.kind !== "claimed")
    throw new Error("Expected genuine profile2 claim");
  const claim = claimed.claim,
    receipts: RitualBundleStorageReceiptV1[] = [];
  for (const asset of claim.assets) {
    const bytes = prepared.copyBytes(asset.key)!;
    try {
      receipts.push(
        await api.ensureAsset({ claim, assetKey: asset.key, bytes }),
      );
    } finally {
      bytes.fill(0);
    }
  }
  await publisher.publish(claim, receipts);
  expect(prepared.manifest.version).toBe(2);
  expect(prepared.manifest.assets.map((asset) => asset.mime)).toEqual([
    "image/png",
    "image/svg+xml",
  ]);
  expect(objects.size).toBe(2);
  for (const object of objects.values())
    expect(object.headers["x-amz-meta-magickli-profile"]).toBe(
      "magickli-ritual-bundle-object-v1",
    );
  const allRequests = [...requests];
  requests.length = 0;
  for (const asset of prepared.manifest.assets) {
    lookup.mockClear();
    reads.mockClear();
    const expected = prepared.copyBytes(asset.key)!;
    try {
      const result = await readRitualBundleAssetV2(
        reader,
        api,
        request(asset.key),
      );
      expect(result).toStrictEqual({
        body: expected,
        contentType: asset.mime,
        byteSize: asset.bytes,
        sha256: asset.sha256,
      });
      expect(result!.body).not.toBe(expected);
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(reads).toHaveBeenCalledOnce();
      expect(requests.map((entry) => entry.method)).toEqual(["GET"]);
      const location = claim.assets.find((entry) => entry.key === asset.key)!;
      expect(location.objectKey).toBe(
        `${bundlePrefix}/${claim.bundleId}/${asset.key}`,
      );
      expect(requests[0].path).toBe(`/${bucket}/${location.objectKey}`);
      const object = objects.get(requests[0].hostname + requests[0].path)!;
      expect(result!.body).not.toBe(object.bytes);
      result!.body.fill(0);
      expect(files.hash(object.bytes)).toBe(asset.sha256);
      const retained = prepared.copyBytes(asset.key)!;
      expect(retained).toStrictEqual(expected);
      retained.fill(0);
      allRequests.push(...requests);
      requests.length = 0;
    } finally {
      expected.fill(0);
    }
  }
  const first = prepared.manifest.assets[0];
  const legacy = createSqlRitualBundleReader(db, async () => viewer, {
    acceptedPublicationPolicyIds: [POLICY],
  });
  reads.mockClear();
  expect(
    await readRitualBundleAsset(legacy, api, request(first.key)),
  ).toBeNull();
  expect(reads).not.toHaveBeenCalled();
  expect(requests).toEqual([]);

  // Establish current membership-based READ immediately before the GET that
  // revokes it. Both subsequent authorization calls use actual SQL reader2.
  expect(await sql.getAsset(request(first.key))).not.toBeNull();
  lookup.mockClear();
  reads.mockClear();
  const objectKey = `00000000000000000000000000000000.r2.cloudflarestorage.com/${bucket}/${bundlePrefix}/${claim.bundleId}/${first.key}`;
  const storedBefore = Uint8Array.from(objects.get(objectKey)!.bytes);
  cleanup.push(() => {
    storedBefore.fill(0);
  });
  beforeStoredGet = async () => {
    await db
      .delete(userGroupGrants)
      .where(
        and(
          eq(userGroupGrants.userId, viewer),
          eq(userGroupGrants.groupId, f.groupId),
        ),
      );
  };
  const returnedBeforeRevocation = returned.length;
  expect(
    await readRitualBundleAssetV2(reader, api, request(first.key)),
  ).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(reads).toHaveBeenCalledOnce();
  expect(requests.map((entry) => entry.method)).toEqual(["GET"]);
  expect(returned).toHaveLength(returnedBeforeRevocation + 1);
  const deniedBytes = returned[returnedBeforeRevocation];
  expect(deniedBytes).toBeInstanceOf(Uint8Array);
  expect(deniedBytes).toStrictEqual(new Uint8Array(first.bytes));
  expect(objects.get(objectKey)!.bytes).toStrictEqual(storedBefore);
  expect(await sql.getAsset(request(first.key))).toBeNull();
  allRequests.push(...requests);
  requests.length = 0;
  lookup.mockClear();
  reads.mockClear();
  expect(
    await readRitualBundleAssetV2(reader, api, request(first.key)),
  ).toBeNull();
  expect(lookup).toHaveBeenCalledOnce();
  expect(reads).not.toHaveBeenCalled();
  expect(requests).toEqual([]);
  expect(
    allRequests.every(
      (entry) =>
        entry.hostname ===
          "00000000000000000000000000000000.r2.cloudflarestorage.com" &&
        entry.path.startsWith(`/${bucket}/${bundlePrefix}/${claim.bundleId}/`),
    ),
  ).toBe(true);
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(streams.every((stream) => stream.destroyed)).toBe(true);
}, 30_000);
