import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { temples } from "./memberships";
import { rituals } from "./rituals";

/** Current temple/ritual configuration; historical service and ceremony copies are separate records. */
export const templeRitualOfficeMappings = pgTable(
  "temple_ritual_office_mappings",
  {
    templeId: uuid("temple_id")
      .notNull()
      .references(() => temples.id, { onDelete: "cascade" }),
    ritualId: uuid("ritual_id")
      .notNull()
      .references(() => rituals.id, { onDelete: "cascade" }),
    schemaVersion: integer("schema_version").notNull().default(1),
    revision: integer("revision").notNull(),
    bindingSchemaSha256: text("binding_schema_sha256"),
    overrides: jsonb("overrides").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(
        sql`pg_catalog.date_trunc('milliseconds',pg_catalog.clock_timestamp())`,
      ),
  },
  (table) => [
    primaryKey({ columns: [table.templeId, table.ritualId] }),
    index("temple_ritual_office_mappings_ritual_idx").on(table.ritualId),
    check(
      "temple_ritual_office_mappings_version",
      sql`${table.schemaVersion}=1`,
    ),
    check("temple_ritual_office_mappings_revision", sql`${table.revision}>=1`),
    check(
      "temple_ritual_office_mappings_hash",
      sql`${table.bindingSchemaSha256} is null or ${table.bindingSchemaSha256} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      "temple_ritual_office_mappings_object",
      sql`jsonb_typeof(${table.overrides})='object' and octet_length(${table.overrides}::text)<=16384`,
    ),
    check(
      "temple_ritual_office_mappings_empty",
      sql`(${table.overrides}='{}'::jsonb)=(${table.bindingSchemaSha256} is null)`,
    ),
    check(
      "temple_ritual_office_mappings_clock",
      sql`pg_catalog.isfinite(${table.updatedAt})`,
    ),
  ],
);
