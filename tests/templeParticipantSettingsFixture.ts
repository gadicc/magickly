import { migrate } from "drizzle-orm/pglite/migrator";
import { appendCurrentAppUpgrade } from "./appMigrationFixtures";
import { createTempleOfficerAdminFixture } from "./templeOfficerAdminFixture";

/** Current preferences append to, rather than alter, the historical admin fixture. */
export async function createTempleParticipantSettingsFixture() {
  const fixture = await createTempleOfficerAdminFixture();
  try {
    appendCurrentAppUpgrade(fixture.after, "0036_temple_participant_settings");
    await fixture.client.exec("set search_path = pg_catalog, pg_temp");
    await migrate(fixture.db, { migrationsFolder: fixture.after });
    await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
