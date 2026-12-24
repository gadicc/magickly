import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import {
  bundleSchema,
  bundleStorageReceipts,
  clearRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import { createPublicationPlanFixture } from "../../tests/ritualPublicationPlanFixtures";
import { templeMemberships } from "../db/schema/memberships";
import {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import { ritualCompiledArtifacts, rituals } from "../db/schema/rituals";
import { readProfile2 } from "./fixtures/ritualReadV2";
import type {
  PreparedRitualBundle,
  PreparedRitualBundleV2,
} from "./prepareRitualBundle";
import { failedRitualPublication } from "./ritualPublicationContract";
import { createRitualPublicationPlanBuilderV2 } from "./ritualPublicationPlan";
import {
  createRitualPublicationService,
  createRitualPublicationServiceV2,
  type RitualPublicationServicesV2,
} from "./ritualPublicationService";
import {
  createSqlRitualBundlePublisher,
  createSqlRitualBundlePublisherV2,
} from "./sqlRitualBundlePublications";
import {
  createSqlRitualPublicationSelectionReader,
  createSqlRitualPublicationSelectionReaderV2,
} from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
// Any accidental catalog expansion fails before transport. Actual integration
// below uses owned filesystem PNG/SVG only, never external or legacy sources.
vi.mock("../files/externalRitualImageCatalog", () => ({
  createExternalRitualImageCatalog: () => {
    throw new Error("Unexpected external catalog");
  },
}));
vi.mock("../files/legacyRitualImageCatalog", () => ({
  createLegacyRitualImageCatalog: () => {
    throw new Error("Unexpected legacy catalog");
  },
}));
vi.mock("../files/generatedRitualImageCatalog", () => ({
  createGeneratedRitualImageCatalog: () => {
    throw new Error("Unexpected generated catalog");
  },
}));

const id = (n: number) =>
  `019af00a-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T12:00:00.000Z"),
  POLICY = "synthetic-service-v2";
// Construct WASM/SQL before installing a throwing global fetch guard.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
let onQuery: ((query: string) => void) | undefined;
const db = drizzle(h.client, {
  schema: bundleSchema,
  logger: {
    logQuery(query) {
      onQuery?.(query);
    },
  },
});
let fixture: RitualBundleFixture;
let images: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
let actorId: string, time: number, contentJson: string;
const owned: { dispose(): void }[] = [];
beforeAll(async () => {
  images = await createPublicationPlanFixture();
});
beforeEach(async () => {
  onQuery = undefined;
  await clearRitualBundleFixture(db);
  let serial = 0;
  fixture = await seedRitualBundleFixture(db, {
    images: false,
    generateId: () => id(++serial),
  });
  actorId = fixture.actors.templeAdmin;
  time = TIME;
  const body = readProfile2();
  body.children.splice(
    body.children.length - 1,
    1,
    { type: "img", src: images.alias + "#png" },
    { type: "img", src: "/pics/candidate-hexagram.svg#svg" },
  );
  contentJson = JSON.stringify(body);
  // Selected output2 is synthetic: this proves publication/read policy and
  // evidence flow, not the separate source-write/compiler applicability gate.
  await db.insert(ritualCompiledArtifacts).values({
    ...fixture.artifact,
    id: id(1000),
    outputFormatVersion: "2",
    compilerVersion: "synthetic-service-output2",
    contentJson,
    contentSha256: images.hash(contentJson),
  });
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: id(1000) })
    .where(eq(rituals.id, fixture.parent.id));
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network request");
    }),
  );
});
afterEach(() => {
  onQuery = undefined;
  for (const resource of owned.splice(0).reverse()) resource.dispose();
  fixture.dispose();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await images.dispose();
  await h.close();
});
const request = () => ({
  version: 1 as const,
  operationId: id(2000),
  expectedActorId: actorId,
  ritualId: fixture.parent.id,
  expectedRevisionId: fixture.revision.id,
  expectedVersion: fixture.parent.version,
});
const revokeEdit = () =>
  db
    .update(templeMemberships)
    .set({ admin: false })
    .where(eq(templeMemberships.userId, fixture.actors.templeAdmin));
async function state() {
  return {
    intents: await db
      .select()
      .from(ritualBundlePublicationIntents)
      .orderBy(asc(ritualBundlePublicationIntents.operationId)),
    assets: await db
      .select()
      .from(ritualBundleAssets)
      .orderBy(asc(ritualBundleAssets.assetIndex)),
    markers: await db
      .select()
      .from(ritualBundles)
      .orderBy(asc(ritualBundles.operationId)),
  };
}
function setup() {
  const events: string[] = [],
    copies: Uint8Array[] = [],
    uploads: Uint8Array[] = [],
    prepared: PreparedRitualBundleV2[] = [];
  const actor = vi.fn(async () => actorId);
  const load = createSqlRitualPublicationSelectionReaderV2(db, actor);
  const loadSelection = vi.fn<RitualPublicationServicesV2["loadSelection"]>(
    async (...args) => {
      events.push("select");
      return load(...args);
    },
  );
  const actualBuild = createRitualPublicationPlanBuilderV2({
    publicDirectory: images.publicDirectory,
    environment: {},
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unexpected private source");
    },
    loadLegacySources: async () => {
      throw new Error("Unexpected legacy source");
    },
  });
  const build: RitualPublicationServicesV2["buildPrepared"] = async (
    ...args
  ) => {
    events.push("prepare");
    const actual = await actualBuild(...args);
    owned.push(actual);
    const tracked: PreparedRitualBundleV2 = {
      ...actual,
      copyBytes(key) {
        const bytes = actual.copyBytes(key);
        if (bytes) copies.push(bytes);
        return bytes;
      },
      dispose() {
        events.push("dispose");
        actual.dispose();
      },
    };
    prepared.push(tracked);
    return tracked;
  };
  const buildPrepared =
    vi.fn<RitualPublicationServicesV2["buildPrepared"]>(build);
  const publisher = createSqlRitualBundlePublisherV2(db, actor, {
    publicationPolicyId: POLICY,
    now: () => time,
    intentDurationMs: 60000,
    claimDurationMs: 10000,
    locations: ({ bundleId, asset }) => ({
      storageProvider: "synthetic-private",
      bucket: "synthetic-service-v2",
      objectKey: `synthetic/${bundleId}/${asset.key}`,
    }),
  });
  const ensure: RitualPublicationServicesV2["storage"]["ensureAsset"] = async ({
    claim,
    assetKey,
    bytes,
  }) => {
    events.push("storage");
    const durable = await state();
    expect(durable.intents).toHaveLength(1);
    expect(durable.intents[0].claimId).toBe(claim.claimId);
    expect(durable.markers).toEqual([]);
    const asset = claim.assets.find((entry) => entry.key === assetKey)!;
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(images.hash(bytes!)).toBe(asset.sha256);
    expect(bytes!.length).toBe(asset.byteSize);
    const stillOwned = prepared.at(-1)!.copyBytes(assetKey)!;
    expect(stillOwned).toStrictEqual(bytes);
    stillOwned.fill(0);
    uploads.push(bytes!.slice());
    return bundleStorageReceipts(claim, time).find(
      (receipt) => receipt.assetKey === assetKey,
    )!;
  };
  const ensureAsset =
    vi.fn<RitualPublicationServicesV2["storage"]["ensureAsset"]>(ensure);
  const releaseClaim = vi.fn<
    RitualPublicationServicesV2["publisher"]["releaseClaim"]
  >(async (...args) => {
    events.push("release");
    await publisher.releaseClaim(...args);
    events.push("released");
  });
  const publishMarker = vi.fn<
    RitualPublicationServicesV2["publisher"]["publish"]
  >(async (...args) => {
    events.push("publish");
    return publisher.publish(...args);
  });
  const ports: RitualPublicationServicesV2 = {
    loadSelection,
    buildPrepared,
    publisher: { ...publisher, publish: publishMarker, releaseClaim },
    storage: { ensureAsset },
  };
  return {
    ports,
    actor,
    loadSelection,
    buildPrepared,
    build,
    ensure,
    ensureAsset,
    publisher,
    publishMarker,
    releaseClaim,
    events,
    copies,
    uploads,
    prepared,
    publish: createRitualPublicationServiceV2(ports),
  };
}
function wiped(s: ReturnType<typeof setup>) {
  expect(s.copies.length).toBeGreaterThan(0);
  expect(s.copies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
    true,
  );
  for (const p of s.prepared)
    for (const asset of p.manifest.assets)
      expect(p.copyBytes(asset.key)).toBeNull();
}
function afterRelease(before: Awaited<ReturnType<typeof state>>) {
  return {
    ...before,
    intents: before.intents.map((row) => ({
      ...row,
      claimId: null,
      claimStartedAt: null,
      claimExpiresAt: null,
    })),
  };
}

it("publishes actual raw PNG/SVG evidence after durable intent and replays without more uploads", async () => {
  const s = setup(),
    input = request();
  const first = await s.publish(input);
  expect(first.ok).toBe(true);
  if (!first.ok) throw new Error("Expected publication");
  expect(first.receipt).toStrictEqual({
    operationId: input.operationId,
    bundleId: s.prepared[0].manifest.bundleId,
    ritualId: input.ritualId,
    publishedAtMs: TIME,
  });
  expect(s.prepared[0].manifest.version).toBe(2);
  expect(s.prepared[0].manifest.renderedJson).toBe(contentJson);
  expect(s.prepared[0].manifest.assets.map((asset) => asset.mime)).toEqual([
    "image/png",
    "image/svg+xml",
  ]);
  expect(s.ensureAsset).toHaveBeenCalledTimes(2);
  expect(s.loadSelection).toHaveBeenCalledTimes(5);
  const before = await state();
  expect(before.markers).toHaveLength(1);
  expect(before.assets).toHaveLength(2);
  expect(before.intents[0]).toMatchObject({
    manifestSha256: s.prepared[0].manifestSha256,
    currentCompiledArtifactId: id(1000),
    descriptorSha256: s.prepared[0].manifest.descriptor.descriptorSha256,
    contentSha256: images.hash(contentJson),
    parentVersion: fixture.parent.version,
  });
  expect(before.markers[0]).toStrictEqual({
    operationId: input.operationId,
    bundleId: s.prepared[0].manifest.bundleId,
    ritualId: input.ritualId,
    currentRevisionId: fixture.revision.id,
    publishedAt: new Date(TIME),
  });
  expect(before.assets.every((asset) => asset.receiptJson !== null)).toBe(true);
  wiped(s);
  s.ensureAsset.mockClear();
  await expect(s.publish(input)).resolves.toStrictEqual({
    ...first,
    replayed: true,
  });
  expect(s.ensureAsset).not.toHaveBeenCalled();
  expect(s.buildPrepared).toHaveBeenCalledTimes(2);
  expect(s.prepared[1].manifestJson).toBe(s.prepared[0].manifestJson);
  expect(await state()).toStrictEqual(before);
  wiped(s);
});
it("publishes actual image-free output2 without touching storage", async () => {
  const body = readProfile2();
  body.children = [];
  contentJson = JSON.stringify(body);
  await db
    .update(ritualCompiledArtifacts)
    .set({ contentJson, contentSha256: images.hash(contentJson) })
    .where(eq(ritualCompiledArtifacts.id, id(1000)));
  const s = setup();
  await expect(s.publish(request())).resolves.toMatchObject({ ok: true });
  expect(s.ensureAsset).not.toHaveBeenCalled();
  expect(s.loadSelection).toHaveBeenCalledTimes(3);
  const rows = await state();
  expect(rows.intents).toHaveLength(1);
  expect(rows.markers).toHaveLength(1);
  expect(rows.assets).toEqual([]);
});
it("rechecks real EDIT policy after preparation and before reserving anything", async () => {
  const s = setup();
  s.buildPrepared.mockImplementationOnce(async (...args) => {
    const p = await s.build(...args);
    await revokeEdit();
    return p;
  });
  await expect(s.publish(request())).resolves.toStrictEqual(
    failedRitualPublication("FORBIDDEN"),
  );
  expect(await state()).toStrictEqual({ intents: [], assets: [], markers: [] });
  expect(s.ensureAsset).not.toHaveBeenCalled();
  expect(s.releaseClaim).not.toHaveBeenCalled();
  expect(s.events.at(-1)).toBe("dispose");
});
it("binds the original actor across preparation before reservation", async () => {
  const s = setup(),
    input = request();
  s.buildPrepared.mockImplementationOnce(async (...args) => {
    const p = await s.build(...args);
    actorId = fixture.actors.global;
    return p;
  });
  await expect(s.publish(input)).resolves.toStrictEqual(
    failedRitualPublication("ACTOR_CHANGED"),
  );
  expect(await state()).toStrictEqual({ intents: [], assets: [], markers: [] });
  expect(s.ensureAsset).not.toHaveBeenCalled();
  expect(s.events.at(-1)).toBe("dispose");
});
it("stops before the second object on EDIT-only revocation and releases under retained READ", async () => {
  const s = setup();
  let before: Awaited<ReturnType<typeof state>> | undefined;
  s.ensureAsset.mockImplementationOnce(async (...args) => {
    const result = await s.ensure(...args);
    before = await state();
    await revokeEdit();
    return result;
  });
  await expect(s.publish(request())).resolves.toStrictEqual(
    failedRitualPublication("FORBIDDEN"),
  );
  expect(s.ensureAsset).toHaveBeenCalledOnce();
  expect(s.uploads).toHaveLength(1);
  expect(s.releaseClaim).toHaveBeenCalledOnce();
  expect(s.events.slice(-3)).toEqual(["release", "released", "dispose"]);
  expect(await state()).toStrictEqual(afterRelease(before!));
  wiped(s);
});
it.each(["version", "artifact"])(
  "refuses final publication after a %s change and pins the service retry outcome",
  async (kind) => {
    const s = setup(),
      input = request();
    let held: Awaited<ReturnType<typeof state>> | undefined;
    s.ensureAsset
      .mockImplementationOnce(s.ensure)
      .mockImplementationOnce(async (...args) => {
        const result = await s.ensure(...args);
        held = await state();
        if (kind === "version")
          await db
            .update(rituals)
            .set({ version: fixture.parent.version + 1 })
            .where(eq(rituals.id, fixture.parent.id));
        else {
          await db.insert(ritualCompiledArtifacts).values({
            ...fixture.artifact,
            id: id(1001),
            outputFormatVersion: "2",
            compilerVersion: "synthetic-next-output2",
            contentJson,
            contentSha256: images.hash(contentJson),
          });
          await db
            .update(rituals)
            .set({ currentCompiledArtifactId: id(1001) })
            .where(eq(rituals.id, fixture.parent.id));
        }
        return result;
      });
    await expect(s.publish(input)).resolves.toStrictEqual(
      failedRitualPublication("STALE"),
    );
    expect(s.ensureAsset).toHaveBeenCalledTimes(2);
    expect(s.publishMarker).not.toHaveBeenCalled();
    expect(s.releaseClaim).toHaveBeenCalledOnce();
    expect(s.events.slice(-2)).toEqual(["release", "dispose"]);
    expect(await state()).toStrictEqual(held);
    wiped(s);
    s.ensureAsset.mockClear();
    const builds = s.buildPrepared.mock.calls.length;
    await expect(s.publish(input)).resolves.toStrictEqual(
      failedRitualPublication(
        kind === "version" ? "STALE" : "OPERATION_CONFLICT",
      ),
    );
    expect(s.ensureAsset).not.toHaveBeenCalled();
    expect(s.buildPrepared).toHaveBeenCalledTimes(
      builds + (kind === "version" ? 0 : 1),
    );
    expect(await state()).toStrictEqual(held);
  },
);
it("rechecks final EDIT after both uploads before invoking the READ-only SQL publisher", async () => {
  const s = setup();
  let held: Awaited<ReturnType<typeof state>> | undefined;
  s.ensureAsset
    .mockImplementationOnce(s.ensure)
    .mockImplementationOnce(async (...args) => {
      const receipt = await s.ensure(...args);
      held = await state();
      await revokeEdit();
      return receipt;
    });
  await expect(s.publish(request())).resolves.toStrictEqual(
    failedRitualPublication("FORBIDDEN"),
  );
  expect(s.ensureAsset).toHaveBeenCalledTimes(2);
  expect(s.uploads).toHaveLength(2);
  expect(s.publishMarker).not.toHaveBeenCalled();
  expect(s.releaseClaim).toHaveBeenCalledOnce();
  expect(held!.markers).toEqual([]);
  expect(await state()).toStrictEqual(afterRelease(held!));
  expect(s.events.slice(-3)).toEqual(["release", "released", "dispose"]);
  wiped(s);
});
it("retains the claim on abort when cleanup uses the original aborted signal", async () => {
  const s = setup(),
    controller = new AbortController();
  let held: Awaited<ReturnType<typeof state>> | undefined;
  s.ensureAsset.mockImplementationOnce(async (...args) => {
    const result = await s.ensure(...args);
    held = await state();
    controller.abort();
    return result;
  });
  // Selection reader preserves UNAVAILABLE for its abort path; no new mapping.
  await expect(s.publish(request(), controller.signal)).resolves.toStrictEqual(
    failedRitualPublication("UNAVAILABLE"),
  );
  expect(s.ensureAsset).toHaveBeenCalledOnce();
  expect(s.releaseClaim).toHaveBeenCalledWith(
    expect.any(Object),
    controller.signal,
  );
  expect(s.events.slice(-2)).toEqual(["release", "dispose"]);
  expect(await state()).toStrictEqual(held);
  wiped(s);
});
it("keeps provider failure authoritative and clears only the matching SQL claim", async () => {
  const s = setup();
  let before: Awaited<ReturnType<typeof state>> | undefined;
  s.ensureAsset
    .mockImplementationOnce(s.ensure)
    .mockImplementationOnce(async () => {
      before = await state();
      throw new Error("synthetic protected provider failure");
    });
  await expect(s.publish(request())).resolves.toStrictEqual(
    failedRitualPublication("UNAVAILABLE"),
  );
  expect(s.uploads).toHaveLength(1);
  expect(await state()).toStrictEqual(afterRelease(before!));
  expect(s.events.slice(-3)).toEqual(["release", "released", "dispose"]);
  wiped(s);
});
it("rolls back final SQL marker/receipts on late expiry then releases the matching claim", async () => {
  const s = setup();
  let before: Awaited<ReturnType<typeof state>> | undefined;
  const publish = s.publisher.publish;
  s.ports.publisher.publish = async (...args) => {
    before = await state();
    const expiry = args[0].claimExpiresAtMs;
    onQuery = (query) => {
      if (query.startsWith('insert into "ritual_bundles"')) time = expiry;
    };
    return publish(...args);
  };
  await expect(s.publish(request())).resolves.toStrictEqual(
    failedRitualPublication("EXPIRED"),
  );
  expect(s.ensureAsset).toHaveBeenCalledTimes(2);
  expect(await state()).toStrictEqual(afterRelease(before!));
  wiped(s);
});
it("refuses a reachable earlier V1 operation before changing its claim or calling storage", async () => {
  const input = request();
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: fixture.artifact.id })
    .where(eq(rituals.id, fixture.parent.id));
  const legacy = createSqlRitualBundlePublisher(db, async () => actorId, {
    publicationPolicyId: POLICY,
    now: () => time,
    locations: () => {
      throw new Error("Image-free old operation");
    },
  });
  await legacy.initiate(
    { operationId: input.operationId, expectedActorId: actorId },
    fixture.prepared,
  );
  await legacy.claim({
    operationId: input.operationId,
    expectedActorId: actorId,
  });
  const old = await state();
  await db
    .update(rituals)
    .set({
      currentCompiledArtifactId: id(1000),
      version: fixture.parent.version + 1,
    })
    .where(eq(rituals.id, fixture.parent.id));
  const s = setup();
  await expect(
    s.publish({ ...input, expectedVersion: fixture.parent.version + 1 }),
  ).resolves.toStrictEqual(failedRitualPublication("OPERATION_CONFLICT"));
  expect(s.buildPrepared).toHaveBeenCalledOnce();
  expect(s.loadSelection).toHaveBeenCalledTimes(2);
  expect(s.ensureAsset).not.toHaveBeenCalled();
  expect(s.releaseClaim).not.toHaveBeenCalled();
  expect(await state()).toStrictEqual(old);
});

function compileControls(
  v1: Parameters<typeof createRitualPublicationService>[0],
  v2: RitualPublicationServicesV2,
  returnOnly1: (
    input: Parameters<RitualPublicationServicesV2["buildPrepared"]>[0],
    signal?: AbortSignal,
  ) => Promise<PreparedRitualBundle>,
  returnOnly2: (
    input: Parameters<
      Parameters<typeof createRitualPublicationService>[0]["buildPrepared"]
    >[0],
    signal?: AbortSignal,
  ) => Promise<PreparedRitualBundleV2>,
) {
  void createRitualPublicationService(v1);
  void createRitualPublicationServiceV2(v2);
  void createRitualPublicationServiceV2({
    ...v2,
    // @ts-expect-error V1 loader result cannot enter service2.
    loadSelection: v1.loadSelection,
  });
  void createRitualPublicationService({
    ...v1,
    // @ts-expect-error V2 loader result cannot enter service1.
    loadSelection: v2.loadSelection,
  });
  void createRitualPublicationServiceV2({
    ...v2,
    // @ts-expect-error Prepared1 return alone cannot satisfy service2.
    buildPrepared: returnOnly1,
  });
  void createRitualPublicationService({
    ...v1,
    // @ts-expect-error Prepared2 return alone cannot satisfy service1.
    buildPrepared: returnOnly2,
  });
  void createRitualPublicationServiceV2({
    ...v2,
    // @ts-expect-error Publisher1's prepared argument cannot satisfy publisher2.
    publisher: v1.publisher,
  });
  void createRitualPublicationService({
    ...v1,
    // @ts-expect-error Publisher2's prepared argument cannot satisfy publisher1.
    publisher: v2.publisher,
  });
}
void compileControls;
it("keeps both concrete service ports non-any while their public result type stays shared", () => {
  expectTypeOf<
    ReturnType<typeof createRitualPublicationServiceV2>
  >().toEqualTypeOf<ReturnType<typeof createRitualPublicationService>>();
  expectTypeOf<
    Parameters<typeof createRitualPublicationServiceV2>[0]
  >().not.toBeAny();
  expectTypeOf<RitualPublicationServicesV2["buildPrepared"]>()
    .parameter(0)
    .not.toBeAny();
  expectTypeOf<
    Awaited<ReturnType<RitualPublicationServicesV2["buildPrepared"]>>
  >().not.toBeAny();
  expectTypeOf<
    ReturnType<typeof createSqlRitualPublicationSelectionReader>
  >().not.toEqualTypeOf<
    ReturnType<typeof createSqlRitualPublicationSelectionReaderV2>
  >();
});
