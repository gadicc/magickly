import path from "node:path";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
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
import { templeMemberships } from "../db/schema/memberships";
import {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  rituals,
} from "../db/schema/rituals";
import { createStaticRitualImageCatalog } from "../files/staticRitualImageCatalog";
import { ritualPublisherV1Golden } from "./fixtures/ritualPublisherV1Golden";
import { readProfile2 } from "./fixtures/ritualReadV2";
import {
  type PreparedRitualBundle,
  type PreparedRitualBundleV2,
  prepareRitualBundle,
  prepareRitualBundleV2,
} from "./prepareRitualBundle";
import type { RitualAssetPlanMetadata } from "./ritualAssetPlanTypes";
import { createRitualAssetPlanV2 } from "./ritualAssetPlanV2";
import type {
  RitualBundleManifestAnyV,
  RitualBundleManifestV1,
  RitualBundleManifestV2,
} from "./ritualBundleManifest";
import {
  bundleTextSha256 as hash,
  type RitualBundlePublicationClaim,
} from "./ritualBundlePublication";
import { deriveRitualPublicationIdentity } from "./ritualPublicationIdentity";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import {
  createSqlRitualBundlePublisher,
  createSqlRitualBundlePublisherV2,
  type SqlRitualBundlePublisherOptions,
} from "./sqlRitualBundlePublications";
import { createSqlRitualPublicationSelectionReaderV2 } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
const id = (n: number) =>
  `019af007-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T10:00:00.000Z"),
  POLICY = "synthetic-publisher-v2-v1";
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const queries: string[] = [];
const allQueries: string[] = [];
const lockKeys: unknown[] = [];
let onQuery: ((text: string) => void) | undefined;
const db = drizzle(h.client, {
  schema: bundleSchema,
  logger: {
    logQuery(text: string, params: unknown[]) {
      if (text.includes("pg_advisory_xact_lock")) lockKeys.push(params[0]);
      queries.push(text);
      allQueries.push(text);
      onQuery?.(text);
    },
  },
});
let fixture: RitualBundleFixture, time: number, actorId: string | null;
let onActor: (() => void) | undefined;
let actor: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
let locations: ReturnType<
  typeof vi.fn<SqlRitualBundlePublisherOptions["locations"]>
>;
let p1: PreparedRitualBundle, p2: PreparedRitualBundleV2;
let one: ReturnType<typeof createSqlRitualBundlePublisher>,
  two: ReturnType<typeof createSqlRitualBundlePublisherV2>;
let content2: string;
const resources: { dispose(): void }[] = [];
const op = (profile: 1 | 2) => ({
  operationId: id(profile === 1 ? 100 : 200),
  expectedActorId: actorId!,
});
const parent2 = () => ({
  ...fixture.parent,
  currentRevisionId: fixture.revision.id,
  currentCompiledArtifactId: id(1000),
});
const options = (): SqlRitualBundlePublisherOptions => ({
  publicationPolicyId: POLICY,
  locations,
  now: () => time,
  intentDurationMs: 500,
  claimDurationMs: 100,
});
async function select(profile: 1 | 2) {
  await db
    .update(rituals)
    .set({
      currentCompiledArtifactId: profile === 1 ? fixture.artifact.id : id(1000),
    })
    .where(eq(rituals.id, fixture.parent.id));
}
async function prepared2(
  operationId = id(200),
  contentJson = content2,
  artifactId = id(1000),
) {
  const catalog = await createStaticRitualImageCatalog({
    publicDirectory: path.resolve("public"),
    paths: [],
  });
  resources.push(catalog);
  const plan = await createRitualAssetPlanV2(contentJson, {
    contentSha256: hash(contentJson),
    knownAppOrigins: [],
    staticCatalog: catalog,
  });
  resources.push(plan);
  const result = await prepareRitualBundleV2({
    ritualId: fixture.parent.id,
    title: fixture.parent.title,
    contentJson,
    plan,
    descriptor: createRitualRenderDescriptorV2(
      { ...parent2(), currentCompiledArtifactId: artifactId },
      { contentSha256: hash(contentJson) },
    ),
    identity: deriveRitualPublicationIdentity(
      operationId,
      plan.metadata.assets.length,
    ),
  });
  resources.push(result);
  return result;
}
beforeEach(async () => {
  onQuery = undefined;
  onActor = undefined;
  await clearRitualBundleFixture(db);
  let serial = 0;
  fixture = await seedRitualBundleFixture(db, {
    images: false,
    generateId: () => id(++serial),
  });
  actorId = fixture.actors.creator;
  time = TIME;
  actor = vi.fn(async () => {
    onActor?.();
    return actorId;
  });
  locations = vi.fn(({ operationId, bundleId, asset }) => ({
    storageProvider: "synthetic-private-v2",
    bucket: "publisher-v2",
    objectKey: `objects/${operationId}/${bundleId}/${asset.key}`,
  }));
  const raw = readProfile2();
  const references =
    ritualPublisherV1Golden.scenarios.images.input.manifest.assets;
  raw.children.splice(
    raw.children.length - 1,
    1,
    { type: "img", src: references[0].reference + "#first" },
    { type: "img", src: references[1].reference },
    { type: "img", src: references[0].reference + "#second" },
  );
  content2 = JSON.stringify(raw);
  await db.insert(ritualCompiledArtifacts).values({
    ...fixture.artifact,
    id: id(1000),
    contentJson: content2,
    contentSha256: hash(content2),
    outputFormatVersion: "2",
    compilerVersion: "synthetic-reader2",
  });
  p1 = await prepareRitualBundle({
    ritualId: fixture.parent.id,
    title: fixture.parent.title,
    contentJson: fixture.contentJson,
    descriptor: createRitualRenderDescriptor(fixture.parent, {
      contentSha256: hash(fixture.contentJson),
    }),
    plan: {
      metadata: fixture.prepared.plan,
      copyBytes: () => null,
      dispose() {},
    },
    identity: deriveRitualPublicationIdentity(id(100), 0),
  });
  resources.push(p1);
  p2 = await prepared2();
  one = createSqlRitualBundlePublisher(db, actor, options());
  two = createSqlRitualBundlePublisherV2(db, actor, options());
  await select(2);
  queries.length = 0;
  lockKeys.length = 0;
  allQueries.length = 0;
});
afterEach(() => {
  onQuery = undefined;
  onActor = undefined;
  for (const resource of resources.splice(0).reverse()) resource.dispose();
  fixture.dispose();
});
afterAll(() => h.close());
async function state() {
  return {
    intents: await db
      .select()
      .from(ritualBundlePublicationIntents)
      .orderBy(asc(ritualBundlePublicationIntents.operationId)),
    assets: await db
      .select()
      .from(ritualBundleAssets)
      .orderBy(
        asc(ritualBundleAssets.operationId),
        asc(ritualBundleAssets.assetIndex),
      ),
    markers: await db
      .select()
      .from(ritualBundles)
      .orderBy(asc(ritualBundles.bundleId)),
  };
}
async function reserve(profile: 1 | 2) {
  return profile === 1 ? one.initiate(op(1), p1) : two.initiate(op(2), p2);
}
async function start(
  profile: 1 | 2 = 2,
  mode: "active" | "pending" | "completed" = "active",
) {
  await select(profile);
  const service = profile === 1 ? one : two;
  const reserved = await reserve(profile);
  expect(reserved.kind).toBe("reserved");
  time = TIME + 10;
  const result = await service.claim(op(profile));
  if (result.kind !== "claimed")
    throw new Error("Expected synthetic issued claim");
  if (mode === "pending") {
    time = TIME + 20;
    await service.releaseClaim(result.claim);
  }
  if (mode === "completed") {
    time = TIME + 20;
    await service.publish(
      result.claim,
      bundleStorageReceipts(result.claim, TIME + 11),
    );
  }
  return result.claim;
}
async function refuse(
  code: string,
  work: () => Promise<unknown>,
  callbacks = 0,
) {
  const before = await state();
  queries.length = 0;
  actor.mockClear();
  locations.mockClear();
  await expect(work()).rejects.toMatchObject({
    name: "RitualBundlePublicationError",
    code,
    message: code,
  });
  const trace = [...queries];
  expect(locations).toHaveBeenCalledTimes(callbacks);
  expect(await state()).toStrictEqual(before);
  return trace;
}
const evidenceReads = (trace: string[]) => ({
  marker: trace.some((q) => q.includes('from "ritual_bundles"')),
  assets: trace.some((q) => q.includes('from "ritual_bundle_assets"')),
});
function noArchive(trace: string[]) {
  expect(
    trace.some((q) => q.includes('"legacy_ritual_compiled_archives"')),
  ).toBe(false);
}
function planChange(change: (value: RitualAssetPlanMetadata) => void) {
  const owned = structuredClone(p2.plan);
  change(owned);
  const { sha256: _old, ...value } = owned;
  return { ...value, sha256: hash(JSON.stringify(value)) };
}

describe("fixed profile2 SQL publication", () => {
  it("runs genuine raw participant/image preparation through reserve, claim and complete replay", async () => {
    const selection = await createSqlRitualPublicationSelectionReaderV2(
      db,
      actor,
    )({
      expectedActorId: actorId!,
      ritualId: fixture.parent.id,
      expectedRevisionId: fixture.revision.id,
      expectedVersion: fixture.parent.version,
    });
    expect(selection.descriptor).toStrictEqual(p2.manifest.descriptor);
    expect(Object.keys(p2.manifest.descriptor)).toEqual([
      "descriptorSha256",
      "contentSha256",
      "outputFormat",
      "outputFormatVersion",
    ]);
    expect(p2.plan.profile).toBe("magickli-ritual-asset-plan-v5");
    const reserved = await two.initiate(op(2), p2);
    if (reserved.kind !== "reserved") throw new Error("Expected reservation");
    expect(JSON.parse(reserved.reservation.manifestJson).renderedJson).toBe(
      content2,
    );
    const identity = deriveRitualPublicationIdentity(op(2).operationId, 2);
    expect(reserved.reservation.bundleId).toBe(identity.bundleId);
    expect(reserved.reservation.assets.map((a) => a.key)).toEqual(
      identity.assetKeys,
    );
    expect(reserved.reservation.assets.map((a) => a.assetIndex)).toEqual([
      0, 1,
    ]);
    expect(reserved.reservation.intentExpiresAtMs).toBe(TIME + 500);
    const expectedLocations = locations.mock.results.map(
      (result) => result.value,
    );
    const initial = await state();
    expect(initial.intents[0]).toMatchObject({
      currentCompiledArtifactId: id(1000),
      currentRevisionId: fixture.revision.id,
      parentVersion: fixture.parent.version,
      descriptorSha256: p2.manifest.descriptor.descriptorSha256,
      contentSha256: hash(content2),
      manifestSha256: p2.manifestSha256,
    });
    const replay = await two.initiate(op(2), p2);
    expect(replay).toStrictEqual({ ...reserved, replayed: true });
    expect(await state()).toStrictEqual(initial);
    time = TIME + 10;
    const claim = await two.claim(op(2));
    if (claim.kind !== "claimed") throw new Error("Expected claim");
    expect(claim.claim).toMatchObject({
      claimStartedAtMs: TIME + 10,
      claimExpiresAtMs: TIME + 110,
      intentExpiresAtMs: TIME + 500,
    });
    expect(Object.keys(claim.claim)).toEqual(
      Object.keys(
        JSON.parse(ritualPublisherV1Golden.scenarios.images.claim1Json),
      ),
    );
    await refuse("BUSY", () => two.claim(op(2)));
    time = TIME + 20;
    const receipt = await two.publish(
      claim.claim,
      bundleStorageReceipts(claim.claim, TIME + 10),
    );
    expect(receipt).toStrictEqual({
      operationId: op(2).operationId,
      bundleId: identity.bundleId,
      ritualId: fixture.parent.id,
      manifestSha256: p2.manifestSha256,
      descriptorSha256: p2.manifest.descriptor.descriptorSha256,
      publishedAtMs: TIME + 20,
    });
    const complete = await state();
    expect(complete.markers).toHaveLength(1);
    expect(complete.assets.every((a) => a.receiptJson !== null)).toBe(true);
    expect(
      complete.assets.map((asset) => ({
        storageProvider: asset.storageProvider,
        bucket: asset.bucket,
        objectKey: asset.objectKey,
      })),
    ).toStrictEqual(expectedLocations);
    expect(complete.assets.map((asset) => asset.verifiedAt)).toStrictEqual([
      new Date(TIME + 10),
      new Date(TIME + 10),
    ]);
    time = TIME + 600;
    expect(await two.initiate(op(2), p2)).toStrictEqual({
      kind: "completed",
      receipt,
    });
    expect(await two.claim(op(2))).toStrictEqual({
      kind: "completed",
      receipt,
    });
    expect(await two.publish(claim.claim, [])).toStrictEqual(receipt);
    await expect(two.releaseClaim(claim.claim)).resolves.toBeUndefined();
    expect(await state()).toStrictEqual(complete);
    noArchive(allQueries);
    expect(lockKeys.length).toBeGreaterThan(0);
    expect(new Set(lockKeys)).toEqual(
      new Set(["magickli:ritual-bundle:v1:" + op(2).operationId]),
    );
  });
  it("releases an expired claim and fences a later replacement", async () => {
    const old = await start();
    time = TIME + 111;
    await two.releaseClaim(old);
    const before = await state();
    expect(before.intents[0].claimId).toBeNull();
    const next = await two.claim(op(2));
    if (next.kind !== "claimed") throw new Error("Expected replacement");
    expect(next.claim.claimId).not.toBe(old.claimId);
    const active = await state();
    await two.releaseClaim(old);
    expect(await state()).toStrictEqual(active);
    await refuse("OPERATION_CONFLICT", () =>
      two.publish(old, bundleStorageReceipts(old)),
    );
  });
  it("replays stored profile2 evidence after a new private plan changes provenance", async () => {
    const first = await two.initiate(op(2), p2);
    const before = await state();
    const changed = planChange((value) => {
      Reflect.set(value, "validationSha256", "b".repeat(64));
    });
    const next = await two.initiate(op(2), { ...p2, plan: changed });
    expect(next).toStrictEqual({ ...first, replayed: true });
    expect(await state()).toStrictEqual(before);
    expect(locations).toHaveBeenCalledTimes(2);
  });
  it("keeps receipt validation and rollback fences for profile2 rows", async () => {
    const claim = await start();
    time = TIME + 20;
    await refuse("INCOMPLETE", () => two.publish(claim, []));
    onQuery = (text) => {
      if (text.startsWith('update "ritual_bundle_assets"'))
        time = claim.claimExpiresAtMs;
    };
    await refuse("EXPIRED", () =>
      two.publish(claim, bundleStorageReceipts(claim, TIME + 11)),
    );
  });
  it("uses the default clock when no clock override is supplied", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(TIME);
    try {
      const publisher = createSqlRitualBundlePublisherV2(db, actor, {
        ...options(),
        now: undefined,
      });
      const reserved = await publisher.initiate(op(2), p2);
      expect(reserved.kind).toBe("reserved");
      expect((await state()).intents[0].createdAt).toStrictEqual(
        new Date(TIME),
      );
      expect(clock).toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });
  it("rejects a location with a missing required own property before persistence", async () => {
    locations.mockImplementationOnce(() => {
      const value = {
        storageProvider: "synthetic",
        bucket: "test",
        objectKey: "test",
      };
      Reflect.deleteProperty(value, "storageProvider");
      Reflect.set(value, "unrecognized", "test");
      return value;
    });
    await refuse("UNAVAILABLE", () => two.initiate(op(2), p2), 1);
  });
  it("rejects non-object storage receipts without changing any publication table", async () => {
    const claim = await start();
    await refuse("INCOMPLETE", () =>
      two.publish(claim, [null, null] as unknown as Parameters<
        typeof two.publish
      >[1]),
    );
  });
  it("keeps READ at the low-level boundary and EDIT at publication selection", async () => {
    actorId = fixture.actors.gradeZero;
    expect((await two.initiate(op(2), p2)).kind).toBe("reserved");
    await expect(
      createSqlRitualPublicationSelectionReaderV2(
        db,
        actor,
      )({
        expectedActorId: actorId,
        ritualId: fixture.parent.id,
        expectedRevisionId: fixture.revision.id,
        expectedVersion: fixture.parent.version,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("owns request and prepared scalars before session resolution", async () => {
    const request = op(2),
      candidate = {
        ...p2,
        manifest: structuredClone(p2.manifest),
        plan: structuredClone(p2.plan),
      };
    onActor = () => {
      request.operationId = id(999);
      request.expectedActorId = fixture.actors.outsider;
      Reflect.set(candidate.manifest, "title", "mutated");
      Reflect.set(candidate.plan, "contentSha256", "c".repeat(64));
    };
    const result = await two.initiate(request, candidate);
    expect(result.kind).toBe("reserved");
    expect((await state()).intents[0]).toMatchObject({
      operationId: id(200),
      manifestJson: p2.manifestJson,
    });
  });
  it("pins public fixed inputs and common operation/resource method types", () => {
    type One = ReturnType<typeof createSqlRitualBundlePublisher>;
    type Two = ReturnType<typeof createSqlRitualBundlePublisherV2>;
    expectTypeOf<
      Parameters<typeof createSqlRitualBundlePublisher>[2]
    >().toEqualTypeOf<Parameters<typeof createSqlRitualBundlePublisherV2>[2]>();
    expectTypeOf<RitualBundleManifestV1["assets"][number]>().toEqualTypeOf<
      RitualBundleManifestV2["assets"][number]
    >();
    expectTypeOf<Parameters<One["claim"]>>().toEqualTypeOf<
      Parameters<Two["claim"]>
    >();
    expectTypeOf<ReturnType<One["claim"]>>().toEqualTypeOf<
      ReturnType<Two["claim"]>
    >();
    expectTypeOf<Parameters<One["publish"]>>().toEqualTypeOf<
      Parameters<Two["publish"]>
    >();
    expectTypeOf<ReturnType<One["publish"]>>().toEqualTypeOf<
      ReturnType<Two["publish"]>
    >();
    expectTypeOf<Parameters<One["releaseClaim"]>>().toEqualTypeOf<
      Parameters<Two["releaseClaim"]>
    >();
    expectTypeOf<ReturnType<One["releaseClaim"]>>().toEqualTypeOf<
      ReturnType<Two["releaseClaim"]>
    >();
    expectTypeOf<Parameters<One["initiate"]>[0]>().toEqualTypeOf<
      Parameters<Two["initiate"]>[0]
    >();
    expectTypeOf<Parameters<One["initiate"]>[2]>().toEqualTypeOf<
      Parameters<Two["initiate"]>[2]
    >();
    expectTypeOf<ReturnType<One["initiate"]>>().toEqualTypeOf<
      ReturnType<Two["initiate"]>
    >();
    const pin = (
      a: One,
      b: Two,
      first: PreparedRitualBundle<RitualBundleManifestV1>,
      second: PreparedRitualBundleV2,
      union: PreparedRitualBundle<RitualBundleManifestAnyV>,
    ) => {
      a.initiate(op(1), first);
      b.initiate(op(2), second);
      // @ts-expect-error Fixed profile1 refuses actual prepared2.
      a.initiate(op(1), second);
      // @ts-expect-error Fixed profile2 refuses actual prepared1.
      b.initiate(op(2), first);
      // @ts-expect-error An unresolved output union cannot enter fixed profile2.
      b.initiate(op(2), union);
    };
    expect(pin).toBeTypeOf("function");
  });
});

const crossCases = ([1, 2] as const).flatMap((existing) =>
  (["pending", "active", "completed"] as const).flatMap((mode) =>
    (["existing", "receiver"] as const).map(
      (current) => [existing, mode, current] as const,
    ),
  ),
);
describe("cross-profile stored-operation isolation", () => {
  it.each(crossCases)(
    "refuses existing%s/%s under current %s with the other fixed publisher",
    async (existing, mode, current) => {
      const old: RitualBundlePublicationClaim = await start(existing, mode);
      const receiver = existing === 1 ? 2 : 1,
        target = receiver === 1 ? one : two;
      await select(current === "existing" ? existing : receiver);
      const request = {
        operationId: old.operationId,
        expectedActorId: actorId!,
      };
      const initiate =
        receiver === 1
          ? () => one.initiate(request, p1)
          : () => two.initiate(request, p2);
      const conflict = await refuse("OPERATION_CONFLICT", initiate);
      expect(conflict.some((q) => q.includes('from "rituals"'))).toBe(false);
      const expectedReads = {
        marker: current === "receiver",
        assets: current === "receiver",
      };
      for (const action of [
        () => target.claim(request),
        () => target.publish(old, []),
      ]) {
        const trace = await refuse("UNAVAILABLE", action);
        expect(evidenceReads(trace)).toEqual(expectedReads);
        if (receiver === 2) noArchive(trace);
      }
      if (mode === "active") {
        const trace = await refuse("UNAVAILABLE", () =>
          target.releaseClaim(old),
        );
        expect(evidenceReads(trace)).toEqual(expectedReads);
        if (receiver === 2) noArchive(trace);
      } else {
        const before = await state();
        queries.length = 0;
        locations.mockClear();
        await expect(target.releaseClaim(old)).resolves.toBeUndefined();
        const trace = [...queries];
        expect(trace.some((q) => q.includes('from "rituals"'))).toBe(false);
        expect(evidenceReads(trace)).toEqual({ marker: false, assets: false });
        expect(locations).not.toHaveBeenCalled();
        expect(await state()).toStrictEqual(before);
      }
    },
  );
  it.each([1, 2] as const)(
    "rejects prepared data of the other profile before actor/SQL: receiver%s",
    async (receiver) => {
      await select(receiver);
      const trace = await refuse("INVALID_REQUEST", () =>
        receiver === 1
          ? one.initiate(op(1), p2 as unknown as PreparedRitualBundle)
          : two.initiate(op(2), p1 as unknown as PreparedRitualBundleV2),
      );
      expect(actor).not.toHaveBeenCalled();
      expect(trace).toEqual([]);
    },
  );
  it("checks current read access before wrong-profile decoding or matching-nonce cleanup", async () => {
    const old = await start(1);
    await select(2);
    await db
      .delete(templeMemberships)
      .where(eq(templeMemberships.userId, actorId!));
    for (const action of [
      () =>
        two.claim({ operationId: old.operationId, expectedActorId: actorId! }),
      () => two.publish(old, []),
      () => two.releaseClaim(old),
    ]) {
      const trace = await refuse("FORBIDDEN", action);
      expect(evidenceReads(trace)).toEqual({ marker: false, assets: false });
    }
    const trace = await refuse("OPERATION_CONFLICT", () =>
      two.initiate(
        { operationId: old.operationId, expectedActorId: actorId! },
        p2,
      ),
    );
    expect(trace.some((q) => q.includes('from "rituals"'))).toBe(false);
  });
  it("keeps the current session binding before cross-profile early cleanup", async () => {
    const old = await start(1, "completed");
    actorId = fixture.actors.global;
    const trace = await refuse("ACTOR_CHANGED", () => two.releaseClaim(old));
    expect(trace).toEqual([]);
  });
  it("binds a common claim to the target operation's exact stored nonce/manifest/assets", async () => {
    const first = await start(2),
      preparedB = await prepared2(id(201));
    const requestB = { operationId: id(201), expectedActorId: actorId! };
    await two.initiate(requestB, preparedB);
    const second = await two.claim(requestB);
    if (second.kind !== "claimed") throw new Error("Expected second claim");
    const altered = {
      ...first,
      operationId: second.claim.operationId,
      claimId: second.claim.claimId,
    };
    const publishTrace = await refuse("OPERATION_CONFLICT", () =>
      two.publish(altered, []),
    );
    expect(publishTrace.some((q) => q.includes('from "rituals"'))).toBe(true);
    expect(evidenceReads(publishTrace)).toEqual({ marker: true, assets: true });
    const before = await state();
    queries.length = 0;
    await two.releaseClaim(altered);
    const releaseTrace = [...queries];
    expect(releaseTrace.some((q) => q.includes('from "rituals"'))).toBe(true);
    expect(evidenceReads(releaseTrace)).toEqual({ marker: true, assets: true });
    expect(await state()).toStrictEqual(before);
  });
  it.each([1, 2] as const)(
    "refuses a common claim redirected to the other profile: receiver%s",
    async (receiver) => {
      const existing = receiver === 1 ? 2 : 1;
      const old = await start(existing);
      await select(receiver);
      const publisher = receiver === 1 ? one : two;
      if (receiver === 1) await one.initiate(op(1), p1);
      else await two.initiate(op(2), p2);
      const next = await publisher.claim(op(receiver));
      if (next.kind !== "claimed")
        throw new Error("Expected current profile claim");
      const altered = {
        ...next.claim,
        operationId: old.operationId,
        claimId: old.claimId,
      };
      for (const action of [
        () => publisher.publish(altered, []),
        () => publisher.releaseClaim(altered),
      ]) {
        const trace = await refuse("UNAVAILABLE", action);
        expect(evidenceReads(trace)).toEqual({ marker: true, assets: true });
      }
      const before = await state();
      queries.length = 0;
      await publisher.releaseClaim({ ...altered, claimId: id(999) });
      expect(queries.some((q) => q.includes('from "rituals"'))).toBe(false);
      expect(await state()).toStrictEqual(before);
    },
  );
});

async function archiveParent() {
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: fixture.parent.id,
    claimedRevisionId: fixture.revision.id,
    contentJson: fixture.contentJson,
    contentSha256: hash(fixture.contentJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: new Date(TIME),
  });
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: null })
    .where(eq(rituals.id, fixture.parent.id));
}
describe("profile2 current selection and input-validation boundaries", () => {
  it("publishes an image-free genuine reader2 output without any location callbacks", async () => {
    const raw = readProfile2();
    raw.children = raw.children.filter(
      (node: { type?: string }) => node.type !== "img",
    );
    const contentJson = JSON.stringify(raw);
    await db.insert(ritualCompiledArtifacts).values({
      ...fixture.artifact,
      id: id(1001),
      outputFormatVersion: "2",
      contentJson,
      contentSha256: hash(contentJson),
      compilerVersion: "synthetic-reader2-empty",
    });
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: id(1001) })
      .where(eq(rituals.id, fixture.parent.id));
    const empty = await prepared2(id(300), contentJson, id(1001)),
      request = { operationId: id(300), expectedActorId: actorId! };
    await two.initiate(request, empty);
    const claim = await two.claim(request);
    if (claim.kind !== "claimed") throw new Error("Expected image-free claim");
    expect(claim.claim.assets).toEqual([]);
    await two.publish(claim.claim, []);
    expect(locations).not.toHaveBeenCalled();
    expect((await state()).markers).toHaveLength(1);
  });
  it("does not inspect archives for a null selected pointer, with a real V1 logger control", async () => {
    await archiveParent();
    const legacyTrace = await refuse("STALE", () => one.initiate(op(1), p1));
    expect(
      legacyTrace.some((q) => q.includes('"legacy_ritual_compiled_archives"')),
    ).toBe(true);
    const trace = await refuse("UNAVAILABLE", () => two.initiate(op(2), p2));
    noArchive(trace);
    expect(evidenceReads(trace)).toEqual({ marker: false, assets: false });
  });
  it("keeps an expired pending operation unavailable when current output becomes archive-only", async () => {
    const claim = await start();
    await archiveParent();
    time = TIME + 600;
    for (const action of [
      () => two.initiate(op(2), p2),
      () => two.claim(op(2)),
      () => two.publish(claim, []),
    ]) {
      const trace = await refuse("UNAVAILABLE", action);
      noArchive(trace);
      expect(evidenceReads(trace)).toEqual({ marker: false, assets: false });
    }
  });
  it("keeps completed claim/publish recovery unavailable after switching to archive-only", async () => {
    const claim = await start(2, "completed");
    await archiveParent();
    time = TIME + 600;
    for (const action of [
      () => two.initiate(op(2), p2),
      () => two.claim(op(2)),
      () => two.publish(claim, []),
    ]) {
      const trace = await refuse("UNAVAILABLE", action);
      noArchive(trace);
      expect(evidenceReads(trace)).toEqual({ marker: false, assets: false });
    }
  });
  it("refuses a different currently selected artifact even if reader2 bytes are identical", async () => {
    await start();
    await db.insert(ritualCompiledArtifacts).values({
      ...fixture.artifact,
      id: id(1001),
      outputFormatVersion: "2",
      contentJson: content2,
      contentSha256: hash(content2),
      compilerVersion: "synthetic-reader2-sibling",
    });
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: id(1001) })
      .where(eq(rituals.id, fixture.parent.id));
    const trace = await refuse("STALE", () => two.claim(op(2)));
    expect(evidenceReads(trace)).toEqual({ marker: true, assets: true });
  });
  it.each(["none", "facts", "coverage", "historical"])(
    "validates late plan %s after locations but before inserting rows",
    async (kind) => {
      const changed = planChange((value) => {
        if (kind === "facts")
          Object.assign(value.assets[0], { bytes: value.assets[0].bytes + 1 });
        if (kind === "coverage") Reflect.set(value, "occurrences", []);
        if (kind === "historical") {
          Reflect.set(value, "profile", "magickli-ritual-asset-plan-v4");
          Reflect.set(value, "inventoryProfile", "magickli-jrt-assets-v2");
          Reflect.deleteProperty(value, "privateCatalogSha256");
        }
      });
      if (kind === "none") {
        actor.mockClear();
        locations.mockClear();
        expect((await two.initiate(op(2), { ...p2, plan: changed })).kind).toBe(
          "reserved",
        );
        expect(actor).toHaveBeenCalledTimes(1);
        expect(locations).toHaveBeenCalledTimes(2);
        return;
      }
      const trace = await refuse(
        "INVALID_REQUEST",
        () => two.initiate(op(2), { ...p2, plan: changed }),
        2,
      );
      expect(actor).toHaveBeenCalledTimes(1);
      expect(trace.some((q) => q.startsWith("insert into"))).toBe(false);
    },
  );
  it("refuses a malformed plan hash before actor/SQL/locations", async () => {
    const trace = await refuse("INVALID_REQUEST", () =>
      two.initiate(op(2), {
        ...p2,
        plan: { ...p2.plan, sha256: "c".repeat(64) },
      }),
    );
    expect(actor).not.toHaveBeenCalled();
    expect(trace).toEqual([]);
  });
  it("binds opaque descriptor digests to SQL's domain2 before location acquisition", async () => {
    const descriptor = {
      ...p2.manifest.descriptor,
      descriptorSha256: createRitualRenderDescriptor(parent2(), {
        contentSha256: hash(content2),
      }).descriptorSha256,
    };
    const manifest = { ...p2.manifest, descriptor },
      manifestJson = JSON.stringify(manifest);
    await refuse("STALE", () =>
      two.initiate(op(2), {
        ...p2,
        manifest,
        manifestJson,
        manifestSha256: hash(manifestJson),
      }),
    );
    expect(actor).toHaveBeenCalledTimes(1);
  });
  it.each(["none", "root", "person", "unselected"])(
    "validates the same raw reader2 bytes before actor/SQL: %s",
    async (kind) => {
      const raw = JSON.parse(content2);
      if (kind === "root") raw.unsupported = true;
      if (kind === "person")
        raw.children.find(
          (node: { type: string }) => node.type === "person",
        ).form = "unknown";
      if (kind === "unselected") {
        const task = raw.children.find(
          (node: { children?: { type: string }[] }) =>
            node.children?.some((child) => child.type === "message"),
        );
        task.children
          .find((node: { type: string }) => node.type === "message")
          .message.model.variants[1].value.push({
            type: "markup",
            kind: "standalone",
            name: "person",
            options: {},
          });
      }
      const renderedJson = JSON.stringify(raw),
        contentSha256 = hash(renderedJson);
      const manifest = {
        ...p2.manifest,
        renderedJson,
        descriptor: createRitualRenderDescriptorV2(parent2(), {
          contentSha256,
        }),
      };
      const manifestJson = JSON.stringify(manifest),
        plan = planChange((value) => {
          Reflect.set(value, "contentSha256", contentSha256);
        });
      if (kind === "none") {
        actor.mockClear();
        locations.mockClear();
        const control = await two.initiate(op(2), {
          ...p2,
          manifest,
          manifestJson,
          manifestSha256: hash(manifestJson),
          plan,
        });
        expect(control.kind).toBe("reserved");
        expect(actor).toHaveBeenCalledTimes(1);
        expect(locations).toHaveBeenCalledTimes(2);
        return;
      }
      const trace = await refuse("INVALID_REQUEST", () =>
        two.initiate(op(2), {
          ...p2,
          manifest,
          manifestJson,
          manifestSha256: hash(manifestJson),
          plan,
        }),
      );
      expect(actor).not.toHaveBeenCalled();
      expect(trace).toEqual([]);
    },
  );
});
