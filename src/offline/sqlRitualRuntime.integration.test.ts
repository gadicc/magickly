import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { and, eq } from "drizzle-orm";
import { HALL_PRESETS } from "magick-components/gd/hall/presets";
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
import { templeMemberships } from "../db/schema/memberships";
import { ritualWriteReceipts } from "../db/schema/ritualCommands";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  ritualRevisions,
  rituals,
} from "../db/schema/rituals";
import { createParticipantReadingFixture } from "../doc/fixtures/ritualParticipantReading";
import { semanticFromJrt } from "../doc/semantic";
import { compileSemanticV2Source } from "../doc/semanticV2Compile";
import { createSqlRitualEditorRuntime } from "../doc/sqlEditorRuntimeFactory";
import { SQL_V4_WRITE_HEADER } from "../doc/sqlWriteTransportV4";
import { isUuidV7 } from "../lib/ids";
import type { R2RitualBundleStorage } from "./r2RitualBundleStorage";
import { readRitualBundleAsset } from "./readRitualBundleAsset";
import { bundleTextSha256 } from "./ritualBundlePublication";
import {
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  RITUAL_CAPABILITIES_HEADER,
} from "./ritualCapabilities";
import {
  fetchSupportedRitualCheck,
  fetchSupportedRitualDelivery,
} from "./ritualClientTransport";
import { parseRitualDeliveryResponseV3 } from "./ritualDeliveryV3Contract";
import { createRitualHttpHandlers } from "./ritualHttp";
import { createRitualPublicationRuntime } from "./ritualPublicationRuntime";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import { createSqlRitualPermissionChecker } from "./sqlPermissionCheck";
import { createSqlRitualBundleReader } from "./sqlRitualBundleReads";
import { createSqlRitualRuntime } from "./sqlRitualRuntime";

interface SdkRequest {
  method: string;
  hostname: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}
