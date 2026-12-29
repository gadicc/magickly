import { sql } from "drizzle-orm";
import {
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { templeMemberships } from "./memberships";

/** Current personal preferences, never retained officer history or an access grant. */
export const templeParticipantSettings = pgTable(
  "temple_participant_settings",
  {
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => templeMemberships.id, { onDelete: "cascade" }),
    locale: text("locale").$type<"en">().notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    title: text("title"),
    pronouns: jsonb("pronouns"),
    revision: integer("revision").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(
        sql`pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp())`,
      ),
  },
  (table) => [
    primaryKey({ columns: [table.membershipId, table.locale] }),
    check("temple_participant_settings_locale", sql`${table.locale} = 'en'`),
    check(
      "temple_participant_settings_version",
      sql`${table.schemaVersion} = 1`,
    ),
    check("temple_participant_settings_revision", sql`${table.revision} >= 1`),
    check(
      "temple_participant_settings_title",
      sql`${table.title} is null or char_length(${table.title}) between 1 and 256`,
    ),
    check(
      "temple_participant_settings_pronouns",
      sql`${table.pronouns} is null or coalesce(
    jsonb_typeof(${table.pronouns}) = 'object'
    and ${table.pronouns} ?& array['subject','object','possessiveDeterminer','possessivePronoun','reflexive','verbAgreement']
    and ${table.pronouns} - array['subject','object','possessiveDeterminer','possessivePronoun','reflexive','verbAgreement'] = '{}'::jsonb
    and jsonb_typeof(${table.pronouns}->'subject') = 'string' and char_length(${table.pronouns}->>'subject') between 1 and 256
    and jsonb_typeof(${table.pronouns}->'object') = 'string' and char_length(${table.pronouns}->>'object') between 1 and 256
    and jsonb_typeof(${table.pronouns}->'possessiveDeterminer') = 'string' and char_length(${table.pronouns}->>'possessiveDeterminer') between 1 and 256
    and jsonb_typeof(${table.pronouns}->'possessivePronoun') = 'string' and char_length(${table.pronouns}->>'possessivePronoun') between 1 and 256
    and jsonb_typeof(${table.pronouns}->'reflexive') = 'string' and char_length(${table.pronouns}->>'reflexive') between 1 and 256
    and ${table.pronouns}->>'verbAgreement' in ('singular-verb','plural-verb'), false)`,
    ),
    check(
      "temple_participant_settings_clock",
      sql`pg_catalog.isfinite(${table.updatedAt})`,
    ),
  ],
);
