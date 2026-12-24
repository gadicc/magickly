/** Portable CHECK upgrade proof; native UUID/vector extensions are separate gates. */
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, expect, it, vi } from "vitest";
import {
  createRitualBundleEvidenceFixture,
  EVIDENCE_TIME,
  ritualBundleEvidenceRecords,
} from "../../tests/ritualBundleEvidence";
import {
  bundleSchema,
  ritualBundleFixtureRecords,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import { user } from "../db/schema/auth";
import {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import { decodeRitualBundleRecordsV2 } from "./ritualBundleRecords";

vi.mock("server-only", () => ({}));
type Harness = Awaited<
  ReturnType<typeof createMemoryPgliteHarness<typeof bundleSchema>>
>;
type Client = Harness["client"];
type Records = ReturnType<typeof ritualBundleEvidenceRecords>;
const root = mkdtempSync(
  join(tmpdir(), "magickli-ritual-persistence-upgrade-"),
);
afterAll(() => rmSync(root, { recursive: true, force: true }));
const journal = JSON.parse(
  readFileSync("drizzle/meta/_journal.json", "utf8"),
) as { entries: { idx: number; tag: string }[] };
const excluded = ["0000_enable_uuidv7", "0025_chat_research_corpus"];
function folder(name: string, last: number) {
  const target = join(root, name);
  mkdirSync(join(target, "meta"), { recursive: true });
  const prefix = journal.entries.filter((entry) => entry.idx <= last);
  expect(
    prefix
      .filter((entry) => excluded.includes(entry.tag))
      .map((entry) => entry.tag),
  ).toEqual(excluded);
  const entries = prefix.filter((entry) => !excluded.includes(entry.tag));
  writeFileSync(
    join(target, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries }),
  );
  for (const entry of entries)
    copyFileSync(`drizzle/${entry.tag}.sql`, join(target, `${entry.tag}.sql`));
  return target;
}
async function constraints(client: Client) {
  return (
    await client.query<{
      table_name: string;
      name: string;
      definition: string;
    }>(`
    select c.conrelid::regclass::text as table_name, c.conname as name, pg_get_constraintdef(c.oid) as definition
    from pg_constraint c where c.conrelid in ('ritual_bundle_publication_intents'::regclass, 'ritual_bundle_assets'::regclass, 'ritual_bundles'::regclass)
    order by table_name, name`)
  ).rows;
}
async function data(client: Client) {
  const result: Record<string, unknown> = {};
  for (const table of [
    "ritual_bundle_publication_intents",
    "ritual_bundle_assets",
    "ritual_bundles",
  ])
    result[table] = (
      await client.query(
        `select row_to_json(t) as row from ${table} t order by row_to_json(t)::text`,
      )
    ).rows;
  return result;
}
async function insert(db: Harness["db"], saved: Records) {
  await db.insert(ritualBundlePublicationIntents).values(saved.intent);
  if (saved.rows.length) await db.insert(ritualBundleAssets).values(saved.rows);
  if (saved.marker) await db.insert(ritualBundles).values(saved.marker);
}

it("upgrades the real extension-free journal, preserves V1 bytes and matches fresh TS CHECKs", async () => {
  expect(journal.entries.find((entry) => entry.idx === 32)?.tag).toBe(
    "0032_ritual_reader_v2",
  );
  const before = folder("before", 31),
    after = folder("after", 32);
  // Replay committed SQL on an empty engine. The separate fresh engine below
  // uses TS schema push; neither path starts an unnecessary third database.
  const raw = await createMemoryPgliteHarness({ schema: {} });
  let old: Awaited<ReturnType<typeof seedRitualBundleFixture>> | undefined;
  let next:
    | Awaited<ReturnType<typeof createRitualBundleEvidenceFixture>>
    | undefined;
  let comparison: Awaited<ReturnType<typeof constraints>>;
  let saved2: Records;
  let actorId: string;
  try {
    await migrate(raw.db, { migrationsFolder: before });
    old = await seedRitualBundleFixture(raw.db, { scope: "temple" });
    const saved1 = ritualBundleFixtureRecords(old, {
      completed: true,
      nowMs: EVIDENCE_TIME,
    });
    // Drizzle's insert builder accepts the app-owned tables independently of
    // the harness's empty schema generic; no DB behavior is replaced here.
    await raw.db.insert(ritualBundlePublicationIntents).values(saved1.intent);
    await raw.db.insert(ritualBundleAssets).values(saved1.rows);
    await raw.db.insert(ritualBundles).values(saved1.marker!);
    const original = await data(raw.client);
    next = await createRitualBundleEvidenceFixture({
      version: 2,
      offset: 500,
      ritualId: old.parent.id,
    });
    actorId = next.actorId = old.actors.creator;
    saved2 = ritualBundleEvidenceRecords(next);
    let failure: unknown;
    try {
      await raw.db.insert(ritualBundlePublicationIntents).values(saved2.intent);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeDefined();
    while (
      failure &&
      typeof failure === "object" &&
      "cause" in failure &&
      failure.cause
    )
      failure = failure.cause;
    expect(failure).toMatchObject({
      code: "23514",
      constraint: "ritual_bundle_intents_manifest",
    });
    await migrate(raw.db, { migrationsFolder: after });
    expect(await data(raw.client)).toEqual(original);
    await raw.db.insert(ritualBundlePublicationIntents).values(saved2.intent);
    await raw.db.insert(ritualBundleAssets).values(saved2.rows);
    const [stored] = await raw.db
      .select()
      .from(ritualBundlePublicationIntents)
      .where(
        eq(
          ritualBundlePublicationIntents.operationId,
          saved2.intent.operationId,
        ),
      );
    const rows = await raw.db
      .select()
      .from(ritualBundleAssets)
      .where(eq(ritualBundleAssets.operationId, saved2.intent.operationId))
      .orderBy(asc(ritualBundleAssets.assetIndex));
    expect((await decodeRitualBundleRecordsV2(stored, rows))?.manifest).toEqual(
      next.prepared.manifest,
    );
    const populated = await data(raw.client);
    await migrate(raw.db, { migrationsFolder: after });
    expect(await data(raw.client)).toEqual(populated);
    comparison = await constraints(raw.client);
  } finally {
    old?.dispose();
    next?.dispose();
    await raw.close();
  }
  const fresh = await createMemoryPgliteHarness({ schema: bundleSchema });
  try {
    const actual = await constraints(fresh.client);
    expect(
      actual.find((row) => row.name === "ritual_bundle_intents_manifest")
        ?.definition,
    ).toContain("magickli-ritual-asset-plan-v5");
    await fresh.db.insert(user).values({
      id: actorId!,
      name: "Synthetic schema parity",
      email: "schema-parity@example.invalid",
    });
    await insert(fresh.db, saved2!);
    expect(
      (
        await fresh.db
          .select()
          .from(ritualBundlePublicationIntents)
          .where(
            eq(
              ritualBundlePublicationIntents.operationId,
              saved2!.intent.operationId,
            ),
          )
      )[0].manifestJson,
    ).toBe(saved2!.intent.manifestJson);
    expect(actual).toEqual(comparison!);
  } finally {
    await fresh.close();
  }
}, 60_000);
