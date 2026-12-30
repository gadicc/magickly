import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import {
  CEREMONY_LABEL_CONTROL_PATTERN,
  CEREMONY_LABEL_MAX_LENGTH,
} from "../../temples/ceremonyLabels";
import { templeMembershipPeriods } from "./memberships";
import { rituals } from "./rituals";
import { templeOfficerHistories } from "./templeOfficers";

const v7 = (name: string, column: AnyPgColumn) =>
  check(
    name,
    sql`substring(${column}::text from 15 for 1) = '7' and substring(${column}::text from 20 for 1) in ('8','9','a','b')`,
  );
const hash = (name: string, column: AnyPgColumn) =>
  check(name, sql`${column} ~ '^[0-9a-f]{64}$'`);
const positive = (name: string, column: AnyPgColumn) =>
  check(name, sql`${column} between 1 and 2147483647`);
const lineageRolePattern = "^[A-Za-z][A-Za-z0-9]*$";
/** Accepted ASCII roles have identical bytea/UTF8 bytes; CASE preserves CHECK errors for invalid roles. */
const lineageRoleKey = () =>
  text("role_key")
    .notNull()
    .generatedAlwaysAs(
      sql`case when "role" ~ ${lineageRolePattern} then pg_catalog.encode(pg_catalog.sha256("role"::bytea), 'hex') else '' end`.inlineParams(),
    );

/** Consent fact only. Effective permission additionally requires current open enrollment. */
export const templeCeremonyConsents = pgTable(
  "temple_ceremony_consents",
  {
    membershipId: uuid("membership_id").primaryKey(),
    userId: uuid("user_id").notNull(),
    templeId: uuid("temple_id")
      .notNull()
      .references(() => templeOfficerHistories.templeId),
    allowed: boolean("allowed").notNull(),
    noticeVersion: integer("notice_version"),
    revision: integer("revision").notNull(),
  },
  (table) => [
    foreignKey({
      name: "temple_ceremony_consents_enrollment_fk",
      columns: [table.membershipId, table.userId, table.templeId],
      foreignColumns: [
        templeMembershipPeriods.membershipId,
        templeMembershipPeriods.userId,
        templeMembershipPeriods.templeId,
      ],
    }),
    v7("temple_ceremony_consents_id_v7", table.membershipId),
    positive("temple_ceremony_consents_revision", table.revision),
    check(
      "temple_ceremony_consents_notice",
      sql`(${table.allowed} and ${table.noticeVersion} = 1 and ${table.noticeVersion} is not null) or (not ${table.allowed} and ${table.noticeVersion} is null)`,
    ),
  ],
);

