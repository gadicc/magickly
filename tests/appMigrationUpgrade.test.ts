// @vitest-environment node

import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it, vi } from "vitest";
import { createUuidV7 } from "../src/lib/ids";
import { captureLegacyImportCatalog } from "../src/migration/legacyImportCatalog";
import { LEGACY_IMPORT_TABLES } from "../src/migration/legacyImportRows";
import {
  appendCurrentAppUpgrade,
  materializeCurrentAppMigrations,
} from "./appMigrationFixtures";
import { materializeLegacyImportPrefix } from "./legacyImportPrefix";
import { LOADED_TEST_TIMEOUT } from "./loadBudget";

vi.mock("server-only", () => ({}));

// Two complete migration paths plus independent catalog captures: 2.9 s alone,
// 4.9 s in the 63-file related run (27 November 2026), before coverage. Engines
// run sequentially and close between paths to avoid retaining two WASM heaps.
it(
  "reaches the same current catalog from fresh Main and a populated frozen baseline",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "magickli-merged-upgrade-"));
    const handles: Awaited<ReturnType<typeof createMemoryPgliteHarness>>[] = [];
    try {
      const omit = ["0000_enable_uuidv7", "0025_chat_research_corpus"];
      const freshFolder = materializeCurrentAppMigrations(
        join(root, "fresh"),
        omit,
      );
      const upgradeFolder = materializeLegacyImportPrefix(
        join(root, "upgrade"),
        omit,
      );
      const comments = `select classoid::regclass::text as kind,pg_describe_object(classoid,objoid,objsubid) as object,description
      from pg_description where (classoid='pg_class'::regclass and objoid in (select oid from pg_class where relnamespace='public'::regnamespace))
      or (classoid='pg_proc'::regclass and objoid in (select oid from pg_proc where pronamespace='public'::regnamespace)) order by kind,object`;
      const fresh = await createMemoryPgliteHarness({ schema: {} });
      handles.push(fresh);
      await migrate(drizzle(fresh.client), { migrationsFolder: freshFolder });
      await fresh.client.exec("set search_path = pg_catalog, public, pg_temp");
      const expected = await captureLegacyImportCatalog(drizzle(fresh.client));
      const expectedComments = (await fresh.client.query(comments)).rows;
      // Release the first engine before initializing the other migration path.
      await fresh.close();
      handles.pop();
      const upgraded = await createMemoryPgliteHarness({ schema: {} });
      handles.push(upgraded);
      await migrate(drizzle(upgraded.client), {
        migrationsFolder: upgradeFolder,
      });
      // Compare the real frozen DDL to every importer column, not only table names.
      const normalizeType = (value: string) =>
        value
          .toLowerCase()
          .replaceAll('"', "")
          .replace(/^public\./, "")
          .replaceAll("character varying", "varchar")
          .replaceAll("timestamp without time zone", "timestamp")
          .replace(/\s+/g, "");
      const columns = (
        await upgraded.client.query<{
          table_name: string;
          column_name: string;
          position: number;
          type_name: string;
          not_null: boolean;
        }>(`select c.relname as table_name,a.attname as column_name,a.attnum as position,
      pg_catalog.format_type(a.atttypid,a.atttypmod) as type_name,a.attnotnull as not_null
      from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid=a.attrelid
      where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped
      order by c.relname,a.attnum`)
      ).rows;
      for (const [name, table] of Object.entries(LEGACY_IMPORT_TABLES)) {
        const actual = columns
          .filter((column) => column.table_name === name)
          .map((column) => ({
            name: column.column_name,
            type: normalizeType(column.type_name),
            notNull: column.not_null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        const expected = Object.values(getTableColumns(table))
          .map((column) => ({
            name: column.name,
            type: normalizeType(column.getSQLType()),
            notNull: column.notNull,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        expect(
          actual.map((column) => column.name),
          name,
        ).toEqual(expected.map((column) => column.name));
        for (let i = 0; i < expected.length; i++)
          expect(
            actual[i],
            `${name}.${expected[i].name}: ${JSON.stringify({ actual: actual[i], expected: expected[i] })}`,
          ).toEqual(expected[i]);
      }
      // ALTER ADD appends physical columns; Drizzle can declare them elsewhere.
      // Imports/reconciliation use explicit column names. Pin physical positions
      // separately while comparing every semantic column above without reordering it.
      const frozenColumns = columns.filter((column) =>
        Object.hasOwn(LEGACY_IMPORT_TABLES, column.table_name),
      );
      const columnHash = createHash("sha256")
        .update(JSON.stringify(frozenColumns))
        .digest("hex");
      expect(columnHash).toBe(
        "76983c8a23f0e55824657e872470b44e9294c7ea1f9a7b5ca6f0231de059470d",
      );
      const userId = createUuidV7(),
        templeId = createUuidV7();
      await upgraded.client.query(
        "insert into public.auth_user(id,name,email) values($1,'Synthetic imported admin',$2)",
        [userId, `${userId}@example.invalid`],
      );
      await upgraded.client.query(
        "insert into public.temples(id,name,slug) values($1,'Synthetic imported temple',$2)",
        [templeId, `migration-${templeId}`],
      );
      await upgraded.client.query(
        "insert into public.temple_invites(temple_id,join_pass) values($1,'synthetic-old-code')",
        [templeId],
      );
      appendCurrentAppUpgrade(upgradeFolder);
      await migrate(drizzle(upgraded.client), {
        migrationsFolder: upgradeFolder,
      });
      const code = (
        await upgraded.client.query<{ join_pass: string }>(
          "select join_pass from public.temple_invites where temple_id=$1",
          [templeId],
        )
      ).rows[0].join_pass;
      expect(code).not.toBe("synthetic-old-code");
      expect(code).toMatch(
        /^[0-9a-hjkmnp-tv-z]{5}(?:-[0-9a-hjkmnp-tv-z]{5}){3}$/,
      );
      for (const handle of handles)
        await handle.client.exec(
          "set search_path = pg_catalog, public, pg_temp",
        );
      const actual = await captureLegacyImportCatalog(drizzle(upgraded.client));
      // Catalog evidence excludes data and the separate journal schema, and includes
      // real constraints/indexes, functions, triggers, ownership and privileges.
      expect(actual.snapshot).toEqual(expected.snapshot);
      expect((await upgraded.client.query(comments)).rows).toEqual(
        expectedComments,
      );
    } finally {
      const closed = await Promise.allSettled(
        handles.map((handle) => handle.close()),
      );
      rmSync(root, { recursive: true });
      const failure = closed.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
    }
  },
  LOADED_TEST_TIMEOUT,
);
