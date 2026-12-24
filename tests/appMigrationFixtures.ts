import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import witness from "./fixtures/legacyImportPrefixV1.json";

interface MigrationEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}
const allowedOmissions = ["0000_enable_uuidv7", "0025_chat_research_corpus"];

/** Actual current journal, with an explicit phase boundary and monotonic timestamp checks. */
export function currentAppMigrationEntries(
  throughTag?: string,
): MigrationEntry[] {
  const journal = JSON.parse(
    readFileSync("drizzle/meta/_journal.json", "utf8"),
  );
  const entries: MigrationEntry[] = journal.entries;
  if (
    !Array.isArray(entries) ||
    entries.some(
      (entry, index) =>
        entry.idx !== index ||
        !Number.isSafeInteger(entry.when) ||
        !/^\d{4}_[a-z0-9_]+$/.test(entry.tag) ||
        (index > 0 && entry.when <= entries[index - 1].when),
    )
  )
    throw new Error("Invalid current migration journal");
  if (throughTag === undefined) return entries;
  const index = entries.findIndex((entry) => entry.tag === throughTag);
  if (index < 0) throw new Error("Current migration phase missing");
  return entries.slice(0, index + 1);
}

/** Fresh current app schema; only the explicitly named test-engine omissions are permitted. */
export function materializeCurrentAppMigrations(
  directory: string,
  omit: readonly string[],
  throughTag?: string,
) {
  if (omit.some((tag) => !allowedOmissions.includes(tag)))
    throw new Error("Unrecognized test-only migration omission");
  const journal = JSON.parse(
    readFileSync("drizzle/meta/_journal.json", "utf8"),
  );
  const entries = currentAppMigrationEntries(throughTag).filter(
    (entry) => !omit.includes(entry.tag),
  );
  mkdirSync(directory);
  mkdirSync(join(directory, "meta"));
  writeFileSync(
    join(directory, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries }),
  );
  for (const entry of entries)
    copyFileSync(
      `drizzle/${entry.tag}.sql`,
      join(directory, `${entry.tag}.sql`),
    );
  return directory;
}

/** Append the current suffix to a verified v1 baseline or an earlier current-app phase. */
export function appendCurrentAppUpgrade(
  directory: string,
  throughTag?: string,
) {
  const path = join(directory, "meta/_journal.json");
  const selected = JSON.parse(readFileSync(path, "utf8"));
  const lastWitnessTime = witness.entries.at(-1)!.when;
  const suffix = currentAppMigrationEntries(throughTag).filter(
    (entry) => entry.when > lastWitnessTime,
  );
  const seen = new Set(
    selected.entries.map((entry: MigrationEntry) => entry.tag),
  );
  for (const entry of suffix) {
    if (seen.has(entry.tag)) continue;
    if (entry.when <= (selected.entries.at(-1)?.when ?? 0))
      throw new Error("Migration suffix would run out of order");
    // The frozen baseline has its own reader step. Local fixture indices differ
    // from the current journal; timestamps/hashes, used by Drizzle, do not.
    selected.entries.push({
      ...entry,
      idx: (selected.entries.at(-1)?.idx ?? -1) + 1,
    });
    copyFileSync(
      `drizzle/${entry.tag}.sql`,
      join(directory, `${entry.tag}.sql`),
    );
  }
  writeFileSync(path, JSON.stringify(selected));
}