const transport = vi.hoisted(() => ({
  apis: [] as R2RitualBundleStorage[],
  returned: [] as Uint8Array[],
  handle: async (
    _request: SdkRequest,
  ): Promise<{
    response: {
      statusCode: number;
      headers: Record<string, string>;
      body: Readable;
    };
  }> => {
    throw new Error("Uninitialized synthetic SDK transport");
  },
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
    const read = api.readAsset.bind(api);
    // Capture the REAL adapter's returned ownership, not its transport chunks.
    vi.spyOn(api, "readAsset").mockImplementation(async (...args) => {
      const bytes = await read(...args);
      if (bytes) transport.returned.push(bytes);
      return bytes;
    });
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

// Real compiler, SQL, producer, runtime and SDK; no cloud/native-isolation claim.
const h = await createMemoryPgliteHarness({
  schema: { ...bundleSchema, ritualWriteReceipts },
});
const { db } = h;
const TIME = Date.parse("2026-11-21T16:00:00.000Z");
const POLICY = "synthetic-read-runtime";
const id = (n: number) =>
  `019af014-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const FULL =
  '{"version":1,"contracts":["json-rich-text/1","magickli-ritual-runtime/1","json-rich-text/2","magickli-ritual-runtime/2"]}';
const ONLY2 =
  '{"version":1,"contracts":["json-rich-text/2","magickli-ritual-runtime/2"]}';
const environment = {
  MAGICKLI_RITUAL_BUNDLE_PUBLICATION_POLICY_IDS: JSON.stringify([POLICY]),
  FILES_STORAGE_PROVIDER: "cloudflare-r2",
  FILES_S3_REGION: "auto",
  FILES_S3_FORCE_PATH_STYLE: "true",
  FILES_S3_ENDPOINT:
    "https://00000000000000000000000000000000.r2.cloudflarestorage.com",
  FILES_S3_BUCKET: "synthetic-read-runtime",
  FILES_S3_ACCESS_KEY_ID: "SYNTHETIC",
  FILES_S3_SECRET_ACCESS_KEY: "synthetic-only",
};
let f: RitualBundleFixture;
let files: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
let source2: string;
let compiled2: NonNullable<ReturnType<typeof compileSemanticV2Source>>;
let current: { revisionId: string; version: number };
let commandSequence = 3000,
  requestSequence = 4000;
const ARCHIVE = id(2000),
  ARCHIVE_REVISION = id(2001);
const objects = new Map<
  string,
  { bytes: Uint8Array; headers: Record<string, string> }
>();
const requests: SdkRequest[] = [],
  streams: Readable[] = [],
  chunks: Uint8Array[] = [];
let duringGet: (() => Promise<void>) | null = null;

beforeAll(async () => {
  files = await createPublicationPlanFixture();
  const base = createParticipantReadingFixture();
  const hall = semanticFromJrt({
    children: [{ type: "note", children: [HALL_PRESETS[0].hall] }],
  });
  source2 = JSON.stringify({
    ...base,
    nodes: [
      ...base.nodes.map((node) =>
        node.kind === "element" && node.tag === "img"
          ? { ...node, attrs: { ...node.attrs, src: files.alias } }
          : node,
      ),
      {
        kind: "element",
        id: "ReadRuntimeSvg01",
        tag: "img",
        attrs: { src: "/pics/candidate-hexagram.svg", alt: "Synthetic SVG" },
      },
      ...hall.nodes,
    ],
  });
  const compiled = compileSemanticV2Source(source2);
  if (!compiled) throw new Error("Compiler2 runtime fixture did not compile");
  compiled2 = compiled;
});
beforeEach(async () => {
  // Initialize WASM before faking Date; no timer/event-loop mocks.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TIME);
  await db.delete(ritualWriteReceipts);
  await clearRitualBundleFixture(db);
  let sequence = 0;
  f = await seedRitualBundleFixture(db, {
    scope: "temple",
    generateId: () => id(++sequence),
  });
  current = { revisionId: f.revision.id, version: f.parent.version };
  await db.insert(rituals).values({
    ...f.parent,
    id: ARCHIVE,
    title: "Synthetic archive",
    currentRevisionId: null,
    currentCompiledArtifactId: null,
  });
  await db
    .insert(ritualRevisions)
    .values({ ...f.revision, id: ARCHIVE_REVISION, ritualId: ARCHIVE });
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: ARCHIVE,
    claimedRevisionId: ARCHIVE_REVISION,
    contentJson: f.contentJson,
    contentSha256: bundleTextSha256(f.contentJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: new Date(TIME),
  });
  await db
    .update(rituals)
    .set({ currentRevisionId: ARCHIVE_REVISION })
    .where(eq(rituals.id, ARCHIVE));
  duringGet = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected acquisition fetch");
    }),
  );
  const response = (
    statusCode: number,
    headers: Record<string, string> = {},
    bytes?: Uint8Array,
  ) => {
    const bodyChunks = bytes ? [Buffer.from(bytes)] : [];
    chunks.push(...bodyChunks);
    const body = Readable.from(bodyChunks);
    streams.push(body);
    return { response: { statusCode, headers, body } };
  };
  transport.handle = async (request) => {
    requests.push(request);
    const key = request.hostname + request.path;
    const failure = (status: number, code: string) =>
      response(
        status,
        { "content-type": "application/xml" },
        Buffer.from(`<Error><Code>${code}</Code></Error>`),
      );
    if (request.method === "GET") {
      const stored = objects.get(key);
      if (!stored) return failure(404, "NoSuchKey");
      if (duringGet) {
        const action = duringGet;
        duringGet = null;
        await action();
      }
      return response(
        200,
        {
          ...Object.fromEntries(
            Object.entries(stored.headers).filter(([name]) =>
              name.startsWith("x-amz-meta-"),
            ),
          ),
          "content-type": stored.headers["content-type"],
          "content-length": String(stored.bytes.length),
        },
        stored.bytes,
      );
    }
    if (request.method === "PUT") {
      if (objects.has(key)) return failure(412, "PreconditionFailed");
      if (!(request.body instanceof Uint8Array))
        throw new Error("Expected SDK bytes");
      chunks.push(request.body);
      objects.set(key, {
        bytes: Uint8Array.from(request.body),
        headers: { ...request.headers },
      });
      return response(200);
    }
    throw new Error("Unexpected synthetic SDK method");
  };
});
afterEach(() => {
  // Publication runtime.destroy forwards only storage.destroy. Own each factory
  // result once here, including readers whose public runtime has no destructor.
  for (const api of transport.apis.splice(0)) api.destroy();
  for (const bytes of transport.returned.splice(0)) bytes.fill(0);
  for (const stream of streams.splice(0)) stream.destroy();
  for (const bytes of chunks.splice(0)) bytes.fill(0);
  for (const object of objects.values()) object.bytes.fill(0);
  objects.clear();
  requests.length = 0;
  duringGet = null;
  f?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(async () => {
  await files?.dispose();
  await h.close();
});

function reader(
  actor = f.actors.gradeZero,
  config: Readonly<Record<string, string | undefined>> = environment,
) {
  return createSqlRitualRuntime(config, {
    db,
    getVerifiedActorId: async () => actor,
  });
}
function producer() {
  return createRitualPublicationRuntime(environment, {
    database: db,
    getVerifiedActorId: async () => f.actors.global,
    publicDirectory: files.publicDirectory,
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unused private catalog");
    },
  });
}
async function publish(ritualId = f.parent.id) {
  const archive = ritualId === ARCHIVE;
  const result = await producer().publish({
    version: 1,
    operationId: id(++commandSequence),
    expectedActorId: f.actors.global,
    ritualId,
    expectedRevisionId: archive ? ARCHIVE_REVISION : current.revisionId,
    expectedVersion: archive ? f.parent.version : current.version,
  });
  expect(result.ok).toBe(true);
}
async function switch2() {
  const revisionId = id(1000),
    artifactId = id(1001);
  await db.insert(ritualRevisions).values({
    id: revisionId,
    ritualId: f.parent.id,
    authorId: f.actors.global,
    source: source2,
    sourceSha256: compiled2.sourceSha256,
    sourceFormat: compiled2.sourceFormat,
    sourceFormatVersion: compiled2.sourceFormatVersion,
    createdAt: new Date(TIME),
    updatedAt: new Date(TIME),
  });
  await db.insert(ritualCompiledArtifacts).values({
    id: artifactId,
    revisionId,
    sourceSha256: compiled2.sourceSha256,
    compilerVersion: compiled2.compilerVersion,
    outputFormat: compiled2.outputFormat,
    outputFormatVersion: compiled2.outputFormatVersion,
    transformations: compiled2.transformations,
    contentJson: compiled2.contentJson,
    contentSha256: compiled2.contentSha256,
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
  current = { revisionId, version: current.version + 1 };
}

type Handlers = ReturnType<typeof createSqlRitualRuntime>["handlers"];
function permissionRequest(
  ritualId: string,
  version: 1 | 2 | 3 | 4,
  caps: string | null = FULL,
  actor = f.actors.gradeZero,
  requestId = id(++requestSequence),
) {
  const input = { version, requestId, expectedActorId: actor, ritualId };
  return {
    input,
    request: new Request("https://synthetic.example/api/rituals/permission", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(caps === null ? {} : { [RITUAL_CAPABILITIES_HEADER]: caps }),
      },
      body: JSON.stringify(input),
    }),
  };
}
async function permission(
  handlers: Pick<Handlers, "permission">,
  ritualId: string,
  version: 1 | 2 | 3 | 4,
  caps: string | null = FULL,
  actor = f.actors.gradeZero,
) {
  const { request } = permissionRequest(ritualId, version, caps, actor);
  const response = await handlers.permission(request);
  expect(response.status).toBe(200);
  return response.json();
}
async function delivery(
  handlers: Pick<Handlers, "permission">,
  ritualId = f.parent.id,
  caps = FULL,
) {
  const input = {
    version: 3 as const,
    requestId: id(++requestSequence),
    expectedActorId: f.actors.gradeZero,
    ritualId,
  };
  const response = await handlers.permission(
    new Request("https://synthetic.example/api/rituals/permission", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [RITUAL_CAPABILITIES_HEADER]: caps,
      },
      body: JSON.stringify(input),
    }),
  );
  expect(response.status).toBe(200);
  const accepted = await parseRitualDeliveryResponseV3(
    input,
    await response.json(),
    {
      status: response.status,
      sameOrigin: true,
      uncached: true,
    },
  );
  if (!accepted) throw new Error("Invalid actual runtime delivery");
  return accepted;
}
async function catalog(handlers: Handlers, caps: string | null) {
  const response = await handlers.catalog(
    new Request("https://synthetic.example/api/rituals/catalog", {
      headers: caps === null ? {} : { [RITUAL_CAPABILITIES_HEADER]: caps },
    }),
  );
  expect(response.status).toBe(200);
  const result: { rituals: { id: string; hallCount: number }[] } =
    await response.json();
  return result.rituals;
}
async function parity(handlers: Handlers) {
  for (const caps of [FULL, ONLY2]) {
    const listed = new Set((await catalog(handlers, caps)).map(({ id }) => id));
    expect(
      [...listed].every((ritualId) =>
        [f.parent.id, ARCHIVE].includes(ritualId),
      ),
    ).toBe(true);
    for (const ritualId of [f.parent.id, ARCHIVE]) {
      const accepted = await delivery(handlers, ritualId, caps);
      expect(listed.has(ritualId)).toBe(accepted.bundle !== null);
    }
  }
}
function oldComposition(api: R2RitualBundleStorage) {
  const getActor = async () => f.actors.gradeZero;
  const legacy = createSqlRitualBundleReader(db, getActor, {
    acceptedPublicationPolicyIds: [POLICY],
  });
  return createRitualHttpHandlers({
    resolveRouteAlias: async () => null,
    checkPermission: createSqlRitualPermissionChecker(db, getActor),
    getManifest: legacy.getManifest,
    readAsset: (input, signal) =>
      readRitualBundleAsset(legacy, api, input, { signal }),
  });
}
function asset(
  handlers: Pick<Handlers, "asset">,
  ritualId: string,
  bundleId: string,
  assetKey: string,
) {
  return handlers.asset(
    new Request(
      `https://synthetic.example/api/rituals/assets/${ritualId}/${bundleId}/${assetKey}`,
    ),
    {
      expectedActorId: f.actors.gradeZero,
      ritualId,
      bundleId,
      assetKey,
    },
  );
}
function manifestOf(accepted: Awaited<ReturnType<typeof delivery>>) {
  expect(accepted.permission.kind).toBe("granted");
  if (
    accepted.permission.kind !== "granted" ||
    accepted.permission.rendered.kind !== "available" ||
    !accepted.bundle
  )
    throw new Error("Expected strict bound publication");
  expect(bundleTextSha256(accepted.bundle.manifestJson)).toBe(
    accepted.bundle.manifestSha256,
  );
  expect(accepted.bundle.manifest.descriptor).toEqual(
    accepted.permission.rendered.descriptor,
  );
  return accepted.bundle.manifest;
}

