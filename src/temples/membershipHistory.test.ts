// @vitest-environment node

import { and, eq, getTableColumns, type SQL, sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, describe, expect, it, vi } from "vitest";
import { legacyImportFixture } from "../../tests/legacyImportFixtures";
import { createTempleMembershipHistoryFixture } from "../../tests/templeMembershipHistoryFixture";
import { createSqlAuthCutoverReadiness } from "../auth/cutoverReadiness";
import * as schema from "../db/schema";
import { loadSqlRitualPrincipal } from "../doc/sqlPolicy";
import { createUuidV7 } from "../lib/ids";
import { captureLegacyImportCatalog } from "../migration/legacyImportCatalog";
import { createLegacyImportCheckpoint } from "../migration/legacyImportCheckpoint";
import { createLegacyImportMigrationManifest } from "../migration/legacyImportMigrations";
import { prepareLegacyImport } from "../migration/prepareLegacyImport";
import {
  createSqlLegacyImporter,
  legacyImportSchemaIdentity,
  type SqlLegacyImportContract,
  SqlLegacyImportError,
} from "../migration/sqlLegacyImport";
import { createSqlTempleCreator } from "./create";
import { createSqlTempleReader, createSqlTempleWriter } from "./sql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));

async function prepareHistoryFixture() {
  const fixture = await createTempleMembershipHistoryFixture("frozen-import");
  try {
    const { db, client } = fixture;
    await client.exec("set search_path = pg_catalog, public, pg_temp");
    const migrations = createLegacyImportMigrationManifest(
      readMigrationFiles({ migrationsFolder: fixture.before }),
    );
    const catalog = await captureLegacyImportCatalog(db);
    const target = (
      await client.query<{ database: string; role: string }>(
        "select current_database() as database, current_user as role",
      )
    ).rows[0];
    const contract: SqlLegacyImportContract = {
      ...target,
      migrations,
      catalog,
      binding: {
        runId: createUuidV7(),
        sourceManifestSha256: "a".repeat(64),
        sourceDescriptorSha256: "b".repeat(64),
        targetSha256: "c".repeat(64),
        schemaSha256: legacyImportSchemaIdentity(migrations, catalog),
      },
    };
    const source = legacyImportFixture();
    const prepared = prepareLegacyImport(source.input, source.options);
    const checkpoint = createLegacyImportCheckpoint(prepared, contract.binding);
    const importer = createSqlLegacyImporter(db, contract);
    await importer.prepare(checkpoint);
    const completed = await importer.apply(checkpoint.payloadSha256);
    expect(await importer.inspect()).toEqual(completed);
    const backfillIds = prepared.memberships.memberships.map((row) => row.id);
    const oldId = backfillIds[0];
    // Preserve source microseconds and a future declared civil date; neither is
    // silently promoted to an actual enrollment instant during backfill.
    await client.query(
      "update public.temple_memberships set added_at='2020-01-02 03:04:05.123456+00', member_since='2030-04-05 00:00:00.654321+00' where id=$1",
      [oldId],
    );
    async function originalRows() {
      return (
        await client.query<{ body: string }>(
          "select pg_catalog.row_to_json(m)::text as body from public.temple_memberships m where id=any($1::uuid[]) order by id",
          [backfillIds],
        )
      ).rows;
    }
    const original = await originalRows();
    const receipt = await db.select().from(schema.legacyImportRuns);
    const aliases = await db.select().from(schema.legacyIdAliases);
    const switchChecks = async () =>
      (
        await client.query<{ conname: string }>(
          "select conname from pg_constraint where conrelid = 'public.enochian_reading_switch'::regclass and contype = 'c'",
        )
      ).rows.map((row) => row.conname);
    expect(await switchChecks()).toEqual(["enochian_reading_switch_one_row"]);
    await fixture.migrateHistory();
    expect(await switchChecks()).toEqual(["enochian_reading_switch_ids"]);

    return {
      ...fixture,
      contract,
      importer,
      oldId,
      original,
      receipt,
      aliases,
      originalRows,
      backfillIds,
    };
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
const fixture = await prepareHistoryFixture();
const {
  db,
  client,
  contract,
  importer,
  oldId,
  original,
  receipt,
  aliases,
  originalRows,
  backfillIds,
} = fixture;
afterAll(() => fixture.close());

const { templeMemberships: grants, templeMembershipPeriods: periods } = schema;
// This fixture deliberately stops at 0033. Do not select/insert columns added by
// later migrations, or silently advance the historical capture test's phase.
const { departureDisplayName: _futureLabel, ...periodColumns } =
  getTableColumns(periods);
type PeriodValues = Omit<typeof periods.$inferInsert, "departureDisplayName">;
async function insertHistoricalPeriod(
  row: {
    [Key in keyof PeriodValues]: PeriodValues[Key] | SQL;
  },
) {
  return db.execute(sql`insert into public.temple_membership_periods (
    membership_id,user_id,temple_id,entered_at,left_at,recorded_at,grade,admin,motto,
    added_at,member_since,created_at,updated_at,legacy_sync_updated_at_milliseconds
  ) values (${row.membershipId},${row.userId},${row.templeId},${row.enteredAt ?? null},
    ${row.leftAt ?? null},${row.recordedAt},${row.grade},${row.admin},${row.motto ?? null},
    ${row.addedAt},${row.memberSince ?? null},${row.createdAt ?? null},${row.updatedAt ?? null},
    ${row.legacySyncUpdatedAtMilliseconds ?? null})`);
}

const when = new Date("2026-09-13T10:00:00Z");
async function person() {
  const id = createUuidV7();
  await db
    .insert(schema.user)
    .values({ id, name: "Synthetic member", email: `${id}@example.invalid` });
  return id;
}
async function enrollment() {
  const userId = await person(),
    templeId = createUuidV7(),
    id = createUuidV7();
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic history",
    slug: `history-${templeId}`,
  });
  await db
    .insert(grants)
    .values({ id, userId, templeId, grade: 0, admin: false, addedAt: when });
  return { id, userId, templeId };
}
const history = (id: string) =>
  db.select(periodColumns).from(periods).where(eq(periods.membershipId, id));

