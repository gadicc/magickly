import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import {
  bundleSchema,
  clearRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  rituals,
} from "../db/schema/rituals";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { bundleTextSha256 } from "./ritualBundlePublication";
import {
  createSqlRitualPublicationProfileProbe,
  createSqlRitualPublicationSelectionReader,
  createSqlRitualPublicationSelectionReaderV2,
} from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
// One owned SQL engine: predicates and mapping, not native isolation/locking.
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const { db } = h;
const id = (n: number) =>
  `019af012-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
let f: RitualBundleFixture;
beforeEach(async () => {
  await clearRitualBundleFixture(db);
  let n = 0;
  f = await seedRitualBundleFixture(db, {
    images: false,
    scope: "group",
    generateId: () => id(++n),
  });
});
afterEach(() => {
  f?.dispose();
  vi.restoreAllMocks();
});
afterAll(() => h.close());
const input = (actor = f.actors.creator) => ({
  expectedActorId: actor,
  ritualId: f.parent.id,
  expectedRevisionId: f.revision.id,
  expectedVersion: f.parent.version,
});
const probe = (actor = f.actors.creator) =>
  createSqlRitualPublicationProfileProbe(db, async () => actor);
const fixed1 = (actor = f.actors.creator) =>
  createSqlRitualPublicationSelectionReader(db, async () => actor);
const fixed2 = () =>
  createSqlRitualPublicationSelectionReaderV2(db, async () => f.actors.creator);
async function select(artifactId: string | null) {
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: artifactId })
    .where(eq(rituals.id, f.parent.id));
}
it("routes current artifact1 exactly when fixed selection1 succeeds", async () => {
  expect(await probe()(input())).toBe(1);
  expect((await fixed1()(input())).descriptor.outputFormatVersion).toBe("1");
  await expect(fixed2()(input())).rejects.toMatchObject({
    code: "UNAVAILABLE",
  });
});
it("routes schema-coherent current artifact2 exactly when fixed selection2 succeeds", async () => {
  // Controlled selection fixture only; runtime integration proves real compiler output.
  const contentJson = JSON.stringify(readProfile2());
  await db.insert(ritualCompiledArtifacts).values({
    ...f.artifact,
    id: id(1000),
    outputFormatVersion: "2",
    compilerVersion: "synthetic-profile-probe2",
    contentJson,
    contentSha256: bundleTextSha256(contentJson),
  });
  await select(id(1000));
  expect(await probe()(input())).toBe(2);
  expect((await fixed2()(input())).descriptor.outputFormatVersion).toBe("2");
  await expect(fixed1()(input())).rejects.toMatchObject({
    code: "UNAVAILABLE",
  });
});
it("routes an available claimed archive1 after nulling the artifact pointer", async () => {
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: f.parent.id,
    claimedRevisionId: f.revision.id,
    contentJson: f.contentJson,
    contentSha256: bundleTextSha256(f.contentJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: new Date("2026-11-21T15:00:00Z"),
  });
  await select(null);
  expect(await probe()(input())).toBe(1);
  expect((await fixed1()(input())).currentCompiledArtifactId).toBeNull();
  await expect(fixed2()(input())).rejects.toMatchObject({
    code: "UNAVAILABLE",
  });
});
it("preserves unavailable for a missing archive", async () => {
  await select(null);
  await expect(probe()(input())).rejects.toMatchObject({ code: "UNAVAILABLE" });
});
it("preserves unavailable for an unsupported selected artifact3", async () => {
  await db
    .insert(ritualCompiledArtifacts)
    .values({ ...f.artifact, id: id(1003), outputFormatVersion: "3" });
  await select(id(1003));
  await expect(probe()(input())).rejects.toMatchObject({ code: "UNAVAILABLE" });
});
it("requires EDIT from a member who has READ", async () => {
  const request = input(f.actors.member);
  await expect(probe(f.actors.member)(request)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(fixed1(f.actors.member)(request)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});
it("preserves expected-parent staleness and the literal route type", async () => {
  const request = { ...input(), expectedVersion: f.parent.version + 1 };
  await expect(probe()(request)).rejects.toMatchObject({ code: "STALE" });
  await expect(fixed1()(request)).rejects.toMatchObject({ code: "STALE" });
  expectTypeOf<
    Awaited<
      ReturnType<ReturnType<typeof createSqlRitualPublicationProfileProbe>>
    >
  >().toEqualTypeOf<1 | 2>();
});
