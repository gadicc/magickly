import { createHash } from "node:crypto";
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
import {
  ritualBundles as bundles,
  ritualBundlePublicationIntents as intents,
} from "../db/schema/ritualBundles";
import {
  ritualCompiledArtifacts,
  ritualRevisions,
  rituals,
} from "../db/schema/rituals";
import { createParticipantReadingFixture } from "../doc/fixtures/ritualParticipantReading";
import { compileSemanticV2Source } from "../doc/semanticV2Compile";
import type { R2RitualBundleStorage } from "./r2RitualBundleStorage";
import { bundleTextSha256 } from "./ritualBundlePublication";
import {
  parseRitualPublicationResult,
  type RitualPublicationRequestV1,
} from "./ritualPublicationContract";
import { createRitualPublicationRuntime } from "./ritualPublicationRuntime";
import { createSqlRitualSupportedBundleReader } from "./sqlRitualBundleReads";
import { createSqlRitualPublicationBackfillReader } from "./sqlRitualPublicationBackfill";
import { createSqlRitualPublicationProfileProbe } from "./sqlRitualPublicationSelection";

interface SdkRequest {
  method: string;
  hostname: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}
const transport = vi.hoisted(() => ({
  apis: [] as R2RitualBundleStorage[],
  handle: async (
    _request: SdkRequest,
  ): Promise<{
    response: {
      statusCode: number;
      headers: Record<string, string>;
      body: Readable;
    };
  }> => {
    throw new Error("Uninitialized synthetic SDK handler");
  },
  failAfterEnsure: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("../auth/session", () => ({ getCurrentSqlUserId: async () => null }));
vi.mock("../db/neonFull", () => ({ db: {} }));
vi.mock("../files/runtime", () => ({
  readAuthorizedRitualFile: async () => {
    throw new Error("Unused ambient file reader");
  },
}));
vi.mock("./r2RitualBundleStorage", async (original) => {
  const actual = await original<typeof import("./r2RitualBundleStorage")>();
  function owned(api: R2RitualBundleStorage) {
    transport.apis.push(api);
    const ensure = api.ensureAsset;
    vi.spyOn(api, "ensureAsset").mockImplementation(
      async (
        input: Parameters<R2RitualBundleStorage["ensureAsset"]>[0],
        signal?: AbortSignal,
      ) => {
        const receipt = await ensure(input, signal);
        if (transport.failAfterEnsure) {
          transport.failAfterEnsure = false;
          throw new Error(
            "Synthetic uncertain completion AFTER real ensureAsset",
          );
        }
        return receipt;
      },
    );
    return api;
  }
  return {
    ...actual,
    createR2RitualBundleStorage: (
      config: Parameters<typeof actual.createR2RitualBundleStorage>[0],
    ) =>
      owned(
        actual.createR2RitualBundleStorage(config, {
          requestHandler: {
            handle: (request: SdkRequest) => transport.handle(request),
          },
        }),
      ),
    createMinioRitualBundleStorage: (
      config: Parameters<typeof actual.createMinioRitualBundleStorage>[0],
    ) =>
      owned(
        actual.createMinioRitualBundleStorage(config, {
          requestHandler: {
            handle: (request: SdkRequest) => transport.handle(request),
          },
        }),
      ),
  };
});
// The real runtime/SQL/SDK are exercised through owned transport only. No native
// isolation, cloud service, default authoring enablement or real credentials.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const { db } = h;
const TIME = Date.parse("2026-11-21T15:00:00.000Z"),
  POLICY = "synthetic-runtime-active";
const id = (n: number) =>
  `019af013-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const environment = {
  MAGICKLI_RITUAL_BUNDLE_PUBLICATION_POLICY_IDS: JSON.stringify([
    POLICY,
    "synthetic-runtime-history",
  ]),
  FILES_STORAGE_PROVIDER: "cloudflare-r2",
  FILES_S3_REGION: "auto",
  FILES_S3_FORCE_PATH_STYLE: "true",
  FILES_S3_ENDPOINT:
    "https://00000000000000000000000000000000.r2.cloudflarestorage.com",
  FILES_S3_BUCKET: "synthetic-publication-runtime",
  FILES_S3_ACCESS_KEY_ID: "SYNTHETIC",
  FILES_S3_SECRET_ACCESS_KEY: "synthetic-only",
};
let f: RitualBundleFixture,
  files: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
let current: { revisionId: string; artifactId: string; version: number };
let compiled2: NonNullable<ReturnType<typeof compileSemanticV2Source>> | null;
const runtimes: ReturnType<typeof createRitualPublicationRuntime>[] = [];
const objects = new Map<
  string,
  { bytes: Uint8Array; headers: Record<string, string> }
>();
const requests: SdkRequest[] = [],
  streams: Readable[] = [],
  buffers: Uint8Array[] = [];
const responses: { method: string; path: string; status: number }[] = [];
beforeAll(async () => {
  files = await createPublicationPlanFixture();
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TIME);
  await clearRitualBundleFixture(db);
  let n = 0;
  f = await seedRitualBundleFixture(db, {
    scope: "group",
    generateId: () => id(++n),
  });
  current = {
    revisionId: f.revision.id,
    artifactId: f.artifact.id,
    version: f.parent.version,
  };
  compiled2 = null;
  transport.failAfterEnsure = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network acquisition");
    }),
  );
  const response = (
    statusCode: number,
    headers: Record<string, string> = {},
    bytes?: Uint8Array,
  ) => {
    const chunks = bytes ? [Buffer.from(bytes)] : [];
    buffers.push(...chunks);
    const body = Readable.from(chunks);
    streams.push(body);
    return { response: { statusCode, headers, body } };
  };
  const failure = (statusCode = 404, code = "NoSuchKey") =>
    response(
      statusCode,
      { "content-type": "application/xml" },
      Buffer.from(`<Error><Code>${code}</Code></Error>`),
    );
  transport.handle = async (request: SdkRequest) => {
    requests.push(request);
    const key = request.hostname + request.path;
    if (request.method === "GET") {
      const object = objects.get(key);
      if (!object) return failure();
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
        throw new Error("Expected owned bounded SDK bytes");
      buffers.push(request.body);
      objects.set(key, {
        bytes: Uint8Array.from(request.body),
        headers: { ...request.headers },
      });
      return response(200);
    }
    throw new Error("Unexpected synthetic SDK operation");
  };
  const handle = transport.handle;
  transport.handle = async (request: SdkRequest) => {
    const result = await handle(request);
    responses.push({
      method: request.method,
      path: request.path,
      status: result.response.statusCode,
    });
    return result;
  };
});
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) runtime.destroy();
  transport.apis.length = 0;
  for (const stream of streams.splice(0)) stream.destroy();
  for (const buffer of buffers.splice(0)) buffer.fill(0);
  for (const object of objects.values()) object.bytes.fill(0);
  objects.clear();
  requests.length = 0;
  responses.length = 0;
  f?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(async () => {
  await files?.dispose();
  await h.close();
});
function runtime(
  actor = f.actors.global,
  getActor: () => Promise<string | null> = async () => actor,
  config = environment,
) {
  const value = createRitualPublicationRuntime(config, {
    database: db,
    getVerifiedActorId: getActor,
    publicDirectory: files.publicDirectory,
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unexpected private file acquisition");
    },
  });
  runtimes.push(value);
  return value;
}
const request = (
  n: number,
  actor = f.actors.global,
): RitualPublicationRequestV1 => ({
  version: 1,
  operationId: id(n),
  expectedActorId: actor,
  ritualId: f.parent.id,
  expectedRevisionId: current.revisionId,
  expectedVersion: current.version,
});
const backfillRequest = () => ({
  version: 1 as const,
  expectedActorId: f.actors.global,
  afterRitualId: null,
});
const intent = async (operationId: string) =>
  (
    await db.select().from(intents).where(eq(intents.operationId, operationId))
  )[0];
async function compiler2() {
  const base = createParticipantReadingFixture();
  const doc = {
    ...base,
    nodes: [
      ...base.nodes.map((node) =>
        node.kind === "element" && node.tag === "img"
          ? { ...node, attrs: { ...node.attrs, src: files.alias } }
          : node,
      ),
      {
        kind: "element",
        id: "RuntimeImage0001",
        tag: "img",
        attrs: { src: "/pics/candidate-hexagram.svg", alt: "Synthetic SVG" },
      },
    ],
  };
  const source = JSON.stringify(doc),
    compiled = compileSemanticV2Source(source);
  if (!compiled)
    throw new Error("Expected genuine participant compiler output");
  compiled2 = compiled;
  const revisionId = id(1000),
    artifactId = id(1001);
  await db.insert(ritualRevisions).values({
    id: revisionId,
    ritualId: f.parent.id,
    authorId: f.actors.global,
    source,
    sourceSha256: compiled.sourceSha256,
    sourceFormat: compiled.sourceFormat,
    sourceFormatVersion: compiled.sourceFormatVersion,
    createdAt: new Date(TIME),
    updatedAt: new Date(TIME),
  });
  await db.insert(ritualCompiledArtifacts).values({
    id: artifactId,
    revisionId,
    sourceSha256: compiled.sourceSha256,
    compilerVersion: compiled.compilerVersion,
    outputFormat: compiled.outputFormat,
    outputFormatVersion: compiled.outputFormatVersion,
    transformations: compiled.transformations,
    contentJson: compiled.contentJson,
    contentSha256: compiled.contentSha256,
    compiledAt: new Date(TIME),
  });
  const changed = await db
    .update(rituals)
    .set({
      currentRevisionId: revisionId,
      currentCompiledArtifactId: artifactId,
      version: current.version + 1,
    })
    .where(
      and(
        eq(rituals.id, f.parent.id),
        eq(rituals.currentRevisionId, current.revisionId),
        eq(rituals.version, current.version),
      ),
    )
    .returning({ id: rituals.id });
  expect(changed).toHaveLength(1);
  current = { revisionId, artifactId, version: current.version + 1 };
}
async function alternate1() {
  // A schema-coherent same-version fault fixture, not production compiler parity.
  const [artifact] = await db
    .select()
    .from(ritualCompiledArtifacts)
    .where(eq(ritualCompiledArtifacts.id, current.artifactId));
  await db.insert(ritualCompiledArtifacts).values({
    ...artifact,
    id: id(1002),
    outputFormatVersion: "1",
    compilerVersion: "synthetic-same-version-flip1",
    contentJson: f.contentJson,
    contentSha256: bundleTextSha256(f.contentJson),
  });
  return id(1002);
}
async function pointAt(artifactId: string) {
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: artifactId })
    .where(eq(rituals.id, f.parent.id));
}
async function manifest(actor = f.actors.global) {
  return createSqlRitualSupportedBundleReader(db, async () => actor, {
    acceptedPublicationPolicyIds: [POLICY, "synthetic-runtime-history"],
  }).getManifest({ expectedActorId: actor, ritualId: f.parent.id });
}
async function complete(
  value: ReturnType<typeof runtime>,
  command: RitualPublicationRequestV1,
  version: 1 | 2,
) {
  const result = await value.publish(command);
  expect(result.ok).toBe(true);
  expect(parseRitualPublicationResult(command, result)).toStrictEqual(result);
  const read = await manifest(command.expectedActorId);
  expect(read).not.toBeNull();
  expect(read!.manifest.version).toBe(version);
  expect(read!.manifest.assets.map((asset) => asset.mime)).toEqual([
    "image/png",
    "image/svg+xml",
  ]);
  for (const asset of read!.manifest.assets) {
    const path = `/${environment.FILES_S3_BUCKET}/ritual-bundles/${read!.manifest.bundleId}/${asset.key}`;
    const stored = objects.get(
      new URL(environment.FILES_S3_ENDPOINT).hostname + path,
    );
    expect(stored).toBeDefined();
    expect(stored!.bytes.length).toBe(asset.bytes);
    expect(stored!.headers["content-type"]).toBe(asset.mime);
    expect(createHash("sha256").update(stored!.bytes).digest("hex")).toBe(
      asset.sha256,
    );
  }
  expect(objects.size).toBeGreaterThanOrEqual(2);
  for (const object of objects.values())
    expect(object.headers["x-amz-meta-magickli-profile"]).toBe(
      "magickli-ritual-bundle-object-v1",
    );
  return result;
}
it("publishes profile1 through the actual runtime and owned SDK without changing the public result", async () => {
  const value = runtime();
  expect(Object.keys(value)).toEqual(["publish", "backfill", "destroy"]);
  expect(Object.isFrozen(value)).toBe(true);
  await complete(value, request(2000), 1);
  expect(transport.apis).toHaveLength(1);
});
it("recovers genuine compiler2 uncertain completion with the same operation and skips completed2", async () => {
  await compiler2();
  const value = runtime(),
    command = request(2100);
  transport.failAfterEnsure = true;
  expect(await value.publish(command)).toMatchObject({
    ok: false,
    code: "UNAVAILABLE",
  });
  const pending = await intent(command.operationId);
  expect(pending.completedAt).toBeNull();
  expect(objects.size).toBe(1);
  const existingPath = requests.find(
    (request) => request.method === "PUT",
  )!.path;
  expect(existingPath).toContain(`/${pending.bundleId}/`);
  const otherRuntime = runtime(f.actors.creator),
    otherCommand = request(2101, f.actors.creator);
  transport.failAfterEnsure = true;
  expect(await otherRuntime.publish(otherCommand)).toMatchObject({
    ok: false,
    code: "UNAVAILABLE",
  });
  const otherBefore = await intent(otherCommand.operationId);
  requests.length = 0;
  responses.length = 0;
  const recovered = await value.backfill(backfillRequest());
  expect(recovered).toMatchObject({
    ok: true,
    cursor: f.parent.id,
    publication: {
      receipt: { operationId: command.operationId, bundleId: pending.bundleId },
    },
  });
  const after = await intent(command.operationId);
  expect(after.manifestSha256).toBe(pending.manifestSha256);
  expect(after.completedAt).not.toBeNull();
  expect(await intent(otherCommand.operationId)).toStrictEqual(otherBefore);
  const read = (await manifest())!;
  expect(read.manifest.renderedJson).toBe(compiled2!.contentJson);
  expect(read.manifest.version).toBe(2);
  expect(
    responses.filter((response) => response.path === existingPath),
  ).toStrictEqual([{ method: "GET", path: existingPath, status: 200 }]);
  const missingPaths = read.manifest.assets
    .map(
      (asset) =>
        `/${environment.FILES_S3_BUCKET}/ritual-bundles/${read.manifest.bundleId}/${asset.key}`,
    )
    .filter((path) => path !== existingPath);
  expect(missingPaths).toHaveLength(1);
  expect(
    requests
      .filter((request) => request.method === "PUT")
      .map((request) => request.path),
  ).toStrictEqual(missingPaths);
  requests.length = 0;
  const replay = await value.publish(command);
  expect(replay).toMatchObject({ ok: true, replayed: true });
  expect(parseRitualPublicationResult(command, replay)).toStrictEqual(replay);
  expect(requests).toEqual([]);
  const count = (await db.select().from(intents)).length;
  expect(await value.backfill(backfillRequest())).toMatchObject({
    ok: true,
    done: true,
    skipped: 1,
    publication: null,
  });
  expect(await db.select().from(intents)).toHaveLength(count);
  expect(requests).toEqual([]);
});
it("expires a pending operation but replays completed evidence after the same deadline", async () => {
  await compiler2();
  const value = runtime(),
    pendingCommand = request(2200),
    completedCommand = request(2201);
  transport.failAfterEnsure = true;
  expect(await value.publish(pendingCommand)).toMatchObject({
    ok: false,
    code: "UNAVAILABLE",
  });
  await complete(value, completedCommand, 2);
  const pending = await intent(pendingCommand.operationId),
    done = await intent(completedCommand.operationId);
  vi.setSystemTime(
    Math.max(pending.expiresAt.getTime(), done.expiresAt.getTime()) + 1,
  );
  expect(await value.publish(pendingCommand)).toMatchObject({
    ok: false,
    code: "EXPIRED",
    retryable: false,
  });
  expect(await value.publish(completedCommand)).toMatchObject({
    ok: true,
    replayed: true,
  });
  const page = await createSqlRitualPublicationBackfillReader(
    db,
    async () => f.actors.global,
    { publicationPolicyId: POLICY },
  )({ expectedActorId: f.actors.global, afterRitualId: null });
  expect(page.candidates[0].pendingOperationIds).toEqual([]);
});
it("retries a pre-intent same-version format flip through one newly probed service", async () => {
  await compiler2();
  const alternate = await alternate1();
  let calls = 0;
  // 1 probe, 2 load, 3 beforeReservation, 4 initiate (before transaction).
  const value = runtime(f.actors.global, async () => {
    if (++calls === 4) await pointAt(alternate);
    return f.actors.global;
  });
  const command = request(2300);
  expect(await value.publish(command)).toMatchObject({
    ok: false,
    code: "UNAVAILABLE",
  });
  expect(calls).toBe(4);
  expect(await intent(command.operationId)).toBeUndefined();
  expect(requests).toEqual([]);
  await complete(value, command, 1);
  expect(
    (await db.select().from(rituals).where(eq(rituals.id, f.parent.id)))[0]
      .version,
  ).toBe(current.version);
});
it("retains the failed old claim and recovers a backfill scan flip with a fresh operation", async () => {
  await compiler2();
  const alternate = await alternate1();
  let calls = 0,
    flipAt = 9;
  // Two assets: 1 probe,2 load,3 beforeReservation,4 initiate,5 claim,
  // 6/7 per-asset EDIT,8 beforePublish,9 publish,10 attempted release.
  const value = runtime(f.actors.global, async () => {
    if (++calls === flipAt) await pointAt(alternate);
    return f.actors.global;
  });
  const command = request(2400);
  expect(await value.publish(command)).toMatchObject({
    ok: false,
    code: "UNAVAILABLE",
  });
  expect(calls).toBe(10);
  const old = await intent(command.operationId);
  expect(old.claimId).not.toBeNull();
  expect(old.completedAt).toBeNull();
  expect(await db.select().from(bundles)).toEqual([]);
  expect(await value.publish(command)).toMatchObject({
    ok: false,
    code: "OPERATION_CONFLICT",
    retryable: false,
  });
  expect((await intent(command.operationId)).claimId).toBe(old.claimId);
  await pointAt(current.artifactId);
  calls = 0;
  flipAt = 4;
  // Backfill:1 scan,2 admin,3 hasCurrentBundle,4 admin before dispatch.
  const first = await value.backfill(backfillRequest());
  expect(first).toMatchObject({
    ok: false,
    code: "OPERATION_CONFLICT",
    cursor: null,
  });
  expect(calls).toBe(8);
  expect((await intent(command.operationId)).claimId).toBe(old.claimId);
  flipAt = -1;
  const second = await value.backfill(backfillRequest());
  expect(second).toMatchObject({ ok: true, cursor: f.parent.id });
  if (!second.ok || !second.publication)
    throw new Error("Expected fresh backfill completion");
  expect(second.publication.receipt.operationId).not.toBe(command.operationId);
  expect((await intent(command.operationId)).claimId).toBe(old.claimId);
  expect((await intent(command.operationId)).completedAt).toBeNull();
  expect((await manifest())!.manifest.version).toBe(1);
});
for (const version of [1, 2] as const) {
  it(`pins the existing profile${version} final EDIT-to-READ publication window`, async () => {
    if (version === 2) await compiler2();
    let calls = 0;
    const actor = f.actors.groupAdmin;
    const value = runtime(actor, async () => {
      if (++calls === 9)
        await db
          .update(userGroupGrants)
          .set({ admin: false, member: true })
          .where(
            and(
              eq(userGroupGrants.userId, actor),
              eq(userGroupGrants.groupId, f.groupId),
            ),
          );
      return actor;
    });
    await complete(value, request(2500 + version, actor), version);
    expect(calls).toBe(9);
    await expect(
      createSqlRitualPublicationProfileProbe(
        db,
        async () => actor,
      )({
        expectedActorId: actor,
        ritualId: f.parent.id,
        expectedRevisionId: current.revisionId,
        expectedVersion: current.version,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await manifest(actor)).not.toBeNull();
  });
}
