import { migrate } from "drizzle-orm/pglite/migrator";
import { appendCurrentAppUpgrade } from "./appMigrationFixtures";
import { createTempleRitualOfficeMappingFixture } from "./templeRitualOfficeMappingFixture";

/** Current context schema, leaving the older mapping/history fixture phases pinned. */
export async function createTempleContextFixture(beforePrivacy = false) {
  const fixture = await createTempleRitualOfficeMappingFixture();
  try {
    appendCurrentAppUpgrade(fixture.after, "0038_temple_context_withdrawal");
    if (!beforePrivacy) {
      appendCurrentAppUpgrade(fixture.after, "0039_officer_departure_privacy");
      appendCurrentAppUpgrade(fixture.after, "0040_temple_hemisphere");
    }
    await fixture.client.exec("set search_path = pg_catalog, pg_temp");
    await migrate(fixture.db, { migrationsFolder: fixture.after });
    await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
