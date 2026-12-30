// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { appendCurrentAppUpgrade } from "../../tests/appMigrationFixtures";
import {
  assertCeremonyAdminIndexUpgrade,
  ceremonyHeadGuardMetadata,
  seedMaximumCeremonyHead,
} from "../../tests/ceremonyAdminUpgradeFixture";
import {
  assertRetainedCeremonyUpgrade,
  type CeremonyUpgradeQuery,
  retainedCeremonyCatalog,
  seedRetainedCeremonyUpgrade,
} from "../../tests/ceremonyRetainedUpgradeFixture";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import { createUuidV7 } from "../lib/ids";
import { createSqlCeremonyConsentService } from "./ceremonyConsentSql";
import { createSqlCeremonyService } from "./ceremonySql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));

// Keep engine startup and the already-tested prefix outside the upgrade budget.
let fixture: Awaited<ReturnType<typeof createTempleContextFixture>>;
beforeAll(async () => {
  fixture = await createTempleContextFixture();
});
afterAll(() => fixture?.close());

it("preserves populated 0041 history, receipts and protections, then reads/replays/retires with current factories", async () => {
  appendCurrentAppUpgrade(fixture.after, "0041_temple_ceremonies");
  await migrate(fixture.db, { migrationsFolder: fixture.after });
  const query: CeremonyUpgradeQuery = async (text, parameters = []) =>
    (await fixture.client.query<Record<string, unknown>>(text, parameters))
      .rows;
  const before = await retainedCeremonyCatalog(query);
  const subjects = await fixture.client.transaction((tx) =>
    seedRetainedCeremonyUpgrade(
      async (text, parameters = []) =>
        (await tx.query<Record<string, unknown>>(text, parameters)).rows,
      createUuidV7,
    ),
  );
  appendCurrentAppUpgrade(fixture.after, "0042_temple_ceremony_entered_forms");
  await fixture.client.exec("set search_path = pg_catalog, pg_temp");
  await migrate(fixture.db, { migrationsFolder: fixture.after });
  await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
  expect(
    (
      await query(
        "select hash from drizzle.__drizzle_migrations order by created_at desc limit 1",
      )
    )[0].hash,
  ).toBe(
    createHash("sha256")
      .update(readFileSync("drizzle/0042_temple_ceremony_entered_forms.sql"))
      .digest("hex"),
  );
  expect(
    await assertRetainedCeremonyUpgrade(query, subjects, before),
  ).toMatchObject({ ceremonies: 2, revisions: 4, roleLengths: [4104, 10] });
  const guardBefore = await ceremonyHeadGuardMetadata(query);
  const maximum = await seedMaximumCeremonyHead(
    query,
    subjects[0].create,
    subjects[0].role,
    createUuidV7(),
  );
  appendCurrentAppUpgrade(fixture.after, "0043_temple_ceremony_admin");
  await fixture.client.exec("set search_path = pg_catalog, pg_temp");
  await migrate(fixture.db, { migrationsFolder: fixture.after });
  await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
  expect(await ceremonyHeadGuardMetadata(query)).toEqual(guardBefore);
  await assertCeremonyAdminIndexUpgrade(query);
  expect(
    await assertRetainedCeremonyUpgrade(query, subjects, before),
  ).toMatchObject({ ceremonies: 2, revisions: 4 });
  expect(
    (
      await query(
        "select hash from drizzle.__drizzle_migrations order by created_at desc limit 1",
      )
    )[0].hash,
  ).toBe(
    createHash("sha256")
      .update(readFileSync("drizzle/0043_temple_ceremony_admin.sql"))
      .digest("hex"),
  );
  for (const s of subjects)
    expect(
      await query("select label from public.temple_ceremonies where id=$1", [
        s.ceremonyId,
      ]),
    ).toEqual([{ label: null }]);
  const maxService = createSqlCeremonyService(
    fixture.db,
    async () => maximum.expectedActorId,
  );
  expect(await maxService.create(maximum)).toMatchObject({
    ok: true,
    replayed: true,
    snapshot: { headVersion: 2147483647, label: null },
  });
  expect(
    await maxService.clearLabel({
      version: 1,
      expectedActorId: maximum.expectedActorId,
      ceremonyId: maximum.ceremonyId,
    }),
  ).toEqual({
    ok: true,
    ceremonyId: maximum.ceremonyId,
    headVersion: 2147483647,
    cleared: false,
  });
  for (const [i, s] of subjects.entries()) {
    const service = createSqlCeremonyService(fixture.db, async () => s.adminId);
    expect(await service.create(s.create)).toMatchObject({
      ok: true,
      replayed: true,
    });
    for (const pub of s.publications) {
      expect(
        await service.read({
          version: 1,
          expectedActorId: s.adminId,
          pin: pub.pin,
        }),
      ).toMatchObject({
        ok: true,
        source: pub.source,
        payloadSha256: pub.payloadSha256,
      });
      expect(await service.publish(pub.request)).toMatchObject({
        ok: true,
        replayed: true,
        pin: pub.pin,
        payloadSha256: pub.payloadSha256,
      });
    }
    if (i === 0)
      expect(
        await createSqlCeremonyConsentService(
          fixture.db,
          async () => s.holderId,
        ).set({
          version: 1,
          expectedActorId: s.holderId,
          templeId: s.templeId,
          membershipId: s.membershipId,
          expectedRevision: 1,
          allowed: false,
          noticeVersion: null,
        }),
      ).toMatchObject({ ok: true });
    else
      await query("delete from public.temple_memberships where id=$1", [
        s.membershipId,
      ]);
    for (const pub of s.publications)
      expect(
        await service.read({
          version: 1,
          expectedActorId: s.adminId,
          pin: pub.pin,
        }),
      ).toMatchObject({
        ok: true,
        source: null,
        payloadSha256: pub.payloadSha256,
      });
    expect(
      await query(
        "select role from public.temple_ceremony_lineage where ceremony_id=$1",
        [s.ceremonyId],
      ),
    ).toEqual([]);
  }
});
