import { migrate } from "drizzle-orm/pglite/migrator";
import { appendCurrentAppUpgrade } from "./appMigrationFixtures";
import { createTempleOfficerHistoryFixture } from "./templeOfficerHistoryFixture";

/** Current admin schema; preserve older protocol/membership fixtures at their exact phases. */
export async function createTempleOfficerAdminFixture(
  beforeLabels?: (
    fixture: Awaited<ReturnType<typeof createTempleOfficerHistoryFixture>>,
  ) => Promise<void>,
) {
  const fixture = await createTempleOfficerHistoryFixture();
  try {
    await beforeLabels?.(fixture);
    appendCurrentAppUpgrade(fixture.after, "0035_membership_departure_labels");
    await fixture.client.exec("set search_path = pg_catalog, pg_temp");
    await migrate(fixture.db, { migrationsFolder: fixture.after });
    await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