it("preserves legacy wire1/2 bytes modulo exactly four independently checked grant fields", async () => {
  await publish();
  await publish(ARCHIVE);
  const runtime = reader();
  const api = transport.apis.at(-1);
  if (!api) throw new Error("Missing runtime-owned adapter");
  const legacy = oldComposition(api);
  const compare = async (ritualId: string) => {
    for (const version of [1, 2] as const) {
      const replies: string[] = [],
        leases: string[] = [];
      let headers: [string, string][] | undefined;
      for (const handlers of [legacy, runtime.handlers]) {
        const before = Date.now();
        const response = await handlers.permission(
          permissionRequest(
            ritualId,
            version,
            FULL,
            f.actors.gradeZero,
            id(9000),
          ).request,
        );
        const after = Date.now();
        expect(response.status).toBe(200);
        const actualHeaders = [...response.headers.entries()];
        if (headers) expect(actualHeaders).toEqual(headers);
        headers = actualHeaders;
        const text = await response.text(),
          body = JSON.parse(text);
        expect(JSON.stringify(body)).toBe(text);
        expect(body.permission.kind).toBe("granted");
        const grant = body.permission.grant;
        expect(isUuidV7(grant.leaseId)).toBe(true);
        expect(grant.leaseId).toBe(grant.leaseId.toLowerCase());
        expect(grant.checkedAtMs).toBeGreaterThanOrEqual(before);
        expect(grant.respondedAtMs).toBeGreaterThanOrEqual(grant.checkedAtMs);
        expect(grant.respondedAtMs).toBeLessThanOrEqual(after);
        expect(grant.respondedAtMs).toBeLessThan(grant.expiresAtMs);
        expect(grant.expiresAtMs - grant.checkedAtMs).toBe(
          14 * 24 * 60 * 60 * 1000,
        );
        leases.push(grant.leaseId);
        grant.leaseId = "<lease>";
        grant.checkedAtMs = grant.respondedAtMs = grant.expiresAtMs = 0;
        replies.push(JSON.stringify(body));
      }
      expect(new Set(leases).size).toBe(2);
      expect(replies[1]).toBe(replies[0]);
    }
  };
  await compare(f.parent.id);
  await compare(ARCHIVE);
  await switch2();
  await compare(f.parent.id); // Full capabilities cannot widen a legacy body.
});

