import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq, getTableColumns, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createRitualBundleEvidenceFixture,
  EVIDENCE_TIME,
  ritualBundleEvidenceRecords,
} from "../../tests/ritualBundleEvidence";
import {
  bundleSchema,
  clearRitualBundleFixture,
  ritualBundleFixtureRecords,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import { ritualRevisions } from "../db/schema/rituals";
import {
  bundleTextSha256 as hash,
  ritualBundleRequestHash,
} from "./ritualBundlePublication";
import { decodeRitualBundleRecordsV2 } from "./ritualBundleRecords";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import { createSqlRitualBundlePublisher } from "./sqlRitualBundlePublications";
import { createSqlRitualBundleReader } from "./sqlRitualBundleReads";
import { createSqlRitualCatalogReader } from "./sqlRitualCatalog";

vi.mock("server-only", () => ({}));
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const { db, client } = h;
afterAll(() => h.close());
let old: Awaited<ReturnType<typeof seedRitualBundleFixture>>;
let next: Awaited<ReturnType<typeof createRitualBundleEvidenceFixture>>;
let saved1: ReturnType<typeof ritualBundleFixtureRecords>;
let saved2: ReturnType<typeof ritualBundleEvidenceRecords>;
type Records = ReturnType<typeof ritualBundleEvidenceRecords>;
beforeEach(async () => {
  await clearRitualBundleFixture(db);
  old = await seedRitualBundleFixture(db, { scope: "temple" });
  saved1 = ritualBundleFixtureRecords(old, {
    completed: true,
    nowMs: EVIDENCE_TIME,
  });
  await insert(saved1);
  next = await createRitualBundleEvidenceFixture({
    version: 2,
    offset: 100,
    ritualId: old.parent.id,
  });
  next.actorId = old.actors.creator;
  saved2 = ritualBundleEvidenceRecords(next);
  saved2.intent.publicationPolicyId = saved1.intent.publicationPolicyId;
  saved2.intent.requestHash = ritualBundleRequestHash(saved2.intent);
});
afterEach(() => {
  vi.restoreAllMocks();
  next?.dispose();
  old?.dispose();
});
async function insert(value: Records) {
  await db.insert(ritualBundlePublicationIntents).values(value.intent);
  if (value.rows.length) await db.insert(ritualBundleAssets).values(value.rows);
  if (value.marker) await db.insert(ritualBundles).values(value.marker);
}
function manifest(
  change: (value: {
    version: unknown;
    descriptor: Record<string, unknown>;
  }) => void,
) {
  const value = JSON.parse(saved2.intent.manifestJson);
  change(value);
  saved2.intent.manifestJson = JSON.stringify(value);
  saved2.intent.manifestSha256 = hash(saved2.intent.manifestJson);
  saved2.intent.requestHash = ritualBundleRequestHash(saved2.intent);
}
async function rejectsConstraint(work: Promise<unknown>, name: string) {
  let failure: unknown;
  try {
    await work;
  } catch (error) {
    failure = error;
  }
  expect(failure, "expected an actual PostgreSQL CHECK failure").toBeDefined();
  while (
    failure &&
    typeof failure === "object" &&
    "cause" in failure &&
    failure.cause
  )
    failure = failure.cause;
  expect(failure).toMatchObject({ code: "23514", constraint: name });
}

it("fresh TS-schema harness materializes the new CHECK and admits V2", async () => {
  const result = await client.query<{ definition: string }>(
    `select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='ritual_bundle_publication_intents'::regclass and conname='ritual_bundle_intents_manifest'`,
  );
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].definition).toContain(
    "current_compiled_artifact_id IS NOT NULL",
  );
  expect(result.rows[0].definition).toContain("magickli-ritual-asset-plan-v5");
  await insert(saved2);
  const [row] = await db
    .select()
    .from(ritualBundlePublicationIntents)
    .where(
      eq(ritualBundlePublicationIntents.operationId, saved2.intent.operationId),
    );
  expect(row.manifestJson).toBe(saved2.intent.manifestJson);
  expect(row.manifestSha256).toBe(saved2.intent.manifestSha256);
});
it.each([
  "cross1-2",
  "cross2-1",
  "unknown",
  "numeric-descriptor",
  "string-version",
  "null-artifact",
  "historical",
])("rejects unsupported V2 CHECK combinations: %s", async (kind) => {
  if (kind === "cross1-2")
    manifest((value) => {
      value.version = 1;
    });
  if (kind === "cross2-1")
    manifest((value) => {
      value.descriptor.outputFormatVersion = "1";
    });
  if (kind === "unknown")
    manifest((value) => {
      value.version = 3;
      value.descriptor.outputFormatVersion = "3";
    });
  if (kind === "numeric-descriptor")
    manifest((value) => {
      value.descriptor.outputFormatVersion = 2;
    });
  if (kind === "string-version")
    manifest((value) => {
      value.version = "2";
    });
  if (kind === "null-artifact") saved2.intent.currentCompiledArtifactId = null;
  if (kind === "historical") {
    const plan = JSON.parse(saved2.intent.planJson);
    plan.profile = "magickli-ritual-asset-plan-v4";
    plan.inventoryProfile = "magickli-jrt-assets-v2";
    delete plan.privateCatalogSha256;
    saved2.intent.planJson = JSON.stringify(plan);
    saved2.intent.planSha256 = hash(saved2.intent.planJson);
    saved2.intent.requestHash = ritualBundleRequestHash(saved2.intent);
  }
  await rejectsConstraint(
    db.insert(ritualBundlePublicationIntents).values(saved2.intent),
    "ritual_bundle_intents_manifest",
  );
});
it("retains the independent exact manifest hash constraint", async () => {
  saved2.intent.manifestSha256 = "a".repeat(64);
  await rejectsConstraint(
    db.insert(ritualBundlePublicationIntents).values(saved2.intent),
    "ritual_bundle_intents_manifest_hash",
  );
});
it("retains legacy null-artifact and text-projection CHECK acceptance", async () => {
  const archive = await createRitualBundleEvidenceFixture({
    artifact: false,
    offset: 200,
    ritualId: old.parent.id,
  });
  try {
    archive.actorId = old.actors.creator;
    const saved = ritualBundleEvidenceRecords(archive);
    const value = JSON.parse(saved.intent.manifestJson);
    value.version = "1";
    value.descriptor.outputFormatVersion = 1;
    saved.intent.manifestJson = JSON.stringify(value);
    saved.intent.manifestSha256 = hash(saved.intent.manifestJson);
    saved.intent.requestHash = ritualBundleRequestHash(saved.intent);
    await insert(saved);
    expect(
      (
        await db
          .select()
          .from(ritualBundlePublicationIntents)
          .where(
            eq(
              ritualBundlePublicationIntents.operationId,
              saved.intent.operationId,
            ),
          )
      )[0].currentCompiledArtifactId,
    ).toBeNull();
    // The strict application parser still rejects those legacy type quirks.
  } finally {
    archive.dispose();
  }
});
it("a valid historical V2 bundle coexists with old reader/catalog selection", async () => {
  const actor = async () => old.actors.creator,
    policies = [saved1.intent.publicationPolicyId];
  const reader = createSqlRitualBundleReader(db, actor, {
    acceptedPublicationPolicyIds: policies,
  });
  const catalog = createSqlRitualCatalogReader(db, actor, {
    acceptedPublicationPolicyIds: policies,
    deliveryAvailable: true,
  });
  const request = {
    expectedActorId: old.actors.creator,
    ritualId: old.parent.id,
  };
  const before = await reader.getManifest(request),
    listed = await catalog();
  expect(before?.manifestJson).toBe(saved1.intent.manifestJson);
  expect(
    Array.isArray(listed) && listed.some((row) => row.id === old.parent.id),
  ).toBe(true);
  saved2 = ritualBundleEvidenceRecords(next, true);
  saved2.intent.publicationPolicyId = saved1.intent.publicationPolicyId;
  saved2.intent.requestHash = ritualBundleRequestHash(saved2.intent);
  // Historical selection tokens are evidence, not artifact foreign keys. The
  // completed marker's revision must nevertheless belong to this ritual.
  const [revision] = await db
    .select({
      ...getTableColumns(ritualRevisions),
      source: sql<string>`to_json(${ritualRevisions.source})`,
    })
    .from(ritualRevisions)
    .where(eq(ritualRevisions.id, old.parent.currentRevisionId!));
  await db
    .insert(ritualRevisions)
    .values({ ...revision, id: next.parent.currentRevisionId });
  expect(saved2.marker!.publishedAt.getTime()).toBeGreaterThan(
    saved1.marker!.publishedAt.getTime(),
  );
  expect(
    await decodeRitualBundleRecordsV2(
      saved2.intent,
      saved2.rows,
      saved2.marker,
    ),
  ).not.toBeNull();
  await insert(saved2);
  expect((await reader.getManifest(request))?.manifestJson).toBe(
    before?.manifestJson,
  );
  expect(await catalog()).toEqual(listed);
  expect(
    await reader.getManifest({ ...request, bundleId: saved2.intent.bundleId }),
  ).toBeNull();
});
it("an old publisher refuses a V2 pending operation without mutating it", async () => {
  await insert(saved2);
  const locations = vi.fn(() => {
    throw Error("forbidden storage reservation");
  });
  const publisher = createSqlRitualBundlePublisher(
    db,
    async () => old.actors.creator,
    {
      publicationPolicyId: saved1.intent.publicationPolicyId,
      locations,
      now: () => EVIDENCE_TIME + 120_001,
    },
  );
  // First prove this actor, policy and current selection are usable.
  await expect(
    publisher.claim({
      operationId: saved1.intent.operationId,
      expectedActorId: old.actors.creator,
    }),
  ).resolves.toMatchObject({ kind: "completed" });
  const state = async () => ({
    intents: await db
      .select()
      .from(ritualBundlePublicationIntents)
      .orderBy(ritualBundlePublicationIntents.operationId),
    assets: await db
      .select()
      .from(ritualBundleAssets)
      .orderBy(ritualBundleAssets.operationId, ritualBundleAssets.assetIndex),
    markers: await db
      .select()
      .from(ritualBundles)
      .orderBy(ritualBundles.operationId),
  });
  const before = await state();
  let failure: unknown;
  try {
    await publisher.claim({
      operationId: saved2.intent.operationId,
      expectedActorId: old.actors.creator,
    });
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeDefined();
  expect(failure).toMatchObject({ code: "UNAVAILABLE" });
  expect(await state()).toEqual(before);
  expect(locations).not.toHaveBeenCalled();
});
it("the reader digest guard excludes a same-selection SQL-admissible V2 corruption probe", async () => {
  const reader = createSqlRitualBundleReader(
    db,
    async () => old.actors.creator,
    { acceptedPublicationPolicyIds: [saved1.intent.publicationPolicyId] },
  );
  const request = {
    expectedActorId: old.actors.creator,
    ritualId: old.parent.id,
  };
  const before = await reader.getManifest(request);
  expect(before?.manifestJson).toBe(saved1.intent.manifestJson);
  expect(old.parent.currentCompiledArtifactId).not.toBeNull();
  const descriptor = createRitualRenderDescriptorV2(
    {
      ...old.parent,
      currentRevisionId: old.parent.currentRevisionId!,
      currentCompiledArtifactId: old.parent.currentCompiledArtifactId!,
    },
    { contentSha256: saved1.intent.contentSha256 },
  );
  expect(descriptor.descriptorSha256).not.toBe(saved1.intent.descriptorSha256);
  saved2 = ritualBundleEvidenceRecords(next, true);
  Object.assign(saved2.intent, {
    currentRevisionId: old.parent.currentRevisionId,
    currentCompiledArtifactId: old.parent.currentCompiledArtifactId,
    parentVersion: old.parent.version,
    contentSha256: saved1.intent.contentSha256,
    descriptorSha256: descriptor.descriptorSha256,
    publicationPolicyId: saved1.intent.publicationPolicyId,
  });
  const body = JSON.parse(saved2.intent.manifestJson);
  body.descriptor = descriptor;
  saved2.intent.manifestJson = JSON.stringify(body);
  saved2.intent.manifestSha256 = hash(saved2.intent.manifestJson);
  const plan = JSON.parse(saved2.intent.planJson);
  plan.contentSha256 = saved1.intent.contentSha256;
  saved2.intent.planJson = JSON.stringify(plan);
  saved2.intent.planSha256 = hash(saved2.intent.planJson);
  saved2.intent.requestHash = ritualBundleRequestHash(saved2.intent);
  saved2.marker!.currentRevisionId = old.parent.currentRevisionId!;
  // Deliberately not publishable: the V2 body does not hash to selected V1
  // content. SQL admits it, so the reader digest guard must exclude it before
  // choosing this newer row, whose decode would then fail closed.
  expect(
    await decodeRitualBundleRecordsV2(
      saved2.intent,
      saved2.rows,
      saved2.marker,
    ),
  ).toBeNull();
  await insert(saved2);
  expect((await reader.getManifest(request))?.manifestJson).toBe(
    before?.manifestJson,
  );
  expect(
    await reader.getManifest({ ...request, bundleId: saved2.intent.bundleId }),
  ).toBeNull();
});
