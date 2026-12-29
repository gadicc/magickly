import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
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
import type { LegacyAliasKey } from "../legacyIds";
import { user } from "./auth";
import { uuidV7 } from "./ids";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const history = () => ({
  createdAt: instant("created_at"),
  updatedAt: instant("updated_at"),
  legacySyncUpdatedAtMilliseconds: bigint(
    "legacy_sync_updated_at_milliseconds",
    {
      mode: "number",
    },
  ),
});
const v7 = (name: string, id: AnyPgColumn) =>
  check(
    name,
    sql`substring(${id}::text from 15 for 1) = '7' and substring(${id}::text from 20 for 1) in ('8', '9', 'a', 'b')`,
  );

/** Group names are labels, not unique identifiers or sources of permissions. */
export const userGroups = pgTable(
  "user_groups",
  {
    id: uuidV7("id").primaryKey(),
    name: text("name").notNull(),
    ...history(),
  },
  (table) => [v7("user_groups_id_v7", table.id)],
);

/** An admin-only edge is valid; effective admin access is evaluated by the existing policy. */
export const userGroupGrants = pgTable(
  "user_group_grants",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    groupId: uuid("group_id")
      .notNull()
      .references(() => userGroups.id),
    member: boolean("member").notNull().default(false),
    admin: boolean("admin").notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.groupId] }),
    index("user_group_grants_group_idx").on(table.groupId),
    check(
      "user_group_grants_has_grant",
      sql`${table.member} or ${table.admin}`,
    ),
  ],
);

/** Protected source evidence, including duplicate entries and absent versus empty arrays. */
export const legacyUserGroupGrants = pgTable("legacy_user_group_grants", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => user.id),
  groupIdsPresent: boolean("group_ids_present").notNull(),
  groupAdminIdsPresent: boolean("group_admin_ids_present").notNull(),
  groupReferences: jsonb("group_references")
    .$type<LegacyAliasKey[]>()
    .notNull(),
  groupAdminReferences: jsonb("group_admin_references")
    .$type<LegacyAliasKey[]>()
    .notNull(),
  importedAt: instant("imported_at").notNull(),
});

/** Ordinary temple metadata excludes invitation material. Unknown historical creators stay null. */
export const temples = pgTable(
  "temples",
  {
    id: uuidV7("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdById: uuid("created_by_id").references(() => user.id),
    ...history(),
  },
  (table) => [
    v7("temples_id_v7", table.id),
    // Preserve the original URL spelling while refusing normalized collisions.
    uniqueIndex("temples_slug_normalized_unique").on(
      sql`lower(btrim(${table.slug}))`,
    ),
    check("temples_slug_nonempty", sql`length(btrim(${table.slug})) > 0`),
    index("temples_created_by_idx").on(table.createdById),
  ],
);

/** Admin-only read/share configuration; current join codes are server-generated. */
export const templeInvites = pgTable("temple_invites", {
  templeId: uuid("temple_id")
    .primaryKey()
    .references(() => temples.id),
  joinPass: text("join_pass").notNull(),
});

/** Grade zero is valid. No grade, admin or creation-time inference occurs during import. */
export const templeMemberships = pgTable(
  "temple_memberships",
  {
    id: uuidV7("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    templeId: uuid("temple_id")
      .notNull()
      .references(() => temples.id),
    grade: integer("grade").notNull(),
    admin: boolean("admin").notNull().default(false),
    motto: text("motto"),
    addedAt: instant("added_at").notNull(),
    memberSince: instant("member_since"),
    ...history(),
  },
  (table) => [
    v7("temple_memberships_id_v7", table.id),
    uniqueIndex("temple_memberships_user_temple_unique").on(
      table.userId,
      table.templeId,
    ),
    index("temple_memberships_temple_idx").on(table.templeId),
    check("temple_memberships_grade_nonnegative", sql`${table.grade} >= 0`),
  ],
);

/**
 * Retained enrollment facts, never an authorization source. The original grant
 * ID survives deletion; a rejoin creates a different grant and period. Capture
 * triggers maintain the latest metadata snapshot, not a per-field audit.
 */
export const templeMembershipPeriods = pgTable(
  "temple_membership_periods",
  {
    // Deliberately no FK to the deletable active temple_memberships row.
    membershipId: uuid("membership_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    templeId: uuid("temple_id")
      .notNull()
      .references(() => temples.id),
    /** NULL means actual entry was unknown when existing membership was observed. */
    enteredAt: instant("entered_at"),
    /** Actual departure, not a scheduled expiry or a source of current grants. */
    leftAt: instant("left_at"),
    /** Visible name captured at departure; NULL means an older/uncaptured name is unknown. */
    departureDisplayName: text("departure_display_name"),
    recordedAt: instant("recorded_at").notNull(),
    grade: integer("grade").notNull(),
    admin: boolean("admin").notNull(),
    motto: text("motto"),
    addedAt: instant("added_at").notNull(),
    memberSince: instant("member_since"),
    ...history(),
  },
  (table) => [
    v7("temple_membership_periods_id_v7", table.membershipId),
    unique("temple_membership_periods_identity").on(
      table.membershipId,
      table.userId,
      table.templeId,
    ),
    check(
      "temple_membership_periods_grade_nonnegative",
      sql`${table.grade} >= 0`,
    ),
    check(
      "temple_membership_periods_dates",
      sql`pg_catalog.isfinite(${table.recordedAt})
        and (${table.enteredAt} is null or (pg_catalog.isfinite(${table.enteredAt}) and ${table.enteredAt} <= ${table.recordedAt}))
        and (${table.leftAt} is null or (pg_catalog.isfinite(${table.leftAt}) and ${table.recordedAt} <= ${table.leftAt}))`,
    ),

    check(
      "temple_membership_periods_departure_label_closed",
      sql`${table.departureDisplayName} is null or ${table.leftAt} is not null`,
    ),
    uniqueIndex("temple_membership_periods_open_unique")
      .on(table.userId, table.templeId)
      .where(sql`${table.leftAt} is null`),
    index("temple_membership_periods_temple_idx").on(
      table.templeId,
      table.leftAt,
    ),
    index("temple_membership_periods_user_idx").on(table.userId),
  ],
);

/**
 * Failed join-code lookups (plan 098): one row per account, reused each
 * UTC day, as `chat_daily_usage` is. An attempt is reserved before the
 * lookup and given back when the code matched, so the count is of misses
 * and may fall back to zero.
 */
export const templeJoinFailures = pgTable(
  "temple_join_failures",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    failures: integer("failures").notNull(),
  },
  (table) => [
    check("temple_join_failures_nonnegative", sql`${table.failures} >= 0`),
  ],
);