/** Pointer setup and separately projected private occasion forms, sharing one head CAS. */
export const templeCeremonies = pgTable(
  "temple_ceremonies",
  {
    id: uuid("id").primaryKey(),
    templeId: uuid("temple_id")
      .notNull()
      .references(() => templeOfficerHistories.templeId),
    ritualId: uuid("ritual_id")
      .notNull()
      .references(() => rituals.id),
    createRequestHash: text("create_request_hash").notNull(),
    headVersion: integer("head_version").notNull(),
    latestRevision: integer("latest_revision").notNull(),
    label: text("label"),
    draftContentSha256: text("draft_content_sha256").notNull(),
    performanceInstantMs: bigint("performance_instant_ms", {
      mode: "number",
    }).notNull(),
    timeZone: text("time_zone").notNull(),
    bindings: jsonb("bindings").notNull(),
    enteredForms: jsonb("entered_forms").notNull().default(sql`'{}'::jsonb`),
  },
  (table) => [
    v7("temple_ceremonies_id_v7", table.id),
    hash("temple_ceremonies_create_hash", table.createRequestHash),
    hash("temple_ceremonies_content_hash", table.draftContentSha256),
    positive("temple_ceremonies_head_version", table.headVersion),
    check(
      "temple_ceremonies_latest_revision",
      sql`${table.latestRevision} between 0 and 2147483647`,
    ),
    check(
      "temple_ceremonies_instant",
      sql`${table.performanceInstantMs} between -62135596800000 and 253402300799999`,
    ),
    check(
      "temple_ceremonies_zone",
      sql`char_length(${table.timeZone}) between 1 and 64`,
    ),
    check(
      "temple_ceremonies_bindings",
      sql`jsonb_typeof(${table.bindings}) = 'array' and jsonb_array_length(${table.bindings}) <= 64 and octet_length(${table.bindings}::text) <= 8388608`,
    ),
    check(
      "temple_ceremonies_entered_forms",
      sql`jsonb_typeof(${table.enteredForms}) = 'object' and jsonb_array_length(jsonb_path_query_array(${table.enteredForms}, '$.*')) <= 64 and octet_length(${table.enteredForms}::text) <= 1048576`,
    ),
    check(
      "temple_ceremonies_privacy_capacity",
      sql`${table.headVersion}::bigint + jsonb_array_length(jsonb_path_query_array(${table.enteredForms}, '$.*'))::bigint + (case when ${table.label} is null then 0 else 1 end)::bigint <= 2147483647`,
    ),
    check(
      "temple_ceremonies_label",
      sql`${table.label} is null or (char_length(${table.label}) between 1 and ${CEREMONY_LABEL_MAX_LENGTH} and ${table.label} !~ E${CEREMONY_LABEL_CONTROL_PATTERN})`.inlineParams(),
    ),
    check(
      "temple_ceremonies_entered_correspondence",
      // CASE keeps keyvalue evaluation inside the object branch before CHECK refusal.
      sql`case when jsonb_typeof(${table.enteredForms}) = 'object' then jsonb_path_query_array(${table.bindings}, '$[*] ? (@.kind=="entered").entryId') @> jsonb_path_query_array(${table.enteredForms}, '$.keyvalue().key') and jsonb_path_query_array(${table.enteredForms}, '$.keyvalue().key') @> jsonb_path_query_array(${table.bindings}, '$[*] ? (@.kind=="entered").entryId') else false end`,
    ),
    index("temple_ceremonies_ritual_idx").on(table.ritualId),
    index("temple_ceremonies_temple_date_idx").on(
      table.templeId,
      table.performanceInstantMs,
      table.id,
    ),
  ],
);

/** Immutable receipt and pin metadata; no copied wording, nonce or private-command fingerprint. */
export const templeCeremonyRevisions = pgTable(
  "temple_ceremony_revisions",
  {
    ceremonyId: uuid("ceremony_id")
      .notNull()
      .references(() => templeCeremonies.id),
    revision: integer("revision").notNull(),
    operationId: uuid("operation_id").notNull(),
    requestHash: text("request_hash").notNull(),
    contentSha256: text("content_sha256").notNull(),
    // Server-only identity; physical ritual purge explicitly deletes ceremonies first.
    artifactId: uuid("artifact_id").notNull(),
    payloadSha256: text("payload_sha256").notNull(),
    performanceInstantMs: bigint("performance_instant_ms", {
      mode: "number",
    }).notNull(),
    timeZone: text("time_zone").notNull(),
    createdXid: text("created_xid")
      .notNull()
      .default(sql`pg_catalog.pg_current_xact_id()::text`),
  },
  (table) => [
    primaryKey({ columns: [table.ceremonyId, table.revision] }),
    unique("temple_ceremony_revisions_operation").on(table.operationId),
    v7("temple_ceremony_revisions_operation_v7", table.operationId),
    positive("temple_ceremony_revisions_number", table.revision),
    check(
      "temple_ceremony_revisions_instant",
      sql`${table.performanceInstantMs} between -62135596800000 and 253402300799999`,
    ),
    check(
      "temple_ceremony_revisions_zone",
      sql`char_length(${table.timeZone}) between 1 and 64`,
    ),
    hash("temple_ceremony_revisions_request_hash", table.requestHash),
    hash("temple_ceremony_revisions_content_hash", table.contentSha256),
    hash("temple_ceremony_revisions_payload_hash", table.payloadSha256),
    check(
      "temple_ceremony_revisions_xid",
      sql`${table.createdXid} ~ '^[0-9]{1,20}$'`,
    ),
  ],
);

