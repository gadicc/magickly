import { migrate } from "drizzle-orm/pglite/migrator";
import { appendCurrentAppUpgrade } from "./appMigrationFixtures";
import { createTempleContextFixture } from "./templeContextFixture";

/** Apply all ceremony migrations after the deployed privacy rules and hemisphere setting. */
export async function createTempleCeremonyFixture() {
  const fixture = await createTempleContextFixture();
  try {
    appendCurrentAppUpgrade(fixture.after, "0043_temple_ceremony_admin");
    await fixture.client.exec("set search_path = pg_catalog, pg_temp");
    await migrate(fixture.db, { migrationsFolder: fixture.after });
    await fixture.client.exec("set search_path = pg_catalog, public, pg_temp");
    return fixture;
  } catch (error) {
    await fixture.close();
    throw error;
  }
}
