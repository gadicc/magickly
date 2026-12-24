import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { boolean, check, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import {
  legacyIdType,
  legacyImportRuns,
  ritualScopeKind,
} from "../src/db/schema";
import { createLegacyImportMigrationManifest } from "../src/migration/legacyImportMigrations";
import { LEGACY_IMPORT_TABLES } from "../src/migration/legacyImportRows";
import witness from "./fixtures/legacyImportPrefixV1.json";

const frozenDirectory = "tests/fixtures/legacyImportPrefixV1";

/** The closed v1 importer target, independent of future app schema exports. */
export const legacyImportV1TestSchema = {
  ...LEGACY_IMPORT_TABLES,
  // Schema-push fixtures must keep 0027's original check. Main 0031 widens it
  // only after the frozen import, without changing the row codec.
  enochian_reading_switch: pgTable(
    "enochian_reading_switch",
    {
      id: text("id").primaryKey(),
      off: boolean("off").notNull(),
      changedAt: timestamp("changed_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
    },
    (table) => [
      check("enochian_reading_switch_one_row", sql`${table.id} = 'readings'`),
    ],
  ),
  legacyImportRuns,
  legacyIdType,
  ritualScopeKind,
};

/** Verify the closed historical target independently of the current app journal. */
export function readLegacyImportPrefix() {
  if (
    createHash("sha256")
      .update(readFileSync(join(frozenDirectory, "meta/_journal.json")))
      .digest("hex") !== witness.journalSha256
  )
    throw new Error("Frozen legacy import journal changed");
  const prefix = readMigrationFiles({ migrationsFolder: frozenDirectory });
  if (
    prefix.length !== witness.entries.length ||
    prefix.some((entry, index) => {
      const expected = witness.entries[index];
      return (
        entry.hash !== expected.sha256 ||
        entry.folderMillis !== expected.when ||
        entry.bps !== expected.breakpoints
      );
    }) ||
    createLegacyImportMigrationManifest(prefix).sha256 !==
      witness.manifestSha256
  )
    throw new Error("Frozen legacy import migration prefix changed");
  return prefix;
}

/**
 * Materialize verified files only in a fresh caller-owned temporary directory.
 * Explicit omissions are test-engine limitations, never a full-prefix rehearsal.
 */
export function materializeLegacyImportPrefix(
  directory: string,
  omit: readonly string[] = [],
) {
  readLegacyImportPrefix();
  if (
    omit.some(
      (tag) =>
        tag !== "0000_enable_uuidv7" && tag !== "0025_chat_research_corpus",
    )
  )
    throw new Error("Unrecognized test-only migration omission");
  const entries = witness.entries.filter((entry) => !omit.includes(entry.tag));
  mkdirSync(directory);
  mkdirSync(join(directory, "meta"));
  writeFileSync(
    join(directory, "meta/_journal.json"),
    JSON.stringify({
      version: witness.journalVersion,
      dialect: witness.dialect,
      entries: entries.map(({ sha256: _sha256, ...entry }) => entry),
    }),
  );
  for (const entry of entries) {
    const bytes = readFileSync(join(frozenDirectory, `${entry.tag}.sql`));
    if (createHash("sha256").update(bytes).digest("hex") !== entry.sha256)
      throw new Error("Frozen prefix copy source changed");
    writeFileSync(join(directory, `${entry.tag}.sql`), bytes);
  }
  return directory;
}
