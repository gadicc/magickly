import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { uuidV7 } from "./ids";
import { templeMembershipPeriods, temples } from "./memberships";

/** With no preference row, installation names use Northern Hemisphere seasons. */
export const templeSettings = pgTable(
  "temple_settings",
  {
    templeId: uuid("temple_id")
      .primaryKey()
      .references(() => temples.id, { onDelete: "cascade" }),
    timeZone: text("time_zone"),
    hemisphere: text("hemisphere")
      .$type<"north" | "south">()
      .notNull()
      .default("north"),
  },
  (table) => [
    check(
      "temple_settings_time_zone",
      sql`${table.timeZone} is null or (length(${table.timeZone}) between 1 and 64 and ${table.timeZone} ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$')`,
    ),
    check(
      "temple_settings_hemisphere",
      sql`${table.hemisphere} in ('north', 'south')`,
    ),
  ],
);

const instant = (name: string) => timestamp(name, { withTimezone: true });
const clock = sql`pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp())`;
const metadata = () => ({
  createdAt: instant("created_at").notNull().default(clock),
  updatedAt: instant("updated_at").notNull().default(clock),
});
const voidMarker = () => ({
  voidedAt: instant("voided_at"),
  voidReason: text("void_reason"),
});
const v7 = (name: string, column: AnyPgColumn) =>
  check(
    name,
    sql`${column} is null or (substring(${column}::text from 15 for 1) = '7' and substring(${column}::text from 20 for 1) in ('8','9','a','b'))`,
  );
const exactDate = (name: string, column: AnyPgColumn) =>
  check(
    name,
    sql`${column} is null or (pg_catalog.isfinite(${column}) and ${column} = pg_catalog.date_trunc('milliseconds', ${column}) and ${column} >= '0001-01-01 00:00:00+00'::timestamptz and ${column} < '10000-01-01 00:00:00+00'::timestamptz)`,
  );
const voidCheck = (name: string, at: AnyPgColumn, reason: AnyPgColumn) =>
  check(
    name,
    sql`(${at} is null and ${reason} is null) or (${at} is not null and ${reason} is not null and length(btrim(${reason})) between 1 and 500)`,
  );

/** Serializes officer facts and superseded-context withdrawal; neither counter grants access. */
export const templeOfficerHistories = pgTable(
  "temple_officer_histories",
  {
    templeId: uuid("temple_id")
      .primaryKey()
      .references(() => temples.id),
    revision: bigint("revision", { mode: "number" }).notNull().default(0),
    contextWithdrawalGeneration: integer("context_withdrawal_generation")
      .notNull()
      .default(0),
  },
  (table) => [
    check(
      "temple_officer_histories_revision_safe",
      sql`${table.revision} between 0 and 9007199254740991`,
    ),
    check(
      "temple_officer_histories_withdrawal_safe",
      sql`${table.contextWithdrawalGeneration} between 0 and 2147483647`,
    ),
  ],
);

/** Retained actual-date installations, including reasoned corrections to erroneous records. */
export const templeOfficerTerms = pgTable(
  "temple_officer_terms",
  {
    id: uuidV7("id").default(sql`public.uuid_generate_v7()`).primaryKey(),
    templeId: uuid("temple_id").notNull(),
    label: text("label").notNull(),
    timeZone: text("time_zone").notNull(),
    startsAt: instant("starts_at").notNull(),
    endsAt: instant("ends_at"),
    ...voidMarker(),
    ...metadata(),
  },
  (table) => [
    v7("temple_officer_terms_id_v7", table.id),
    foreignKey({
      name: "temple_officer_terms_history_fk",
      columns: [table.templeId],
      foreignColumns: [templeOfficerHistories.templeId],
    }),
    unique("temple_officer_terms_identity").on(table.id, table.templeId),
    index("temple_officer_terms_temple_start").on(
      table.templeId,
      table.startsAt,
    ),
    check(
      "temple_officer_terms_label",
      sql`length(btrim(${table.label})) > 0 and length(${table.label}) <= 120`,
    ),
    check(
      "temple_officer_terms_zone",
      sql`length(btrim(${table.timeZone})) > 0 and length(${table.timeZone}) <= 64`,
    ),
    check(
      "temple_officer_terms_interval",
      sql`${table.endsAt} is null or ${table.endsAt} > ${table.startsAt}`,
    ),
    voidCheck("temple_officer_terms_void", table.voidedAt, table.voidReason),
    ...[
      table.startsAt,
      table.endsAt,
      table.voidedAt,
      table.createdAt,
      table.updatedAt,
    ].map((column) =>
      exactDate(`temple_officer_terms_${column.name}_date`, column),
    ),
  ],
);

