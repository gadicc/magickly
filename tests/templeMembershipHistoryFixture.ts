import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema";
import {
  appendCurrentAppUpgrade,
  materializeCurrentAppMigrations,
} from "./appMigrationFixtures";
import { materializeLegacyImportPrefix } from "./legacyImportPrefix";

/**
 * Actual SQL upgrade fixture. Only pg_uuidv7 (Loom test shim) and pgvector
 * (outside this feature) are omitted explicitly; this is not a provider rehearsal.
 */
export async function createTempleMembershipHistoryFixture(
  baseline: "current" | "frozen-import" = "current",
) {
  const root = mkdtempSync(join(tmpdir(), "magickli-membership-history-"));
  let harness:
    | Awaited<ReturnType<typeof createMemoryPgliteHarness>>
    | undefined;
  try {
    const omit = ["0000_enable_uuidv7", "0025_chat_research_corpus"];
    const before =
      baseline === "frozen-import"
        ? materializeLegacyImportPrefix(join(root, "before"), omit)
        : materializeCurrentAppMigrations(
            join(root, "before"),
            omit,
            "0032_ritual_reader_v2",
          );
    const after =
      baseline === "frozen-import"
        ? materializeLegacyImportPrefix(join(root, "after"), omit)
        : materializeCurrentAppMigrations(
            join(root, "after"),
            omit,
            "0032_ritual_reader_v2",
          );
    appendCurrentAppUpgrade(after, "0033_membership_history");
    const active = await createMemoryPgliteHarness({ schema: {} });
    harness = active;
    const db = drizzle(active.client, { schema });
    await migrate(db, { migrationsFolder: before });
    return {
      db,
      client: active.client,
      before,
      after,
      migrateHistory: () => migrate(db, { migrationsFolder: after }),
      async close() {
        try {
          await active.close();
        } finally {
          rmSync(root, { recursive: true });
        }
      },
    };
  } catch (error) {
    try {
      await harness?.close();
    } finally {
      rmSync(root, { recursive: true });
    }
    throw error;
  }
}