describe("retained membership periods through actual migration SQL", () => {
  it("preserves the imported source, aliases and completed receipt with unknown backfill entry", async () => {
    expect(await originalRows()).toEqual(original);
    expect(await db.select().from(schema.legacyImportRuns)).toEqual(receipt);
    expect(await db.select().from(schema.legacyIdAliases)).toEqual(aliases);
    expect(
      await createSqlAuthCutoverReadiness(() =>
        db.select().from(schema.legacyImportRuns),
      )(),
    ).toBe(true);
    const backfilled = (await db.select(periodColumns).from(periods)).filter(
      (row) => backfillIds.includes(row.membershipId),
    );
    expect(backfilled).toHaveLength(original.length);
    expect(
      backfilled.every((row) => row.enteredAt === null && row.leftAt === null),
    ).toBe(true);
    expect(
      new Set(backfilled.map((row) => row.recordedAt.getTime())).size,
    ).toBe(1);
    expect(
      (
        await client.query<{ same: boolean }>(
          `select row(p.grade,p.admin,p.motto,p.added_at,p.member_since,p.created_at,p.updated_at,p.legacy_sync_updated_at_milliseconds)
       is not distinct from row(m.grade,m.admin,m.motto,m.added_at,m.member_since,m.created_at,m.updated_at,m.legacy_sync_updated_at_milliseconds) as same
       from public.temple_membership_periods p join public.temple_memberships m on m.id=p.membership_id`,
        )
      ).rows.every((row) => row.same),
    ).toBe(true);
    expect(
      (
        await client.query<{ added: string; declared: string }>(
          "select (added_at at time zone 'UTC')::text as added, (member_since at time zone 'UTC')::text as declared from public.temple_membership_periods where membership_id=$1",
          [oldId],
        )
      ).rows[0],
    ).toEqual({
      added: "2020-01-02 03:04:05.123456",
      declared: "2030-04-05 00:00:00.654321",
    });
  });

  it("keeps v1 target fences closed after the additive schema change", async () => {
    const before = await db.select().from(schema.legacyImportRuns);
    await expect(importer.inspect()).rejects.toEqual(
      new SqlLegacyImportError("FENCE_FAILED"),
    );
    const currentCatalog = await captureLegacyImportCatalog(db);
    expect(() =>
      createSqlLegacyImporter(db, {
        ...contract,
        catalog: currentCatalog,
        binding: {
          ...contract.binding,
          schemaSha256: legacyImportSchemaIdentity(
            contract.migrations,
            currentCatalog,
          ),
        },
      }),
    ).toThrow(new SqlLegacyImportError("INVALID_IMPORT"));
    expect(await db.select().from(schema.legacyImportRuns)).toEqual(before);
  });

  it("captures new joins once, leaves conflict no-ops unchanged and refreshes metadata on upsert", async () => {
    const row = await enrollment();
    const [first] = await history(row.id);
    expect(first).toMatchObject({
      userId: row.userId,
      templeId: row.templeId,
      grade: 0,
      admin: false,
      leftAt: null,
    });
    expect(first.enteredAt).toEqual(first.recordedAt);
    expect(first.enteredAt).not.toBeNull();
    const rejectedId = createUuidV7();
    await db
      .insert(grants)
      .values({
        ...row,
        id: rejectedId,
        grade: 5,
        admin: true,
        addedAt: when,
      })
      .onConflictDoNothing();
    expect(await history(row.id)).toEqual([first]);
    expect(await history(rejectedId)).toEqual([]);
    expect(
      await db
        .select(periodColumns)
        .from(periods)
        .where(
          and(
            eq(periods.userId, row.userId),
            eq(periods.templeId, row.templeId),
          ),
        ),
    ).toHaveLength(1);
    await db
      .insert(grants)
      .values({ ...row, grade: 0, addedAt: when })
      .onConflictDoUpdate({
        target: grants.id,
        set: { grade: 3, motto: "Synthetic motto" },
      });
    expect(await history(row.id)).toEqual([
      { ...first, grade: 3, motto: "Synthetic motto" },
    ]);
    await db.update(grants).set({ id: row.id }).where(eq(grants.id, row.id));
    expect(await history(row.id)).toEqual([
      { ...first, grade: 3, motto: "Synthetic motto" },
    ]);
  });

  it("retains departures, accepts a fresh default rejoin and refuses resurrection of an old ID", async () => {
    const row = await enrollment();
    await db
      .update(grants)
      .set({ grade: 5, admin: true, motto: "Retained only" })
      .where(eq(grants.id, row.id));
    await db.delete(grants).where(eq(grants.id, row.id));
    const [ended] = await history(row.id);
    expect(ended).toMatchObject({
      grade: 5,
      admin: true,
      motto: "Retained only",
    });
    expect(ended.leftAt!.getTime()).toBeGreaterThanOrEqual(
      ended.recordedAt.getTime(),
    );
    const next = {
      ...row,
      id: createUuidV7(),
      grade: 0,
      admin: false,
      addedAt: when,
    };
    await db.insert(grants).values(next);
    expect((await history(next.id))[0]).toMatchObject({
      grade: 0,
      admin: false,
      motto: null,
      leftAt: null,
    });
    await db.delete(grants).where(eq(grants.id, next.id));
    await expect(
      db.insert(grants).values({ ...next, id: row.id }),
    ).rejects.toMatchObject({
      cause: { code: "23505", constraint: "temple_membership_periods_pkey" },
    });
    expect(await history(row.id)).toEqual([ended]);
    expect(
      await db.select().from(grants).where(eq(grants.userId, row.userId)),
    ).toEqual([]);
  });

  it("supports leave and rejoin within one transaction and rolls back partial capture", async () => {
    const row = await enrollment(),
      nextId = createUuidV7();
    await db.transaction(async (tx) => {
      await tx.delete(grants).where(eq(grants.id, row.id));
      await tx
        .insert(grants)
        .values({ ...row, id: nextId, grade: 0, addedAt: when });
    });
    expect((await history(row.id))[0].leftAt).not.toBeNull();
    expect((await history(nextId))[0].leftAt).toBeNull();
    const before = await history(nextId);
    await expect(
      db.transaction(async (tx) => {
        await tx.delete(grants).where(eq(grants.id, nextId));
        throw new Error("Synthetic rollback");
      }),
    ).rejects.toThrow("Synthetic rollback");
    expect(await history(nextId)).toEqual(before);
    expect(
      await db.select().from(grants).where(eq(grants.id, nextId)),
    ).toHaveLength(1);
  });

  it("rejects identity reassignment and missing or closed period mutations atomically", async () => {
    const row = await enrollment(),
      other = await enrollment();
    const before = await history(row.id);
    for (const update of [
      { id: createUuidV7() },
      { userId: other.userId },
      { templeId: other.templeId },
    ])
      await expect(
        db.update(grants).set(update).where(eq(grants.id, row.id)),
      ).rejects.toMatchObject({ cause: { code: "MH001" } });
    expect(await history(row.id)).toEqual(before);
    // Owner-only fault injection: production runtime DML is checked separately
    // with real nonowner roles. No healing or deletion API exists in this step.
    await db.delete(periods).where(eq(periods.membershipId, row.id));
    await expect(
      db.update(grants).set({ grade: 2 }).where(eq(grants.id, row.id)),
    ).rejects.toMatchObject({ cause: { code: "MH001" } });
    await expect(
      db.delete(grants).where(eq(grants.id, row.id)),
    ).rejects.toMatchObject({ cause: { code: "MH001" } });
    expect(
      (await db.select().from(grants).where(eq(grants.id, row.id)))[0].grade,
    ).toBe(0);
    await db
      .update(periods)
      .set({ leftAt: new Date() })
      .where(eq(periods.membershipId, other.id));
    await expect(
      db.delete(grants).where(eq(grants.id, other.id)),
    ).rejects.toMatchObject({ cause: { code: "MH001" } });
  });

  it("clamps departure when the clock is earlier than a known or unknown-start observation", async () => {
    for (const enteredKnown of [false, true]) {
      const row = await enrollment(),
        future = new Date("2099-01-01T00:00:00Z");
      await db
        .update(periods)
        .set({ recordedAt: future, enteredAt: enteredKnown ? future : null })
        .where(eq(periods.membershipId, row.id));
      await db.delete(grants).where(eq(grants.id, row.id));
      expect((await history(row.id))[0].leftAt).toEqual(future);
    }
  });

  it("refuses truncation including parent cascades and preserves captured rows", async () => {
    const before = await history(oldId);
    for (const sql of [
      "truncate public.temple_membership_periods",
      "truncate public.temple_memberships",
      "truncate public.temples cascade",
      "truncate public.auth_user cascade",
    ])
      await expect(client.exec(sql)).rejects.toThrow("cannot be truncated");
    expect(await history(oldId)).toEqual(before);
  });

  it("runs actual temple creation and join/update/leave/remove without restoring historical grants", async () => {
    const adminId = await person(),
      memberId = await person();
    const creator = createSqlTempleCreator(db, async () => adminId);
    const created = await creator({
      version: 1,
      operationId: createUuidV7(),
      expectedActorId: adminId,
      name: `Synthetic ${createUuidV7()}`,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("Synthetic temple creation failed");
    expect((await history(created.firstAdminMembershipId))[0]).toMatchObject({
      admin: true,
      grade: 0,
      userId: adminId,
    });
    const admin = createSqlTempleWriter(db, async () => adminId);
    expect(
      await admin.regenerateInvite({
        version: 1,
        expectedActorId: adminId,
        templeId: created.templeId,
      }),
    ).toMatchObject({ ok: true });
    const [invite] = await db
      .select()
      .from(schema.templeInvites)
      .where(eq(schema.templeInvites.templeId, created.templeId));
    expect(invite.joinPass).toMatch(
      /^[0-9a-hjkmnp-tv-z]{5}(?:-[0-9a-hjkmnp-tv-z]{5}){3}$/,
    );
    const member = createSqlTempleWriter(db, async () => memberId);
    const join = () =>
      member.join({
        version: 1,
        expectedActorId: memberId,
        slug: created.slug,
        joinPass: invite.joinPass!,
      });
    const joined = await join();
    expect(joined.ok).toBe(true);
    if (!joined.ok || !joined.membershipId)
      throw new Error("Synthetic join failed");
    expect(await join()).toMatchObject({
      ok: true,
      alreadyMember: true,
      membershipId: joined.membershipId,
    });
    expect(
      await admin.updateMembership({
        version: 1,
        expectedActorId: adminId,
        templeId: created.templeId,
        membershipId: joined.membershipId,
        grade: 5,
        admin: true,
        motto: "Former admin",
        memberSince: "2030-01-01",
      }),
    ).toMatchObject({ ok: true });
    expect(
      await member.leave({
        version: 1,
        expectedActorId: memberId,
        templeId: created.templeId,
      }),
    ).toMatchObject({ ok: true });
    expect((await history(joined.membershipId))[0]).toMatchObject({
      grade: 5,
      admin: true,
      motto: "Former admin",
    });
    expect(
      (await loadSqlRitualPrincipal(db, memberId))!.templeMemberships,
    ).toEqual([]);
    expect(
      await createSqlTempleReader(db).getManageableTemples(memberId),
    ).toEqual({ globalAdmin: false, temples: [] });
    const rejoined = await join();
    expect(rejoined.ok).toBe(true);
    if (!rejoined.ok || !rejoined.membershipId)
      throw new Error("Synthetic rejoin failed");
    expect(rejoined.membershipId).not.toBe(joined.membershipId);
    expect((await history(rejoined.membershipId))[0]).toMatchObject({
      grade: 0,
      admin: false,
      motto: null,
    });
    expect(
      await admin.removeMember({
        version: 1,
        expectedActorId: adminId,
        templeId: created.templeId,
        membershipId: rejoined.membershipId,
      }),
    ).toMatchObject({ ok: true });
    expect((await history(rejoined.membershipId))[0].leftAt).not.toBeNull();
    expect(
      await admin.leave({
        version: 1,
        expectedActorId: adminId,
        templeId: created.templeId,
      }),
    ).toMatchObject({ ok: false, code: "LAST_ADMIN" });
    expect(
      (await history(created.firstAdminMembershipId))[0].leftAt,
    ).toBeNull();
    expect(
      await db
        .select()
        .from(grants)
        .where(
          and(eq(grants.templeId, created.templeId), eq(grants.admin, true)),
        ),
    ).toHaveLength(1);
  });

  it("installs private capture functions with the explicit safe search path", async () => {
    const functions = (
      await client.query<{
        name: string;
        definer: boolean;
        config: string[];
        public_execute: boolean;
      }>(
        `select p.proname as name, p.prosecdef as definer, p.proconfig as config,
       exists(select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
       from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.proname in ('capture_temple_membership_period','refuse_temple_membership_truncate') order by p.proname`,
      )
    ).rows;
    expect(functions).toEqual([
      {
        name: "capture_temple_membership_period",
        definer: true,
        config: ["search_path=pg_catalog, pg_temp"],
        public_execute: false,
      },
      {
        name: "refuse_temple_membership_truncate",
        definer: false,
        config: ["search_path=pg_catalog, pg_temp"],
        public_execute: false,
      },
    ]);
  });

  it("pins retained source columns and denies PUBLIC table privileges", async () => {
    expect(
      Object.values(getTableColumns(grants))
        .map((column) => column.name)
        .sort(),
    ).toEqual([
      "added_at",
      "admin",
      "created_at",
      "grade",
      "id",
      "legacy_sync_updated_at_milliseconds",
      "member_since",
      "motto",
      "temple_id",
      "updated_at",
      "user_id",
    ]);
    expect(
      (
        await client.query<{ name: string }>(
          "select column_name as name from information_schema.columns where table_schema='public' and table_name='temple_memberships' order by column_name",
        )
      ).rows.map((column) => column.name),
    ).toEqual(
      Object.values(getTableColumns(grants))
        .map((column) => column.name)
        .sort(),
    );
    expect(
      (
        await client.query<{ count: number }>(
          "select count(*)::int as count from pg_catalog.pg_class c cross join lateral pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a where c.oid='public.temple_membership_periods'::regclass and a.grantee=0",
        )
      ).rows[0].count,
    ).toBe(0);
  });

  it("enforces open-period uniqueness and finite ordered capture dates", async () => {
    const row = await enrollment(),
      [first] = await history(row.id);
    await expect(
      insertHistoricalPeriod({ ...first, membershipId: createUuidV7() }),
    ).rejects.toMatchObject({
      cause: {
        code: "23505",
        constraint: "temple_membership_periods_open_unique",
      },
    });
    const validClosed = {
      ...first,
      membershipId: createUuidV7(),
      leftAt: first.recordedAt,
    };
    await insertHistoricalPeriod(validClosed);
    expect(await history(validClosed.membershipId)).toEqual([validClosed]);
    for (const invalid of [
      { recordedAt: sql`'infinity'::timestamptz` },
      { enteredAt: sql`'-infinity'::timestamptz` },
      { leftAt: new Date(first.recordedAt.getTime() - 1) },
      { enteredAt: new Date(first.recordedAt.getTime() + 1) },
      { grade: -1 },
    ]) {
      await expect(
        insertHistoricalPeriod({
          ...first,
          membershipId: createUuidV7(),
          leftAt: first.recordedAt,
          ...invalid,
        }),
      ).rejects.toMatchObject({
        cause: {
          code: "23514",
          constraint:
            "grade" in invalid
              ? "temple_membership_periods_grade_nonnegative"
              : "temple_membership_periods_dates",
        },
      });
    }
    expect(await history(row.id)).toEqual([first]);
  });

  it("rolls back generated DDL when migration isolation is incompatible", async () => {
    const isolated = await createTempleMembershipHistoryFixture();
    try {
      const migration = readMigrationFiles({
        migrationsFolder: isolated.after,
      }).at(-1)!;
      await expect(
        isolated.db.transaction(
          async (tx) => {
            for (const statement of migration.sql)
              await tx.execute(sql.raw(statement));
          },
          { isolationLevel: "repeatable read" },
        ),
      ).rejects.toMatchObject({ cause: { code: "MH001" } });
      expect(
        (
          await isolated.client.query<{ target: string | null }>(
            "select pg_catalog.to_regclass('public.temple_membership_periods')::text as target",
          )
        ).rows[0].target,
      ).toBeNull();
      await isolated.migrateHistory();
      expect(
        (
          await isolated.client.query<{ target: string }>(
            "select pg_catalog.to_regclass('public.temple_membership_periods')::text as target",
          )
        ).rows[0].target,
      ).toBe("temple_membership_periods");
    } finally {
      await isolated.close();
    }
  });
});