it("delivers a SQL4 save to a different authorized reader only after its exact publication", async () => {
  await switch2();
  const editor = createSqlRitualEditorRuntime(db, async () => f.actors.global, {
    semanticSourceV2Enabled: true,
    semanticWriteV2Enabled: true,
  });
  const command = {
    version: 4,
    kind: "save",
    operationId: id(++commandSequence),
    expectedActorId: f.actors.global,
    ritualId: f.parent.id,
    expectedRevisionId: current.revisionId,
    expectedVersion: current.version,
    source: source2,
    title: "Updated participant ritual",
  };
  const response = await editor.write(
    new Request("https://synthetic.example/api/rituals/write", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [SQL_V4_WRITE_HEADER]: "4",
      },
      body: JSON.stringify(command),
    }),
  );
  const saved = await response.json();
  expect(saved).toMatchObject({ ok: true, version: current.version + 1 });
  const { handlers } = reader();
  expect((await delivery(handlers)).bundle).toBeNull();
  const publication = {
    version: 1 as const,
    operationId: command.operationId,
    expectedActorId: command.expectedActorId,
    ritualId: command.ritualId,
    expectedRevisionId: saved.revisionId,
    expectedVersion: saved.version,
  };
  const publisher = producer();
  expect(await publisher.publish(publication)).toMatchObject({
    ok: true,
    replayed: false,
  });
  expect(await publisher.publish(publication)).toMatchObject({
    ok: true,
    replayed: true,
  });
  const manifest = manifestOf(await delivery(handlers));
  expect(manifest.version).toBe(2);
  const [artifact] = await db
    .select()
    .from(ritualCompiledArtifacts)
    .where(eq(ritualCompiledArtifacts.revisionId, saved.revisionId));
  expect(manifest.descriptor).toEqual(
    createRitualRenderDescriptorV2(
      {
        id: command.ritualId,
        currentRevisionId: saved.revisionId,
        version: saved.version,
        currentCompiledArtifactId: artifact.id,
      },
      artifact,
    ),
  );
  expect(
    (
      await delivery(
        handlers,
        command.ritualId,
        CURRENT_RITUAL_CAPABILITIES_HEADER,
      )
    ).bundle,
  ).toBeNull();
});