/** Original enrollment lineage survives grant deletion; nullable bounds inherit the term. */
export const templeOfficerAppointments = pgTable(
  "temple_officer_appointments",
  {
    id: uuidV7("id").default(sql`public.uuid_generate_v7()`).primaryKey(),
    templeId: uuid("temple_id").notNull(),
    termId: uuid("term_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    userId: uuid("user_id").notNull(),
    office: text("office").notNull(),
    startsAt: instant("starts_at"),
    endsAt: instant("ends_at"),
    cancelledAt: instant("cancelled_at"),
    ...voidMarker(),
    ...metadata(),
  },
  (table) => [
    v7("temple_officer_appointments_id_v7", table.id),
    foreignKey({
      name: "temple_officer_appointments_term_fk",
      columns: [table.termId, table.templeId],
      foreignColumns: [templeOfficerTerms.id, templeOfficerTerms.templeId],
    }),
    foreignKey({
      name: "temple_officer_appointments_enrollment_fk",
      columns: [table.membershipId, table.userId, table.templeId],
      foreignColumns: [
        templeMembershipPeriods.membershipId,
        templeMembershipPeriods.userId,
        templeMembershipPeriods.templeId,
      ],
    }),
    index("temple_officer_appointments_term").on(table.termId),
    index("temple_officer_appointments_enrollment").on(table.membershipId),
    index("temple_officer_appointments_temple").on(table.templeId),
    check(
      "temple_officer_appointments_office",
      sql`${table.office} ~ '^[a-z][A-Za-z0-9]{0,63}$'`,
    ),
    check(
      "temple_officer_appointments_interval",
      sql`${table.startsAt} is null or ${table.endsAt} is null or ${table.endsAt} > ${table.startsAt}`,
    ),
    check(
      "temple_officer_appointments_cancellation",
      sql`${table.startsAt} is null or ${table.cancelledAt} is null or ${table.cancelledAt} <= ${table.startsAt}`,
    ),
    voidCheck(
      "temple_officer_appointments_void",
      table.voidedAt,
      table.voidReason,
    ),
    ...[
      table.startsAt,
      table.endsAt,
      table.cancelledAt,
      table.voidedAt,
      table.createdAt,
      table.updatedAt,
    ].map((column) =>
      exactDate(`temple_officer_appointments_${column.name}_date`, column),
    ),
  ],
);

/** Immutable command/departure outcome; a replay never restores a graph or current access. */
export const templeOfficerHistoryEvents = pgTable(
  "temple_officer_history_events",
  {
    id: uuidV7("id").default(sql`public.uuid_generate_v7()`).primaryKey(),
    templeId: uuid("temple_id").notNull(),
    beforeRevision: bigint("before_revision", { mode: "number" }).notNull(),
    afterRevision: bigint("after_revision", { mode: "number" }).notNull(),
    kind: text("kind").$type<"command" | "departure">().notNull(),
    actorId: uuid("actor_id").references(() => user.id),
    operationId: uuid("operation_id"),
    requestHash: text("request_hash"),
    departedMembershipId: uuid("departed_membership_id"),
    note: text("note"),
    snapshotVersion: integer("snapshot_version").notNull().default(1),
    writeXid: text("write_xid")
      .notNull()
      .default(sql`pg_catalog.pg_current_xact_id()::text`),
    observedAt: instant("observed_at").notNull().default(clock),
  },
  (table) => [
    v7("temple_officer_history_events_id_v7", table.id),
    foreignKey({
      name: "temple_officer_events_history_fk",
      columns: [table.templeId],
      foreignColumns: [templeOfficerHistories.templeId],
    }),
    v7("temple_officer_history_events_operation_v7", table.operationId),
    foreignKey({
      name: "temple_officer_events_departure_fk",
      columns: [table.departedMembershipId],
      foreignColumns: [templeMembershipPeriods.membershipId],
    }),
    uniqueIndex("temple_officer_history_events_operation").on(
      table.operationId,
    ),
    uniqueIndex("temple_officer_history_events_departure").on(
      table.departedMembershipId,
    ),
    uniqueIndex("temple_officer_history_events_positive_edge")
      .on(table.templeId, table.afterRevision)
      .where(sql`${table.afterRevision} > ${table.beforeRevision}`),
    index("temple_officer_history_events_temple").on(
      table.templeId,
      table.observedAt,
      table.id,
    ),
    check(
      "temple_officer_history_events_edge",
      sql`${table.beforeRevision} between 0 and 9007199254740991 and ${table.afterRevision} between ${table.beforeRevision} and 9007199254740991 and ${table.afterRevision} <= ${table.beforeRevision} + 1`,
    ),
    check(
      "temple_officer_history_events_kind",
      sql`(${table.kind} = 'command' and ${table.actorId} is not null and ${table.operationId} is not null and ${table.requestHash} ~ '^[0-9a-f]{64}$' and ${table.requestHash} is not null and ${table.departedMembershipId} is null) or (${table.kind} = 'departure' and ${table.actorId} is null and ${table.operationId} is null and ${table.requestHash} is null and ${table.departedMembershipId} is not null and ${table.afterRevision} = ${table.beforeRevision} + 1)`,
    ),
    check(
      "temple_officer_history_events_note",
      sql`${table.note} is null or length(${table.note}) <= 500`,
    ),
    check(
      "temple_officer_history_events_snapshot",
      sql`${table.snapshotVersion} = 1`,
    ),
    check(
      "temple_officer_history_events_xid",
      sql`${table.writeXid} ~ '^[0-9]{1,20}$'`,
    ),
    exactDate("temple_officer_history_events_observed_date", table.observedAt),
  ],
);

/** Trigger-owned bounded snapshots; normalized children impose no aggregate departure-audit cap. */
export const templeOfficerHistoryEventChanges = pgTable(
  "temple_officer_history_event_changes",
  {
    eventId: uuid("event_id").notNull(),
    entityKind: text("entity_kind").$type<"term" | "appointment">().notNull(),
    entityId: uuid("entity_id").notNull(),
    before: jsonb("before"),
    after: jsonb("after").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.entityKind, table.entityId] }),
    foreignKey({
      name: "temple_officer_changes_event_fk",
      columns: [table.eventId],
      foreignColumns: [templeOfficerHistoryEvents.id],
    }),
    v7("temple_officer_history_event_changes_entity_v7", table.entityId),
    check(
      "temple_officer_history_event_changes_kind",
      sql`${table.entityKind} in ('term','appointment')`,
    ),
    check(
      "temple_officer_history_event_changes_cells",
      sql`(${table.before} is null or (jsonb_typeof(${table.before}) = 'object' and octet_length(${table.before}::text) <= 16384)) and jsonb_typeof(${table.after}) = 'object' and octet_length(${table.after}::text) <= 16384`,
    ),
  ],
);
