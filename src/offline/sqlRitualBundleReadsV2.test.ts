import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { and, asc, eq } from "drizzle-orm";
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
  ritualBundleAssets as assets,
  ritualBundles as bundles,
  ritualBundlePublicationIntents as intents,
} from "../db/schema/ritualBundles";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  rituals,
} from "../db/schema/rituals";
import { readProfile2 } from "./fixtures/ritualReadV2";
import type { PreparedRitualBundleV2 } from "./prepareRitualBundle";
import type { R2RitualBundleStorage } from "./r2RitualBundleStorage";
import {
  bundleTextSha256,
  ritualBundleRequestHash,
} from "./ritualBundlePublication";
import { createRitualPublicationPlanBuilderV2 } from "./ritualPublicationPlan";
import {
  createSqlRitualBundlePublisher,
  createSqlRitualBundlePublisherV2,
} from "./sqlRitualBundlePublications";
import {
  createSqlRitualBundleReader,
  createSqlRitualBundleReaderV2,
  type SqlRitualBundleAsset,
  type SqlRitualBundleAssetV2,
  type SqlRitualBundleManifest,
  type SqlRitualBundleManifestV2,
} from "./sqlRitualBundleReads";
import { createSqlRitualPublicationSelectionReaderV2 } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
const id = (n: number) =>
  `019af00b-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T13:00:00.000Z"),
  POLICY = "synthetic-reader-v2";
// This owns actual SQL semantics, not native locking/isolation or provider I/O.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const queries: string[] = [];
const db = drizzle(h.client, {
  schema: bundleSchema,
  logger: {
    logQuery(query) {
      queries.push(query);
    },
  },
});
let fixture: RitualBundleFixture;
let files: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
let prepared: PreparedRitualBundleV2[] = [];
let serial: number, current: Records, legacy: Records;
type Records = {
  intent: typeof intents.$inferSelect;
  rows: (typeof assets.$inferSelect)[];
  marker: typeof bundles.$inferSelect;
};
beforeAll(async () => {
  files = await createPublicationPlanFixture();
});
beforeEach(async () => {
  await clearRitualBundleFixture(db);
  let seed = 0;
  fixture = await seedRitualBundleFixture(db, {
    images: false,
    generateId: () => id(++seed),
  });
  serial = 100;
  // A1 has genuine V1 completion at a NEWER timestamp. A2 will be current with
  // genuine V2 evidence at an older timestamp; no V1 descriptor is made over A2.
  const old = createSqlRitualBundlePublisher(
    db,
    async () => fixture.actors.creator,
    publisherOptions(TIME + 100),
  );
  const operation = {
    operationId: id(2000),
    expectedActorId: fixture.actors.creator,
  };
  await old.initiate(operation, fixture.prepared);
  const claimed = await old.claim(operation);
  if (claimed.kind !== "claimed")
    throw new Error("Expected synthetic V1 claim");
  await old.publish(
    claimed.claim,
    bundleStorageReceipts(claimed.claim, TIME + 100),
  );
  legacy = await records(fixture.prepared.manifest.bundleId);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network acquisition");
    }),
  );
  current = await publish2(true);
  queries.length = 0;
});
afterEach(() => {
  for (const p of prepared.splice(0)) p.dispose();
  fixture.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await files.dispose();
  await h.close();
});
function publisherOptions(time: number) {
  return {
    publicationPolicyId: POLICY,
    now: () => time,
    intentDurationMs: 60000,
    claimDurationMs: 10000,
    locations: ({
      bundleId,
      asset,
    }: {
      bundleId: string;
      asset: { key: string };
    }) => ({
      storageProvider: "synthetic-private",
      bucket: "synthetic-reader-private",
      objectKey: `synthetic/${bundleId}/${asset.key}`,
    }),
  };
}
async function records(bundleId: string): Promise<Records> {
  const [intent] = await db
    .select()
    .from(intents)
    .where(eq(intents.bundleId, bundleId));
  const rows = await db
    .select()
    .from(assets)
    .where(eq(assets.bundleId, bundleId))
    .orderBy(asc(assets.assetIndex));
  const [marker] = await db
    .select()
    .from(bundles)
    .where(eq(bundles.bundleId, bundleId));
  return { intent, rows, marker };
}
async function publish2(withImages: boolean, index = 0) {
  const body = readProfile2();
  body.children.splice(
    body.children.length - 1,
    1,
    ...(withImages
      ? [
          { type: "img", src: files.alias + "#png" },
          { type: "img", src: "/pics/candidate-hexagram.svg#svg" },
        ]
      : []),
  );
  const contentJson = JSON.stringify(body),
    artifactId = id(1000 + index);
  await db.insert(ritualCompiledArtifacts).values({
    ...fixture.artifact,
    id: artifactId,
    compilerVersion: "synthetic-reader-output2",
    outputFormatVersion: "2",
    contentJson,
    contentSha256: bundleTextSha256(contentJson),
  });
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: artifactId })
    .where(eq(rituals.id, fixture.parent.id));
  const selection = await createSqlRitualPublicationSelectionReaderV2(
    db,
    async () => fixture.actors.creator,
  )({
    expectedActorId: fixture.actors.creator,
    ritualId: fixture.parent.id,
    expectedRevisionId: fixture.revision.id,
    expectedVersion: fixture.parent.version,
  });
  const operation = {
    operationId: id(2100 + index),
    expectedActorId: fixture.actors.creator,
  };
  const value = await createRitualPublicationPlanBuilderV2({
    publicDirectory: files.publicDirectory,
    environment: {},
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unexpected private acquisition");
    },
    loadLegacySources: async () => {
      throw new Error("Unexpected legacy acquisition");
    },
  })({ selection, operationId: operation.operationId });
  prepared.push(value);
  const publisher = createSqlRitualBundlePublisherV2(
    db,
    async () => fixture.actors.creator,
    publisherOptions(TIME),
  );
  await publisher.initiate(operation, value);
  const claimed = await publisher.claim(operation);
  if (claimed.kind !== "claimed")
    throw new Error("Expected synthetic V2 claim");
  // Controlled verifier receipts prove persisted reader interoperability; the
  // preceding service/adapter slice separately proves actual PNG/SVG transport.
  await publisher.publish(
    claimed.claim,
    bundleStorageReceipts(claimed.claim, TIME),
  );
  return records(value.manifest.bundleId);
}
const input = (actor = fixture.actors.creator) => ({
  expectedActorId: actor,
  ritualId: fixture.parent.id,
});
const assetInput = (value = current, index = 0) => ({
  ...input(),
  bundleId: value.intent.bundleId,
  assetKey: value.rows[index].key,
});
const reader = (
  actor: string | null = fixture.actors.creator,
  policies: readonly string[] = [POLICY],
) =>
  createSqlRitualBundleReaderV2(db, async () => actor, {
    acceptedPublicationPolicyIds: policies,
  });
const reader1 = () =>
  createSqlRitualBundleReader(db, async () => fixture.actors.creator, {
    acceptedPublicationPolicyIds: [POLICY],
  });
async function insert(value: Records) {
  await db.insert(intents).values(value.intent);
  if (value.rows.length) await db.insert(assets).values(value.rows);
  await db.insert(bundles).values(value.marker);
}
function fresh(value = current, offset = 1, policy = POLICY): Records {
  const next = structuredClone(value),
    n = ++serial;
  next.intent.operationId = id(3000 + n);
  next.intent.bundleId = id(4000 + n);
  next.intent.claimId = id(5000 + n);
  next.intent.publicationPolicyId = policy;
  next.intent.completedAt = new Date(TIME + offset);
  const manifest = JSON.parse(next.intent.manifestJson);
  manifest.bundleId = next.intent.bundleId;
  next.intent.manifestJson = JSON.stringify(manifest);
  next.intent.manifestSha256 = bundleTextSha256(next.intent.manifestJson);
  next.intent.requestHash = ritualBundleRequestHash(next.intent);
  next.marker = {
    ...next.marker,
    operationId: next.intent.operationId,
    bundleId: next.intent.bundleId,
    publishedAt: next.intent.completedAt,
  };
  for (const row of next.rows) {
    row.operationId = next.intent.operationId;
    row.bundleId = next.intent.bundleId;
    row.objectKey = `synthetic/${row.bundleId}/${row.key}`;
    rehashReceipt(row, {
      operationId: row.operationId,
      bundleId: row.bundleId,
      claimId: next.intent.claimId,
      objectKey: row.objectKey,
    });
  }
  return next;
}
function rehashReceipt(
  row: Records["rows"][number],
  change: Record<string, unknown>,
) {
  row.receiptJson = JSON.stringify({
    ...JSON.parse(row.receiptJson!),
    ...change,
  });
  row.receiptSha256 = bundleTextSha256(row.receiptJson);
}
const expectedManifest = (value = current) => ({
  manifestJson: value.intent.manifestJson,
  manifestSha256: value.intent.manifestSha256,
  manifest: JSON.parse(value.intent.manifestJson),
});
const expectedAsset = (value = current, index = 0) => {
  const row = value.rows[index];
  return {
    expectedActorId: fixture.actors.creator,
    operationId: value.intent.operationId,
    ritualId: value.intent.ritualId,
    bundleId: value.intent.bundleId,
    assetKey: row.key,
    manifestSha256: value.intent.manifestSha256,
    descriptor: JSON.parse(value.intent.manifestJson).descriptor,
    publicationPolicyId: value.intent.publicationPolicyId,
    sha256: row.sha256,
    mime: row.mime,
    byteSize: row.byteSize,
    location: {
      provider: row.storageProvider,
      bucket: row.bucket,
      objectKey: row.objectKey,
    },
    receiptSha256: row.receiptSha256,
  };
};
const from = () =>
  queries.map((q) => q.match(/\bfrom "([^"]+)"/i)?.[1]).filter(Boolean);

it("reads exact genuine publisher2 PNG/SVG evidence and owned private-free projections", async () => {
  expect(await reader().getManifest(input())).toStrictEqual(expectedManifest());
  for (let i = 0; i < current.rows.length; i++)
    expect(await reader().getAsset(assetInput(current, i))).toStrictEqual(
      expectedAsset(current, i),
    );
  expect(current.rows.map((row) => row.mime)).toEqual([
    "image/png",
    "image/svg+xml",
  ]);
  expect((await reader().getManifest(input()))!.manifest.title).toBe(
    fixture.parent.title,
  );
  const asset = (await reader().getAsset(assetInput()))!;
  asset.location.objectKey = "changed";
  asset.descriptor.contentSha256 = "changed";
  expect(await reader().getAsset(assetInput())).toStrictEqual(expectedAsset());
  const manifest = (await reader().getManifest(input()))!;
  expect(Object.keys(manifest)).toEqual([
    "manifestJson",
    "manifestSha256",
    "manifest",
  ]);
  for (const key of [
    "planJson",
    "objectKey",
    "claimId",
    "receiptJson",
    "sourceSha256",
  ])
    expect(JSON.stringify(manifest)).not.toContain(`"${key}"`);
});
it("reads an exact image-free publication and refuses an absent asset", async () => {
  current = await publish2(false, 1);
  expect(await reader().getManifest(input())).toStrictEqual(expectedManifest());
  expect(current.rows).toEqual([]);
  expect(
    await reader().getAsset({
      ...input(),
      bundleId: current.intent.bundleId,
      assetKey: id(9000),
    }),
  ).toBeNull();
});
it("does not let a newer genuine V1 domain shadow current2 and refuses its explicit bundle", async () => {
  expect(legacy.marker.publishedAt.getTime()).toBeGreaterThan(
    current.marker.publishedAt.getTime(),
  );
  expect(await reader().getManifest(input())).toStrictEqual(expectedManifest());
  expect(
    await reader().getManifest({
      ...input(),
      bundleId: legacy.intent.bundleId,
    }),
  ).toBeNull();
  expect(await reader1().getManifest(input())).toBeNull();
});
it("does not let a newer V2 domain shadow current1 after switching to A1", async () => {
  const newer = fresh(current, 200);
  await insert(newer);
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: fixture.artifact.id })
    .where(eq(rituals.id, fixture.parent.id));
  expect(await reader1().getManifest(input())).toStrictEqual(
    expectedManifest(legacy),
  );
  expect(
    await reader1().getManifest({
      ...input(),
      bundleId: newer.intent.bundleId,
    }),
  ).toBeNull();
  expect(await reader().getManifest(input())).toBeNull();
});
it.each(["null", "mismatch"])(
  "refuses %s session before any SQL",
  async (kind) => {
    expect(
      await reader(
        kind === "null" ? null : fixture.actors.outsider,
      ).getManifest(input()),
    ).toBeNull();
    expect(queries).toEqual([]);
  },
);
it("refuses absent READ before querying selected output or publication", async () => {
  expect(
    await reader(fixture.actors.outsider).getManifest(
      input(fixture.actors.outsider),
    ),
  ).toBeNull();
  expect(from()).not.toContain("ritual_compiled_artifacts");
  expect(from()).not.toContain("ritual_bundles");
});
it("preserves grade zero and rejects a raised minimum grade", async () => {
  const r = reader(fixture.actors.gradeZero),
    request = input(fixture.actors.gradeZero);
  expect(await r.getManifest(request)).toStrictEqual(expectedManifest());
  await db
    .update(rituals)
    .set({ minGrade: 1 })
    .where(eq(rituals.id, fixture.parent.id));
  expect(await r.getManifest(request)).toBeNull();
});
it("reloads temple membership after revocation on the same reader instance", async () => {
  const r = reader();
  expect(await r.getManifest(input())).not.toBeNull();
  await db
    .delete(templeMemberships)
    .where(eq(templeMemberships.userId, fixture.actors.creator));
  expect(await r.getManifest(input())).toBeNull();
  expect(await r.getAsset(assetInput())).toBeNull();
});
it("rejects a title-only change with version and both pointers unchanged", async () => {
  await db
    .update(rituals)
    .set({ title: "Synthetic changed title only" })
    .where(eq(rituals.id, fixture.parent.id));
  expect(await reader().getManifest(input())).toBeNull();
  expect(await reader().getAsset(assetInput())).toBeNull();
});
it("rejects a different current2 artifact with identical output", async () => {
  const [artifact] = await db
    .select()
    .from(ritualCompiledArtifacts)
    .where(eq(ritualCompiledArtifacts.id, id(1000)));
  await db
    .insert(ritualCompiledArtifacts)
    .values({ ...artifact, id: id(1001) });
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: id(1001) })
    .where(eq(rituals.id, fixture.parent.id));
  expect(await reader().getManifest(input())).toBeNull();
});
it.each(["artifact", "both"])(
  "refuses null %s pointers without querying an available archive",
  async (kind) => {
    await db.insert(legacyRitualCompiledArchives).values({
      ritualId: fixture.parent.id,
      claimedRevisionId: fixture.revision.id,
      contentJson: fixture.contentJson,
      contentSha256: bundleTextSha256(fixture.contentJson),
      serializationVersion: "json-stringify-utf8-v1",
      importedAt: new Date(TIME),
    });
    await db
      .update(rituals)
      .set({
        currentCompiledArtifactId: null,
        ...(kind === "both" ? { currentRevisionId: null } : {}),
      })
      .where(eq(rituals.id, fixture.parent.id));
    queries.length = 0;
    expect(await reader().getManifest(input())).toBeNull();
    expect(from()).not.toContain("legacy_ritual_compiled_archives");
    expect(from()).not.toContain("ritual_bundles");
  },
);
it("snapshots policies and ignores a newer valid unaccepted-policy row", async () => {
  const policies = [POLICY],
    r = reader(fixture.actors.creator, policies);
  const newer = fresh(current, 200, "synthetic-unaccepted-policy");
  await insert(newer);
  policies.splice(0, 1, newer.intent.publicationPolicyId);
  expect(await r.getManifest(input())).toStrictEqual(expectedManifest());
  expect(
    await r.getManifest({ ...input(), bundleId: newer.intent.bundleId }),
  ).toBeNull();
  expect(
    await reader(fixture.actors.creator, [
      newer.intent.publicationPolicyId,
    ]).getManifest(input()),
  ).toStrictEqual(expectedManifest(newer));
  expect(
    await reader(fixture.actors.creator, []).getManifest(input()),
  ).toBeNull();
  expect(() => reader(fixture.actors.creator, ["INVALID POLICY"])).toThrow(
    RangeError,
  );
});
it.each([false, true])(
  "selects newest publication and timestamp ties with reverse insertion=%s",
  async (reverse) => {
    await db
      .delete(bundles)
      .where(eq(bundles.bundleId, current.intent.bundleId));
    const older = fresh(current, 1),
      newer = fresh(current, 2);
    for (const value of reverse ? [newer, older] : [older, newer])
      await insert(value);
    expect(await reader().getManifest(input())).toStrictEqual(
      expectedManifest(newer),
    );
    expect(
      await reader().getManifest({
        ...input(),
        bundleId: older.intent.bundleId,
      }),
    ).toStrictEqual(expectedManifest(older));
    await db
      .delete(bundles)
      .where(
        and(
          eq(bundles.ritualId, fixture.parent.id),
          eq(bundles.currentRevisionId, fixture.revision.id),
        ),
      );
    // Intents persist after marker deletion; use fresh operations for the tie.
    const a = fresh(current, 3),
      b = fresh(current, 3);
    for (const value of reverse ? [b, a] : [a, b]) await insert(value);
    const expected = [a, b].sort((x, y) =>
      y.intent.bundleId.localeCompare(x.intent.bundleId),
    )[0];
    expect(await reader().getManifest(input())).toStrictEqual(
      expectedManifest(expected),
    );
  },
);
it("fails closed on corrupt newest receipts while explicit older evidence stays readable", async () => {
  const newer = fresh(current, 200);
  for (const row of newer.rows)
    Object.assign(row, {
      receiptJson: null,
      receiptSha256: null,
      verifiedAt: null,
    });
  await insert(newer);
  expect(await reader().getManifest(input())).toBeNull();
  expect(
    await reader().getManifest({
      ...input(),
      bundleId: current.intent.bundleId,
    }),
  ).toStrictEqual(expectedManifest());
});
it("rejects a schema-possible marker/completion timestamp mismatch", async () => {
  await db
    .update(bundles)
    .set({ publishedAt: new Date(TIME + 1) })
    .where(eq(bundles.bundleId, current.intent.bundleId));
  expect(await reader().getManifest(input())).toBeNull();
  expect(await reader().getAsset(assetInput())).toBeNull();
});
it("requires every sibling asset even for a single intact lookup", async () => {
  await db
    .delete(assets)
    .where(
      and(
        eq(assets.bundleId, current.intent.bundleId),
        eq(assets.key, current.rows[1].key),
      ),
    );
  expect(await reader().getManifest(input())).toBeNull();
  expect(await reader().getAsset(assetInput())).toBeNull();
});
it("preserves opaque BOM locations in the strict profile2 projection", async () => {
  const next = fresh(current, 200),
    row = next.rows[0];
  row.storageProvider = "\uFEFFsynthetic-private";
  row.bucket = "\uFEFF synthetic-private";
  row.objectKey = "\uFEFF synthetic/e\u0301 é 🌍\r\n";
  rehashReceipt(row, {
    storageProvider: row.storageProvider,
    bucket: row.bucket,
    objectKey: row.objectKey,
  });
  await insert(next);
  expect(await reader().getAsset(assetInput(next))).toStrictEqual(
    expectedAsset(next),
  );
});
it("uses one read-only repeatable-read snapshot and no source/archive/write query", async () => {
  const transaction = vi.spyOn(db, "transaction");
  expect(await reader().getManifest(input())).not.toBeNull();
  expect(transaction).toHaveBeenCalledOnce();
  expect(transaction.mock.calls[0][1]).toStrictEqual({
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
  expect(
    queries.some((query) => /\b(insert|update|delete)\b/i.test(query)),
  ).toBe(false);
  expect(from()).not.toContain("legacy_ritual_compiled_archives");
  expect(
    queries.some((query) => query.includes('"ritual_revisions"."source"')),
  ).toBe(false);
});

function compileControls(
  one: SqlRitualBundleAsset,
  two: SqlRitualBundleAssetV2,
  manifest1: SqlRitualBundleManifest,
  manifest2: SqlRitualBundleManifestV2,
) {
  // Storage deliberately accepts either complete lookup in this follow-on step.
  const storage: Parameters<R2RitualBundleStorage["readAsset"]>[0] = two;
  const legacyStorage: Parameters<R2RitualBundleStorage["readAsset"]>[0] = one;
  // @ts-expect-error The two descriptor literals are disjoint.
  const bad1: SqlRitualBundleAsset = two;
  // @ts-expect-error The reverse descriptor substitution is also invalid.
  const bad2: SqlRitualBundleAssetV2 = one;
  // @ts-expect-error Manifest2 must not enter reader1's result.
  const badManifest1: SqlRitualBundleManifest = manifest2;
  // @ts-expect-error Manifest1 must not enter reader2's result.
  const badManifest2: SqlRitualBundleManifestV2 = manifest1;
  void [storage, legacyStorage, bad1, bad2, badManifest1, badManifest2];
}
void compileControls;
it("pins concrete non-any reader2 results with explicit storage union acceptance", () => {
  expectTypeOf<
    Awaited<
      ReturnType<
        ReturnType<typeof createSqlRitualBundleReaderV2>["getManifest"]
      >
    >
  >().toEqualTypeOf<SqlRitualBundleManifestV2 | null>();
  expectTypeOf<
    Awaited<
      ReturnType<ReturnType<typeof createSqlRitualBundleReaderV2>["getAsset"]>
    >
  >().toEqualTypeOf<SqlRitualBundleAssetV2 | null>();
  expectTypeOf<
    SqlRitualBundleManifestV2["manifest"]["version"]
  >().toEqualTypeOf<2>();
  expectTypeOf<
    SqlRitualBundleAssetV2["descriptor"]["outputFormatVersion"]
  >().toEqualTypeOf<"2">();
  expectTypeOf<
    ReturnType<typeof createSqlRitualBundleReaderV2>
  >().not.toBeAny();
  expectTypeOf<SqlRitualBundleAssetV2["descriptor"]>().not.toBeAny();
});