it("delivers exact1/archive/2, check4 identities and catalog parity across an unpublished2 transition", async () => {
  await publish();
  await publish(ARCHIVE);
  const { handlers } = reader();
  expect(manifestOf(await delivery(handlers)).version).toBe(1);
  expect(manifestOf(await delivery(handlers, ARCHIVE)).version).toBe(1);
  await parity(handlers);
  await switch2();
  const pending = await delivery(handlers);
  expect(pending.permission.kind).toBe("granted");
  if (
    pending.permission.kind !== "granted" ||
    pending.permission.rendered.kind !== "available"
  )
    throw new Error(
      "Expected authorized compiler2 identity before publication",
    );
  expect(pending.permission.rendered.descriptor.outputFormatVersion).toBe("2");
  expect(pending.bundle).toBeNull();
  await parity(handlers); // Older publication1 still exists, but cannot substitute.
  await publish();
  const accepted = await delivery(handlers),
    manifest = manifestOf(accepted);
  expect(manifest.version).toBe(2);
  expect(manifest.assets.map(({ mime }) => mime)).toEqual([
    "image/png",
    "image/svg+xml",
  ]);
  const checked = await permission(handlers, f.parent.id, 4);
  expect(checked.version).toBe(4);
  expect(checked.permission.kind).toBe("granted");
  expect(checked.permission.rendered.descriptor).toEqual(manifest.descriptor);
  expect(checked.bundle).toEqual({
    bundleId: manifest.bundleId,
    manifestSha256: accepted.bundle?.manifestSha256,
  });
  expect(Object.hasOwn(checked.bundle, "manifestJson")).toBe(false);
  await parity(handlers);
  expect(
    (await catalog(handlers, FULL)).find(({ id }) => id === f.parent.id)
      ?.hallCount,
  ).toBe(1);
  // Omission and incompatibility renew READ, rather than issuing a purge instruction.
  expect(
    (await catalog(handlers, null)).some(({ id }) => id === f.parent.id),
  ).toBe(false);
  for (const version of [2, 3] as const) {
    const reply = await permission(handlers, f.parent.id, version, null);
    expect(reply.permission.kind).toBe("granted");
    expect(reply.permission.rendered).toEqual({
      kind: "temporarily-unavailable",
    });
    expect(reply.bundle).toBeNull();
  }
});

