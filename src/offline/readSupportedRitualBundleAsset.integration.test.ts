import { Readable } from "node:stream";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq } from "drizzle-orm";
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
import { ritualCompiledArtifacts, rituals } from "../db/schema/rituals";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { createR2RitualBundleStorage } from "./r2RitualBundleStorage";
import { readSupportedRitualBundleAsset } from "./readRitualBundleAsset";
import {
  bundleTextSha256,
  type RitualBundleStorageReceiptV1,
} from "./ritualBundlePublication";
import { createRitualPublicationPlanBuilderV2 } from "./ritualPublicationPlan";
import {
  createSqlRitualBundlePublisher,
  createSqlRitualBundlePublisherV2,
} from "./sqlRitualBundlePublications";
import {
  createSqlRitualSupportedBundleReader,
  type RitualBundleAssetReadRequest,
} from "./sqlRitualBundleReads";
import { createSqlRitualPublicationSelectionReaderV2 } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
// Initialize WASM outside a test clock and before the throwing network guard.
// This proves SQL + owned SDK transport, not native concurrency or cloud access.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const { db } = h;
const id = (n: number) =>
  `019af010-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T14:00:00.000Z"),
  POLICY = "synthetic-supported-asset";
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
    images: true,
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

it("reads genuine format1/2 through SQL/R2 and wipes after a current-profile switch during GET", async () => {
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
    bundlePrefix = "ritual-bundles",
    endpoint =
      "https://00000000000000000000000000000000.r2.cloudflarestorage.com";
  const api = createR2RitualBundleStorage(
    {
      kind: "r2",
      endpoint,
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
  const viewer = f.actors.member;
  const sql = createSqlRitualSupportedBundleReader(db, async () => viewer, {
    acceptedPublicationPolicyIds: [POLICY],
  });
  const lookup = vi.fn((input: RitualBundleAssetReadRequest) =>
    sql.getAsset(input),
  );
  const reader = { getAsset: lookup };
  const publisherOptions = {
    publicationPolicyId: POLICY,
    now: () => TIME,
    intentDurationMs: 60000,
    claimDurationMs: 10000,
    locations: api.locations,
  };
  const one = createSqlRitualBundlePublisher(
    db,
    async () => f.actors.creator,
    publisherOptions,
  );
  const two = createSqlRitualBundlePublisherV2(
    db,
    async () => f.actors.creator,
    publisherOptions,
  );
  const operation1 = {
    operationId: id(2001),
    expectedActorId: f.actors.creator,
  };
  const publications = [
    {
      prepared: f.prepared,
      artifactId: f.artifact.id,
      publisher: one,
      operation: operation1,
      initiate: () => one.initiate(operation1, f.prepared),
    },
    {
      prepared,
      artifactId: id(1000),
      publisher: two,
      operation,
      initiate: () => two.initiate(operation, prepared),
    },
  ];
  const select = (artifactId: string) =>
    db
      .update(rituals)
      .set({ currentCompiledArtifactId: artifactId })
      .where(eq(rituals.id, f.parent.id));
  for (const publication of publications) {
    await select(publication.artifactId);
    await publication.initiate();
    const claimed = await publication.publisher.claim(publication.operation);
    if (claimed.kind !== "claimed")
      throw new Error("Expected synthetic supported claim");
    const receipts: RitualBundleStorageReceiptV1[] = [];
    for (const asset of claimed.claim.assets) {
      const bytes = publication.prepared.copyBytes(asset.key)!;
      try {
        receipts.push(
          await api.ensureAsset({
            claim: claimed.claim,
            assetKey: asset.key,
            bytes,
          }),
        );
      } finally {
        bytes.fill(0);
      }
    }
    await publication.publisher.publish(claimed.claim, receipts);
  }
  const request = (p: (typeof publications)[number]["prepared"]) => ({
    expectedActorId: viewer,
    ritualId: f.parent.id,
    bundleId: p.manifest.bundleId,
    assetKey: p.manifest.assets[0].key,
  });
  // The same supported reader/adapter must cover both installed formats.
  for (const publication of publications) {
    await select(publication.artifactId);
    const p = publication.prepared,
      asset = p.manifest.assets[0],
      expected = p.copyBytes(asset.key)!;
    cleanup.push(() => {
      expected.fill(0);
    });
    requests.length = 0;
    lookup.mockClear();
    reads.mockClear();
    const result = await readSupportedRitualBundleAsset(
      reader,
      api,
      request(p),
    );
    expect(result).toStrictEqual({
      body: expected,
      contentType: asset.mime,
      byteSize: asset.bytes,
      sha256: asset.sha256,
    });
    expect(result!.body).toBe(returned.at(-1));
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(reads).toHaveBeenCalledOnce();
    expect(requests.map((r) => r.method)).toEqual(["GET"]);
    expect(requests[0].path).toBe(
      `/${bucket}/${bundlePrefix}/${p.manifest.bundleId}/${asset.key}`,
    );
    expect(
      (await sql.getManifest({
        expectedActorId: viewer,
        ritualId: f.parent.id,
      }))!.manifest.version,
    ).toBe(p.manifest.version);
    result!.body.fill(0);
    const retained = p.copyBytes(asset.key)!;
    try {
      expect(retained).toStrictEqual(expected);
    } finally {
      retained.fill(0);
    }
  }
  // Current2 -> current1 during GET retains READ, but invalidates the pinned2 lookup.
  const input2 = request(prepared),
    before = await sql.getAsset(input2);
  expect(before).not.toBeNull();
  const storedPath = `/${bucket}/${bundlePrefix}/${prepared.manifest.bundleId}/${prepared.manifest.assets[0].key}`;
  const stored = objects.get(new URL(endpoint).hostname + storedPath)!;
  expect(stored).toBeDefined();
  const storedBefore = stored.bytes.slice();
  cleanup.push(() => {
    storedBefore.fill(0);
  });
  const returnedBefore = returned.length;
  requests.length = 0;
  lookup.mockClear();
  reads.mockClear();
  beforeStoredGet = async () => {
    await select(f.artifact.id);
  };
  expect(await readSupportedRitualBundleAsset(reader, api, input2)).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(reads).toHaveBeenCalledOnce();
  expect(requests.map((r) => r.method)).toEqual(["GET"]);
  expect(returned).toHaveLength(returnedBefore + 1);
  expect(returned[returnedBefore]).toStrictEqual(
    new Uint8Array(storedBefore.length),
  );
  expect(stored.bytes).toStrictEqual(storedBefore);
  expect(await sql.getAsset(input2)).toBeNull();
  expect(
    (await sql.getManifest({ expectedActorId: viewer, ritualId: f.parent.id }))!
      .manifest.version,
  ).toBe(1);
  requests.length = 0;
  lookup.mockClear();
  expect(await readSupportedRitualBundleAsset(reader, api, input2)).toBeNull();
  expect(lookup).toHaveBeenCalledOnce();
  expect(requests).toEqual([]);
}, 30_000);
