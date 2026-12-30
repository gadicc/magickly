// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { describe, expect, it } from "vitest";
import {
  appendCurrentAppUpgrade,
  currentAppMigrationEntries,
  materializeCurrentAppMigrations,
} from "./appMigrationFixtures";
import witness from "./fixtures/legacyImportPrefixV1.json";
import mainPrefix from "./fixtures/mainMigrationPrefix20261224.json";
import {
  materializeLegacyImportPrefix,
  readLegacyImportPrefix,
} from "./legacyImportPrefix";

const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const omit = ["0000_enable_uuidv7", "0025_chat_research_corpus"];

describe("deployed migrations and frozen import preservation", () => {
  it("preserves Main's exact deployed entries and bytes before appending feature steps", () => {
    const entries = currentAppMigrationEntries();
    expect(
      entries.slice(0, 32).map((entry) => ({
        ...entry,
        sha256: hash(readFileSync(`drizzle/${entry.tag}.sql`)),
      })),
    ).toEqual(mainPrefix.entries);
    const appended = entries.slice(32);
    expect(appended.map((entry) => entry.tag)).toEqual(
      Object.keys(mainPrefix.featureSql),
    );
    for (const [tag, digest] of Object.entries(mainPrefix.featureSql))
      expect(hash(readFileSync(`drizzle/${tag}.sql`))).toBe(digest);
    for (const entry of appended)
      expect(entry.when).toBeGreaterThan(mainPrefix.previousFeatureMaxWhen);
    for (let i = 1; i < entries.length; i++)
      expect(entries[i].when).toBeGreaterThan(entries[i - 1].when);
    for (const entry of entries.slice(29))
      expect(entry.when).toBeGreaterThan(witness.entries.at(-1)!.when);
    for (const entry of witness.entries.slice(0, 29))
      expect(hash(readFileSync(`drizzle/${entry.tag}.sql`))).toBe(entry.sha256);
  });

  it("keeps all thirty original SQL files and manifest independent of the app journal", () => {
    const prefix = readLegacyImportPrefix();
    expect(prefix).toHaveLength(30);
    expect(prefix.map((entry) => entry.hash)).toEqual(
      witness.entries.map((entry) => entry.sha256),
    );
    expect(prefix.at(-1)!.folderMillis).toBe(1795249530423);
    expect(currentAppMigrationEntries()[29].tag).toBe(
      "0029_research_short_pilot",
    );
  });

  it("materializes the actual current suffix after a verified historical baseline", () => {
    const root = mkdtempSync(join(tmpdir(), "magickli-app-journal-"));
    try {
      const old = materializeLegacyImportPrefix(join(root, "old"), omit);
      appendCurrentAppUpgrade(old);
      const journal = JSON.parse(
        readFileSync(join(old, "meta/_journal.json"), "utf8"),
      );
      expect(
        journal.entries.slice(-16).map((entry: { tag: string }) => entry.tag),
      ).toEqual([
        "0029_research_short_pilot",
        "0030_temple_join_codes",
        "0031_speaking_switch",
        "0032_ritual_reader_v2",
        "0033_membership_history",
        "0034_officer_history",
        "0035_membership_departure_labels",
        "0036_temple_participant_settings",
        "0037_ritual_office_mapping",
        "0038_temple_context_withdrawal",
        "0039_officer_departure_privacy",
        "0040_temple_hemisphere",
        "0041_temple_ceremonies",
        "0042_temple_ceremony_entered_forms",
        "0043_temple_ceremony_admin",
        "0044_temple_time_zone",
      ]);
      const entries = readMigrationFiles({ migrationsFolder: old });
      expect(entries.at(-1)!.hash).toBe(
        hash(readFileSync("drizzle/0044_temple_time_zone.sql")),
      );
      const fresh = materializeCurrentAppMigrations(
        join(root, "fresh"),
        omit,
        "0032_ritual_reader_v2",
      );
      expect(readMigrationFiles({ migrationsFolder: fresh })).toHaveLength(31);
      const path = join(fresh, "meta/_journal.json");
      const broken = JSON.parse(readFileSync(path, "utf8"));
      broken.entries = broken.entries.filter(
        (entry: { tag: string }) => entry.tag !== "0031_speaking_switch",
      );
      writeFileSync(path, JSON.stringify(broken));
      expect(() => appendCurrentAppUpgrade(fresh)).toThrow(
        "Migration suffix would run out of order",
      );
      expect(() =>
        materializeCurrentAppMigrations(join(root, "bad"), [
          "0031_speaking_switch",
        ]),
      ).toThrow("Unrecognized test-only migration omission");
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