/** Clearing source erases wording and nonce irreversibly; the keyed row remains as a tombstone. */
export const templeCeremonyPayloads = pgTable(
  "temple_ceremony_payloads",
  {
    ceremonyId: uuid("ceremony_id").notNull(),
    revision: integer("revision").notNull(),
    source: text("source"),
  },
  (table) => [
    primaryKey({ columns: [table.ceremonyId, table.revision] }),
    foreignKey({
      name: "temple_ceremony_payloads_revision_fk",
      columns: [table.ceremonyId, table.revision],
      foreignColumns: [
        templeCeremonyRevisions.ceremonyId,
        templeCeremonyRevisions.revision,
      ],
    }),
    // Existing4MiB source bounds all ASCII role keys;64 bounded form bundles and
    // fixed JSON overhead fit in another4MiB. Runtime uses the tighter owned schema.
    check(
      "temple_ceremony_payloads_bytes",
      sql`${table.source} is null or octet_length(${table.source}) <= 8388608`,
    ),
  ],
);

/** Only actual member-copy lineage, removed with source; no FK to mutable live grants/settings. */
export const templeCeremonyLineage = pgTable(
  "temple_ceremony_lineage",
  {
    ceremonyId: uuid("ceremony_id").notNull(),
    revision: integer("revision").notNull(),
    role: text("role").notNull(),
    roleKey: lineageRoleKey(),
    membershipId: uuid("membership_id").notNull(),
    settingsRevision: integer("settings_revision").notNull(),
  },
  (table) => [
    primaryKey({
      name: "temple_ceremony_lineage_role_key_pk",
      columns: [table.ceremonyId, table.revision, table.roleKey],
    }),
    foreignKey({
      name: "temple_ceremony_lineage_payload_fk",
      columns: [table.ceremonyId, table.revision],
      foreignColumns: [
        templeCeremonyPayloads.ceremonyId,
        templeCeremonyPayloads.revision,
      ],
    }),
    v7("temple_ceremony_lineage_member_v7", table.membershipId),
    positive(
      "temple_ceremony_lineage_settings_revision",
      table.settingsRevision,
    ),
    check(
      "temple_ceremony_lineage_role",
      sql`${table.role} ~ ${lineageRolePattern}`.inlineParams(),
    ),
    index("temple_ceremony_lineage_member_idx").on(table.membershipId),
  ],
);

/** Actual entered-value erasure links; no forms or FK to a mutable person/guest record. */
export const templeCeremonyEnteredLineage = pgTable(
  "temple_ceremony_entered_lineage",
  {
    ceremonyId: uuid("ceremony_id").notNull(),
    revision: integer("revision").notNull(),
    role: text("role").notNull(),
    roleKey: lineageRoleKey(),
    entryId: uuid("entry_id").notNull(),
  },
  (table) => [
    primaryKey({
      name: "temple_ceremony_entered_lineage_role_key_pk",
      columns: [table.ceremonyId, table.revision, table.roleKey],
    }),
    foreignKey({
      name: "temple_ceremony_entered_lineage_payload_fk",
      columns: [table.ceremonyId, table.revision],
      foreignColumns: [
        templeCeremonyPayloads.ceremonyId,
        templeCeremonyPayloads.revision,
      ],
    }),
    v7("temple_ceremony_entered_lineage_entry_v7", table.entryId),
    check(
      "temple_ceremony_entered_lineage_role",
      sql`${table.role} ~ ${lineageRolePattern}`.inlineParams(),
    ),
    index("temple_ceremony_entered_lineage_entry_idx").on(
      table.ceremonyId,
      table.entryId,
    ),
  ],
);
