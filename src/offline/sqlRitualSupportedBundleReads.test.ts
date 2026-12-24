import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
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
  bundleStorageReceipts,
  clearRitualBundleFixture,
  prepareRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import { createPublicationPlanFixture } from "../../tests/ritualPublicationPlanFixtures";
import { userGroupGrants } from "../db/schema/memberships";
import { ritualBundleAssets, ritualBundles } from "../db/schema/ritualBundles";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  rituals,
} from "../db/schema/rituals";
import { readProfile2 } from "./fixtures/ritualReadV2";
import type {
  PreparedRitualBundle,
  PreparedRitualBundleV2,
} from "./prepareRitualBundle";

type PreparedRitualBundleAnyV = PreparedRitualBundle | PreparedRitualBundleV2;

import { bundleTextSha256 } from "./ritualBundlePublication";
import { createRitualPublicationPlanBuilderV2 } from "./ritualPublicationPlan";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import {
  createSqlRitualBundlePublisher,
  createSqlRitualBundlePublisherV2,
} from "./sqlRitualBundlePublications";
import {
  createSqlRitualBundleReader,
  createSqlRitualBundleReaderV2,
  createSqlRitualSupportedBundleReader,
} from "./sqlRitualBundleReads";
import { createSqlRitualPublicationSelectionReaderV2 } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
// Actual queries/constraints on one owned engine; no native isolation claim.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
type Trace = { query: string; params: unknown[] };
const trace: Trace[] = [];
const db = drizzle(h.client, {
  schema: bundleSchema,
  logger: {
    logQuery(query, params) {
      trace.push({ query, params: structuredClone(params) });
    },
  },
});
const id = (n: number) =>
  `019af00e-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T15:00:00.000Z"),
  POLICY = "synthetic-supported-read";
let f: RitualBundleFixture;
let files: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
let two: Awaited<
  ReturnType<ReturnType<typeof createRitualPublicationPlanBuilderV2>>
>;
const prepared: PreparedRitualBundleAnyV[] = [];
beforeAll(async () => {
  files = await createPublicationPlanFixture();
});
beforeEach(async () => {
  await clearRitualBundleFixture(db);
  let serial = 0;
  f = await seedRitualBundleFixture(db, {
    scope: "group",
    generateId: () => id(++serial),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network acquisition");
    }),
  );
  await publish1(f.prepared, 2000, TIME + 200);
  const body = readProfile2();
  body.children.splice(body.children.length - 1, 1, {
    type: "img",
    src: files.alias + "#png",
  });
  const contentJson = JSON.stringify(body);
  await db.insert(ritualCompiledArtifacts).values({
    ...f.artifact,
    id: id(1000),
    outputFormatVersion: "2",
    compilerVersion: "synthetic-supported-output2",
    contentJson,
    contentSha256: bundleTextSha256(contentJson),
  });
  await select(id(1000));
  two = await prepare2(2100);
  prepared.push(two);
  await publish2(two, 2100, TIME);
  trace.length = 0;
});
afterEach(() => {
  for (const p of prepared.splice(0)) p.dispose();
  f?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await files?.dispose();
  await h.close();
});
const input = (actor = f.actors.member) => ({
  expectedActorId: actor,
  ritualId: f.parent.id,
});
const options = () => ({ acceptedPublicationPolicyIds: [POLICY] });
const supported = (actor = f.actors.member) =>
  createSqlRitualSupportedBundleReader(db, async () => actor, options());
const fixed1 = () =>
  createSqlRitualBundleReader(db, async () => f.actors.member, options());
const fixed2 = () =>
  createSqlRitualBundleReaderV2(db, async () => f.actors.member, options());
const select = (artifactId: string | null) =>
  db
    .update(rituals)
    .set({ currentCompiledArtifactId: artifactId })
    .where(eq(rituals.id, f.parent.id));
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
      bucket: "synthetic-supported",
      objectKey: `synthetic/${bundleId}/${asset.key}`,
    }),
  };
}
async function publish1(p: typeof f.prepared, n: number, time: number) {
  const publisher = createSqlRitualBundlePublisher(
    db,
    async () => f.actors.creator,
    publisherOptions(time),
  );
  const operation = { operationId: id(n), expectedActorId: f.actors.creator };
  await publisher.initiate(operation, p);
  const claimed = await publisher.claim(operation);
  if (claimed.kind !== "claimed")
    throw new Error("Expected synthetic profile1 claim");
  expect(
    (
      await publisher.publish(
        claimed.claim,
        bundleStorageReceipts(claimed.claim, time),
      )
    ).bundleId,
  ).toBe(p.manifest.bundleId);
}
async function prepare2(n: number) {
  const selection = await createSqlRitualPublicationSelectionReaderV2(
    db,
    async () => f.actors.creator,
  )({
    ...input(f.actors.creator),
    expectedRevisionId: f.revision.id,
    expectedVersion: f.parent.version,
  });
  return createRitualPublicationPlanBuilderV2({
    publicDirectory: files.publicDirectory,
    environment: {},
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unexpected private source");
    },
    loadLegacySources: async () => {
      throw new Error("Unexpected legacy source");
    },
  })({ selection, operationId: id(n) });
}
async function publish2(p: typeof two, n: number, time: number) {
  const publisher = createSqlRitualBundlePublisherV2(
    db,
    async () => f.actors.creator,
    publisherOptions(time),
  );
  const operation = { operationId: id(n), expectedActorId: f.actors.creator };
  await publisher.initiate(operation, p);
  const claimed = await publisher.claim(operation);
  if (claimed.kind !== "claimed")
    throw new Error("Expected synthetic profile2 claim");
  expect(
    (
      await publisher.publish(
        claimed.claim,
        bundleStorageReceipts(claimed.claim, time),
      )
    ).bundleId,
  ).toBe(p.manifest.bundleId);
}
async function archive() {
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: f.parent.id,
    claimedRevisionId: f.revision.id,
    contentJson: f.contentJson,
    contentSha256: bundleTextSha256(f.contentJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: new Date(TIME),
  });
}
async function archivePublication() {
  await archive();
  await select(null);
  const p = await prepareRitualBundleFixture({
    ritualId: f.parent.id,
    title: f.parent.title,
    contentJson: f.contentJson,
    descriptor: createRitualRenderDescriptor(
      { ...f.parent, currentCompiledArtifactId: null },
      f.artifact,
    ),
    operationId: id(2200),
  });
  prepared.push(p);
  await publish1(p, 2200, TIME + 300);
  return p;
}
function withoutIdentity(actual: Trace[], expected: Trace[]) {
  const index = actual.findIndex(({ query }) =>
    /from "(?:ritual_compiled_artifacts|legacy_ritual_compiled_archives)"/.test(
      query,
    ),
  );
  expect(index).toBeGreaterThan(0);
  expect(actual[index].query).not.toContain('"content_json"');
  expect(actual[index + 1].query).toContain('"content_json"');
  expect(actual).toHaveLength(expected.length + 1);
  expect([...actual.slice(0, index), ...actual.slice(index + 1)]).toStrictEqual(
    expected,
  );
}
for (const kind of ["archive1", "artifact1", "artifact2"] as const) {
  it(`matches fixed SQL, bound parameters and exact projections for ${kind}`, async () => {
    let p: PreparedRitualBundleAnyV = kind === "artifact2" ? two : f.prepared;
    if (kind === "archive1") p = await archivePublication();
    else if (kind === "artifact1") await select(f.artifact.id);
    const fixed = kind === "artifact2" ? fixed2() : fixed1();
    const reader = supported();
    trace.length = 0;
    const expected = await fixed.getManifest(input()),
      baseline = structuredClone(trace);
    expect(expected).not.toBeNull();
    trace.length = 0;
    const actual = await reader.getManifest(input());
    expect(actual).toStrictEqual(expected);
    expect(actual!.manifest.version).toBe(kind === "artifact2" ? 2 : 1);
    expect(actual!.manifest.title).toBe(f.parent.title);
    withoutIdentity(trace, baseline);
    const request = {
      ...input(),
      bundleId: p.manifest.bundleId,
      assetKey: p.manifest.assets[0].key,
    };
    trace.length = 0;
    const expectedAsset = await fixed.getAsset(request),
      assetBaseline = structuredClone(trace);
    expect(expectedAsset).not.toBeNull();
    trace.length = 0;
    expect(await reader.getAsset(request)).toStrictEqual(expectedAsset);
    withoutIdentity(trace, assetBaseline);
    expect(Object.keys((await reader.getAsset(request))!)).toEqual(
      Object.keys(expectedAsset!),
    );
  });
}
it.each(["revision", "archive"])(
  "refuses missing %s without bundle lookup",
  async (kind) => {
    await db
      .update(rituals)
      .set({
        currentCompiledArtifactId: null,
        ...(kind === "revision" ? { currentRevisionId: null } : {}),
      })
      .where(eq(rituals.id, f.parent.id));
    trace.length = 0;
    expect(await supported().getManifest(input())).toBeNull();
    expect(
      trace.some(({ query }) => query.includes('from "ritual_bundles"')),
    ).toBe(false);
  },
);
it("refuses future artifact3 without archive or raw-output fallback", async () => {
  await archive();
  await db
    .insert(ritualCompiledArtifacts)
    .values({ ...f.artifact, id: id(1003), outputFormatVersion: "3" });
  await select(id(1003));
  trace.length = 0;
  expect(await supported().getManifest(input())).toBeNull();
  expect(
    trace.filter(({ query }) =>
      query.includes('from "ritual_compiled_artifacts"'),
    ),
  ).toHaveLength(1);
  expect(
    trace.some(
      ({ query }) =>
        query.includes('from "legacy_ritual_compiled_archives"') ||
        query.includes('from "ritual_bundles"'),
    ),
  ).toBe(false);
  expect(trace.some(({ query }) => query.includes('"content_json"'))).toBe(
    false,
  );
});
it("keeps READ before identity and revokes on the same reader instance", async () => {
  trace.length = 0;
  expect(
    await supported(f.actors.outsider).getManifest(input(f.actors.outsider)),
  ).toBeNull();
  expect(
    trace.some(({ query }) =>
      query.includes('from "ritual_compiled_artifacts"'),
    ),
  ).toBe(false);
  const reader = supported();
  expect(await reader.getManifest(input())).not.toBeNull();
  await db
    .delete(userGroupGrants)
    .where(
      and(
        eq(userGroupGrants.userId, f.actors.member),
        eq(userGroupGrants.groupId, f.groupId),
      ),
    );
  expect(await reader.getManifest(input())).toBeNull();
});
it("does not let a newer other-profile publication shadow either current selection", async () => {
  const reader = supported();
  expect((await reader.getManifest(input()))!.manifest.bundleId).toBe(
    two.manifest.bundleId,
  ); // Newer V1 already exists.
  const newer2 = await prepare2(2300);
  prepared.push(newer2);
  await publish2(newer2, 2300, TIME + 400);
  await select(f.artifact.id);
  expect((await reader.getManifest(input()))!.manifest.bundleId).toBe(
    f.prepared.manifest.bundleId,
  );
  expect(
    await reader.getManifest({
      ...input(),
      bundleId: newer2.manifest.bundleId,
    }),
  ).toBeNull();
  await select(id(1000));
  expect(
    await reader.getManifest({
      ...input(),
      bundleId: f.prepared.manifest.bundleId,
    }),
  ).toBeNull();
});
it("does not fall back past a corrupt newest same-profile publication", async () => {
  const newer = await prepare2(2400);
  prepared.push(newer);
  await publish2(newer, 2400, TIME + 400);
  await db
    .delete(ritualBundleAssets)
    .where(eq(ritualBundleAssets.bundleId, newer.manifest.bundleId));
  expect(await supported().getManifest(input())).toBeNull();
  expect(
    (await supported().getManifest({
      ...input(),
      bundleId: two.manifest.bundleId,
    }))!.manifest.bundleId,
  ).toBe(two.manifest.bundleId);
});
it("does not substitute old profile1 when the selected known profile2 has no completed marker", async () => {
  await db
    .delete(ritualBundles)
    .where(eq(ritualBundles.bundleId, two.manifest.bundleId));
  expect(await supported().getManifest(input())).toBeNull();
});
