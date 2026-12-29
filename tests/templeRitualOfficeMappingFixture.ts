import { migrate } from "drizzle-orm/pglite/migrator";
import { appendCurrentAppUpgrade } from "./appMigrationFixtures";
import { createTempleParticipantSettingsFixture } from "./templeParticipantSettingsFixture";

/** Append current configuration without changing historical preference/capture fixture phases. */
export async function createTempleRitualOfficeMappingFixture() {
  const fixture = await createTempleParticipantSettingsFixture();
  try {
    appendCurrentAppUpgrade(fixture.after, "0037_ritual_office_mapping");
    await fixture.client.exec("set search_path = pg_catalog, pg_temp");
    await migrate(fixture.db, { migrationsFolder: fixture.after });
    await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
