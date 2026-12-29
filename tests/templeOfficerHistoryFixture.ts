import { migrate } from "drizzle-orm/pglite/migrator";
import { appendCurrentAppUpgrade } from "./appMigrationFixtures";
import { createTempleMembershipHistoryFixture } from "./templeMembershipHistoryFixture";

/** Actual additive migrations, with either one combined or two separate upgrade transactions. */
export async function createTempleOfficerHistoryFixture(
  splitHistory = false,
  beforeHistory?: (
    fixture: Awaited<ReturnType<typeof createTempleMembershipHistoryFixture>>,
  ) => Promise<void>,
) {
  const fixture = await createTempleMembershipHistoryFixture();
  try {
    await beforeHistory?.(fixture);
    if (splitHistory) await fixture.migrateHistory();
    await applyTempleOfficerHistory(fixture);
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}

/** Apply only the actual officer suffix; the caller owns the prepared engine. */
export async function applyTempleOfficerHistory(
  fixture: Awaited<ReturnType<typeof createTempleMembershipHistoryFixture>>,
) {
  appendCurrentAppUpgrade(fixture.after, "0034_officer_history");
  await fixture.client.exec("set search_path = pg_catalog, pg_temp");
  await migrate(fixture.db, { migrationsFolder: fixture.after });
  await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
}