it("serves legacy artifact and archive assets identically through the supported runtime", async () => {
  await publish();
  await publish(ARCHIVE);
  const { handlers } = reader();
  const api = transport.apis.at(-1);
  if (!api) throw new Error("Missing runtime adapter");
  const legacy = oldComposition(api);
  for (const ritualId of [f.parent.id, ARCHIVE]) {
    const manifest = manifestOf(await delivery(handlers, ritualId));
    expect(manifest.version).toBe(1);
    for (const entry of manifest.assets) {
      const old = await asset(legacy, ritualId, manifest.bundleId, entry.key);
      const current = await asset(
        handlers,
        ritualId,
        manifest.bundleId,
        entry.key,
      );
      expect(old.status).toBe(200);
      expect(current.status).toBe(200);
      expect([...current.headers.entries()]).toEqual([
        ...old.headers.entries(),
      ]);
      const bytes = new Uint8Array(await current.arrayBuffer());
      expect(bytes).toEqual(new Uint8Array(await old.arrayBuffer()));
      expect(bytes.byteLength).toBe(entry.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        entry.sha256,
      );
    }
  }
});

it("serves real compiler2 PNG/SVG bytes and exact private response headers", async () => {
  await switch2();
  await publish();
  const { handlers } = reader();
  const manifest = manifestOf(await delivery(handlers));
  expect(manifest.version).toBe(2);
  expect(manifest.assets.map(({ mime }) => mime)).toEqual([
    "image/png",
    "image/svg+xml",
  ]);
  for (const entry of manifest.assets) {
    const response = await asset(
      handlers,
      f.parent.id,
      manifest.bundleId,
      entry.key,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(entry.mime);
    expect(response.headers.get("content-length")).toBe(String(entry.bytes));
    expect(response.headers.get("x-content-sha256")).toBe(entry.sha256);
    expect(response.headers.get("cache-control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBe(entry.bytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
  }
});

it.each(["revoke", "flip"] as const)(
  "withholds bytes after a mid-GET %s and wipes the actual returned adapter buffer",
  async (fault) => {
    await switch2();
    await publish();
    const { handlers } = reader();
    const manifest = manifestOf(await delivery(handlers)),
      entry = manifest.assets[0];
    const stored = [...objects].find(([path]) =>
      path.endsWith(`/${manifest.bundleId}/${entry.key}`),
    )?.[1];
    if (!stored) throw new Error("Missing real stored image");
    const original = Uint8Array.from(stored.bytes);
    expect(original.some((byte) => byte !== 0)).toBe(true);
    expect(transport.returned).toHaveLength(0);
    duringGet = async () => {
      if (fault === "revoke")
        await db
          .delete(templeMemberships)
          .where(
            and(
              eq(templeMemberships.userId, f.actors.gradeZero),
              eq(templeMemberships.templeId, f.templeId),
            ),
          );
      else
        await db
          .update(rituals)
          .set({
            currentRevisionId: f.revision.id,
            currentCompiledArtifactId: f.artifact.id,
            version: current.version + 1,
          })
          .where(eq(rituals.id, f.parent.id));
    };
    const response = await asset(
      handlers,
      f.parent.id,
      manifest.bundleId,
      entry.key,
    );
    expect(duringGet).toBeNull();
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('{"error":"unavailable"}');
    expect(transport.returned).toHaveLength(1);
    expect(transport.returned[0].byteLength).toBeGreaterThan(0);
    expect(transport.returned[0].every((byte) => byte === 0)).toBe(true);
    expect(stored.bytes).toEqual(original);
    const count = requests.length;
    expect(
      (await asset(handlers, f.parent.id, manifest.bundleId, entry.key)).status,
    ).toBe(404);
    expect(requests).toHaveLength(count);
  },
);

it("keeps grant renewal installed without delivery configuration and withholds assets", async () => {
  await switch2();
  await publish();
  const configured = reader(),
    manifest = manifestOf(await delivery(configured.handlers));
  const unconfigured = reader(f.actors.gradeZero, {});
  expect(unconfigured.publicationPoliciesConfigured).toBe(false);
  expect(unconfigured.storageConfigured).toBe(false);
  for (const version of [3, 4] as const) {
    const body = await permission(unconfigured.handlers, f.parent.id, version);
    expect(body.version).toBe(version);
    expect(body.permission.kind).toBe("granted");
    expect(body.permission.rendered.descriptor.outputFormatVersion).toBe("2");
    expect(body.bundle).toBeNull();
  }
  expect(
    (
      await asset(
        unconfigured.handlers,
        f.parent.id,
        manifest.bundleId,
        manifest.assets[0].key,
      )
    ).status,
  ).toBe(404);
  // Existing partial-config behavior: accepted policies can expose a manifest
  // while storage is absent. This does not promise usable downloaded bytes.
  const noStorage = reader(f.actors.gradeZero, {
    MAGICKLI_RITUAL_BUNDLE_PUBLICATION_POLICY_IDS: JSON.stringify([POLICY]),
  });
  expect(noStorage.publicationPoliciesConfigured).toBe(true);
  expect(noStorage.storageConfigured).toBe(false);
  expect(manifestOf(await delivery(noStorage.handlers)).version).toBe(2);
  expect(
    (
      await asset(
        noStorage.handlers,
        f.parent.id,
        manifest.bundleId,
        manifest.assets[0].key,
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await noStorage.handlers.catalog(
        new Request("https://synthetic.example/api/rituals/catalog", {
          headers: { [RITUAL_CAPABILITIES_HEADER]: FULL },
        }),
      )
    ).status,
  ).toBe(503);
});

it("does not let capabilities authorize an unrelated actor", async () => {
  await switch2();
  await publish();
  const { handlers } = reader(f.actors.outsider);
  const count = requests.length;
  const denied = await permission(
    handlers,
    f.parent.id,
    3,
    FULL,
    f.actors.outsider,
  );
  expect(denied.permission.kind).toBe("denied");
  expect(denied.bundle).toBeNull();
  expect(await catalog(handlers, FULL)).toEqual([]);
  expect(requests).toHaveLength(count);
});

it("keeps actual1/archive identities equal across protocols and drives supported clients through real branch handlers", async () => {
  await publish();
  await publish(ARCHIVE);
  const runtime = reader(),
    currentCaps = CURRENT_RITUAL_CAPABILITIES_HEADER;
  for (const ritualId of [f.parent.id, ARCHIVE]) {
    const one = await permission(runtime.handlers, ritualId, 1, currentCaps);
    const two = await permission(runtime.handlers, ritualId, 2, currentCaps);
    const three = await permission(runtime.handlers, ritualId, 3, currentCaps);
    const four = await permission(runtime.handlers, ritualId, 4, currentCaps);
    expect(one.permission.kind).toBe("granted");
    expect(three.permission.kind).toBe("granted");
    expect(three.bundle).not.toBeNull();
    expect(three.bundle).toEqual(one.bundle);
    expect(four.bundle).toEqual(two.bundle);
    expect(three.permission.rendered).toEqual(one.permission.rendered);
    expect(four.permission.rendered).toEqual(two.permission.rendered);
    expect(
      (await permission(runtime.handlers, ritualId, 3, FULL)).bundle,
    ).toEqual(three.bundle);
  }
  const api = transport.apis.at(-1);
  if (!api) throw new Error("Missing owned adapter");
  const legacy = oldComposition(api),
    origin = "https://synthetic.example",
    path = "/api/rituals/permission";
  vi.stubGlobal("location", new URL(origin));
  try {
    const request = {
      version: 1 as const,
      requestId: id(++requestSequence),
      expectedActorId: f.actors.gradeZero,
      ritualId: f.parent.id,
    };
    const driver = (handlers: Pick<Handlers, "permission">) =>
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe(path);
        const response = await handlers.permission(
          new Request(origin + path, init),
        );
        Object.defineProperty(response, "url", { value: origin + path });
        return response;
      });
    for (const [handlers, old] of [
      [legacy, true],
      [runtime.handlers, false],
    ] as const) {
      const fetcher = driver(handlers),
        signal = new AbortController().signal;
      const delivered = await fetchSupportedRitualDelivery(
        request,
        "current",
        signal,
        fetcher,
      );
      expect(delivered?.permission.kind).toBe("granted");
      expect(delivered?.bundle?.manifest.version).toBe(1);
      expect(
        fetcher.mock.calls.map(
          ([, init]) => JSON.parse(String(init?.body)).version,
        ),
      ).toEqual(old ? [3, 1] : [3]);
      fetcher.mockClear();
      const checked = await fetchSupportedRitualCheck(
        request,
        "current",
        signal,
        fetcher,
      );
      expect(checked?.bundle?.bundleId).toBe(delivered?.bundle?.bundleId);
      expect(checked?.bundle?.manifestSha256).toBe(
        delivered?.bundle?.manifestSha256,
      );
      expect(
        fetcher.mock.calls.map(
          ([, init]) => JSON.parse(String(init?.body)).version,
        ),
      ).toEqual(old ? [4, 2] : [4]);
    }
    await switch2();
    await publish();
    for (const version of [2, 4] as const) {
      const body = await permission(
        runtime.handlers,
        f.parent.id,
        version,
        currentCaps,
      );
      expect(body.permission.kind).toBe("granted");
      expect(body.permission.rendered).toEqual({
        kind: "temporarily-unavailable",
      });
      expect(body.bundle).toBeNull();
    }
    const delivered = await fetchSupportedRitualDelivery(
      request,
      "reader-v2",
      new AbortController().signal,
      driver(runtime.handlers),
    );
    expect(delivered?.bundle?.manifest.version).toBe(2);
    expect(delivered?.bundle?.manifest.assets.map((a) => a.mime)).toEqual(
      expect.arrayContaining(["image/png", "image/svg+xml"]),
    );
    expect(delivered?.bundle?.manifest.renderedJson).toContain(
      '"type":"person"',
    );
    const unsupported = await fetchSupportedRitualDelivery(
      request,
      "current",
      new AbortController().signal,
      driver(runtime.handlers),
    );
    expect(unsupported?.permission.kind).toBe("granted");
    if (unsupported?.permission.kind === "granted")
      expect(unsupported.permission.rendered.kind).toBe(
        "temporarily-unavailable",
      );
    expect(unsupported?.bundle).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
