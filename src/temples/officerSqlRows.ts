import "server-only";

import { eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { temples } from "../db/schema/memberships";
import type {
  templeOfficerAppointments,
  templeOfficerTerms,
} from "../db/schema/templeOfficers";
import type { OfficerEnrollment } from "./officerHistoryChange";
import {
  isOfficerHistoryInstant,
  type TempleOfficerAppointment,
  type TempleOfficerHistory,
  type TempleOfficerTerm,
} from "./officerTerms";

/** Invalid typed SQL data, never a transport message containing private row values. */
export class InvalidOfficerSqlProjection extends Error {}

function exact(value: Date): number {
  if (!(value instanceof Date) || !isOfficerHistoryInstant(value.getTime()))
    throw new InvalidOfficerSqlProjection();
  return value.getTime();
}
function voidMarker(row: { voidedAt: Date | null; voidReason: string | null }) {
  return {
    ...(row.voidedAt === null ? {} : { voidedAtMs: exact(row.voidedAt) }),
    ...(row.voidReason === null ? {} : { voidReason: row.voidReason }),
  };
}

/** Deliberate domain projection shared by admin reads and publication, never whole-row audit JSON. */
export function officerHistoryFromSql(
  terms: readonly (typeof templeOfficerTerms.$inferSelect)[],
  appointments: readonly (typeof templeOfficerAppointments.$inferSelect)[],
): TempleOfficerHistory {
  return {
    terms: terms.map((row) => ({
      id: row.id,
      templeId: row.templeId,
      label: row.label,
      timeZone: row.timeZone,
      startsAtMs: exact(row.startsAt),
      endsAtMs: row.endsAt === null ? null : exact(row.endsAt),
      ...voidMarker(row),
    })),
    appointments: appointments.map((row) => ({
      id: row.id,
      termId: row.termId,
      membershipId: row.membershipId,
      userId: row.userId,
      office: row.office,
      ...(row.startsAt === null ? {} : { startsAtMs: exact(row.startsAt) }),
      ...(row.endsAt === null ? {} : { endsAtMs: exact(row.endsAt) }),
      ...(row.cancelledAt === null
        ? {}
        : { cancelledAtMs: exact(row.cancelledAt) }),
      ...voidMarker(row),
    })),
  };
}

/** A true lock flag must come from an actual identity-matched grant lock, never from a client. */
export function officerEnrollmentFromSql(
  row: {
    membershipId: string;
    userId: string;
    templeId: string;
    leftAt: Date | null;
  },
  grantLocked = false,
): OfficerEnrollment {
  return {
    membershipId: row.membershipId,
    userId: row.userId,
    templeId: row.templeId,
    leftAtMs: row.leftAt === null ? null : exact(row.leftAt),
    grantLocked,
  };
}

/** One authoritative clock sample after locking the caller's existing temple row. */
export async function officerDatabaseClock(
  tx: Pick<PgDatabase<PgQueryResultHKT>, "select">,
  templeId: string,
): Promise<number> {
  const [row] = await tx
    .select({
      nowMs:
        sql<number>`(extract(epoch from pg_catalog.date_trunc('milliseconds',pg_catalog.clock_timestamp()))*1000)::bigint`.mapWith(
          Number,
        ),
    })
    .from(temples)
    .where(eq(temples.id, templeId));
  if (!row || !isOfficerHistoryInstant(row.nowMs))
    throw new InvalidOfficerSqlProjection();
  return row.nowMs;
}

const nullableDate = (value: number | null | undefined) =>
  value === null || value === undefined ? null : new Date(value);
type TermValues = Required<
  Pick<
    typeof templeOfficerTerms.$inferInsert,
    | "label"
    | "timeZone"
    | "startsAt"
    | "endsAt"
    | "voidedAt"
    | "voidReason"
    | "updatedAt"
  >
>;
type AppointmentValues = Required<
  Pick<
    typeof templeOfficerAppointments.$inferInsert,
    | "startsAt"
    | "endsAt"
    | "cancelledAt"
    | "voidedAt"
    | "voidReason"
    | "updatedAt"
  >
>;

/** All mutable columns are explicit, including SQL NULL; immutable identity/createdAt are absent. */
export function officerTermSetValues(
  row: TempleOfficerTerm,
  nowMs: number,
): TermValues {
  return {
    label: row.label,
    timeZone: row.timeZone,
    startsAt: new Date(row.startsAtMs),
    endsAt: nullableDate(row.endsAtMs),
    voidedAt: nullableDate(row.voidedAtMs),
    voidReason: row.voidReason ?? null,
    updatedAt: new Date(nowMs),
  };
}

/** Never pass undefined to Drizzle SET, which would silently leave the old override unchanged. */
export function officerAppointmentSetValues(
  row: TempleOfficerAppointment,
  nowMs: number,
): AppointmentValues {
  return {
    startsAt: nullableDate(row.startsAtMs),
    endsAt: nullableDate(row.endsAtMs),
    cancelledAt: nullableDate(row.cancelledAtMs),
    voidedAt: nullableDate(row.voidedAtMs),
    voidReason: row.voidReason ?? null,
    updatedAt: new Date(nowMs),
  };
}

/** A new domain row gets the same sampled creation/update clock and caller-owned UUID. */
export function officerTermInsertValues(
  row: TempleOfficerTerm,
  nowMs: number,
): typeof templeOfficerTerms.$inferInsert {
  return {
    id: row.id,
    templeId: row.templeId,
    ...officerTermSetValues(row, nowMs),
    createdAt: new Date(nowMs),
  };
}

/** Person/enrollment identity comes from the validated candidate, not request fields. */
export function officerAppointmentInsertValues(
  row: TempleOfficerAppointment,
  templeId: string,
  nowMs: number,
): typeof templeOfficerAppointments.$inferInsert {
  return {
    id: row.id,
    templeId,
    termId: row.termId,
    membershipId: row.membershipId,
    userId: row.userId,
    office: row.office,
    ...officerAppointmentSetValues(row, nowMs),
    createdAt: new Date(nowMs),
  };
}
