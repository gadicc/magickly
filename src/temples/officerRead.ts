import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";
import type {
  PgDatabase,
  PgQueryResultHKT,
  PgTransactionConfig,
} from "drizzle-orm/pg-core";
import { user } from "../db/schema/auth";
import {
  templeMembershipPeriods,
  templeMemberships,
  temples,
} from "../db/schema/memberships";
import {
  templeOfficerAppointments,
  templeOfficerHistories,
  templeOfficerTerms,
} from "../db/schema/templeOfficers";
import { userProfile } from "../db/schema/userProfile";
import { isUuidV7 } from "../lib/ids";
import {
  matchesOfficerEnrollment,
  type OfficerEnrollment,
} from "./officerHistoryChange";
import {
  InvalidOfficerSqlProjection,
  officerDatabaseClock,
  officerEnrollmentFromSql,
  officerHistoryFromSql,
} from "./officerSqlRows";
import {
  type TempleOfficerHistory,
  type TempleOfficerService,
  templeEligibleOfficersAt,
  templeOfficerService,
} from "./officerTerms";
import {
  lockActorAndAuthorize,
  resolveTempleRouteId,
  templeAuthorizationFailureCode,
} from "./sql";

type OfficerTransaction = Pick<
  PgDatabase<PgQueryResultHKT>,
  "select" | "selectDistinct" | "insert" | "update" | "delete" | "execute"
>;

/** Requires real transactions and row locks; an HTTP-only database adapter is unsuitable. */
export interface OfficerSqlDatabase {
  transaction<T>(
    work: (tx: OfficerTransaction) => Promise<T>,
    config?: PgTransactionConfig,
  ): Promise<T>;
}

/** Private display data keyed by original enrollment, never an appointment authorization. */
export interface OfficerAdminMember {
  membershipId: string;
  /** Blank means the future UI must supply its localized unnamed-member placeholder. */
  displayName: string;
  motto: string | null;
  /** Exact live grant presence when queried; not a persisted active flag or a write capability. */
  currentMember: boolean;
}

/** Private administrator projection. Ordinary participant defaults must use a different minimal DTO. */
export interface OfficerAdminSnapshot {
  templeId: string;
  revision: number;
  serverTimeMs: number;
  history: {
    terms: TempleOfficerHistory["terms"];
    appointments: readonly Omit<
      TempleOfficerHistory["appointments"][number],
      "userId"
    >[];
  };
  current: readonly Omit<TempleOfficerService, "userId">[];
  /** Current choices and referenced former enrollments; never reuse for participant/default DTOs. */
  members: readonly OfficerAdminMember[];
}

/** Unauthorized and missing temples have the same outward result; no raw SQL errors are returned. */
export type OfficerReadResult =
  | { ok: true; snapshot: OfficerAdminSnapshot }
  | {
      ok: false;
      code:
        | "NOT_AUTHENTICATED"
        | "NOT_FOUND"
        | "INVALID_HISTORY"
        | "UNAVAILABLE";
    };

class InvalidOfficerHistory extends Error {}
function invalidHistory(): never {
  throw new InvalidOfficerHistory();
}
function memberLabel(
  row: {
    membershipId: string;
    userId: string;
    authUserId: string | null;
    authName: string | null;
    profileName: string | null;
    motto: string | null;
  },
  currentMember: boolean,
): OfficerAdminMember {
  if (row.authUserId !== row.userId) invalidHistory();
  return {
    membershipId: row.membershipId,
    displayName: row.profileName?.trim() || row.authName?.trim() || "",
    motto: row.motto?.trim() || null,
    currentMember,
  };
}

/**
 * The caller supplies the verified server session identity, never a body claim.
 * Temple SHARE precedes permission/counter locks, including a fresh temple with
 * no counter. All officer facts are loaded only after current authorization.
 * No grants/counters are created. The result is a snapshot at explicit database
 * time, not a cacheable promise of continuing membership or an offline grant.
 */
export function createSqlOfficerReader(database: OfficerSqlDatabase) {
  return async (
    actorId: string | null,
    routeId: string,
  ): Promise<OfficerReadResult> => {
    if (!isUuidV7(actorId) || actorId !== actorId.toLowerCase())
      return { ok: false, code: "NOT_AUTHENTICATED" };
    try {
      return await database.transaction(
        async (tx): Promise<OfficerReadResult> => {
          await tx.execute(
            sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
          );
          const templeId = await resolveTempleRouteId(tx, "temples", routeId);
          if (!templeId) return { ok: false, code: "NOT_FOUND" };
          const [parent] = await tx
            .select({ id: temples.id })
            .from(temples)
            .where(eq(temples.id, templeId))
            .for("share");
          if (!parent) return { ok: false, code: "NOT_FOUND" };
          await lockActorAndAuthorize(tx, actorId, templeId);
          const [counter] = await tx
            .select({ revision: templeOfficerHistories.revision })
            .from(templeOfficerHistories)
            .where(eq(templeOfficerHistories.templeId, templeId))
            .for("share");
          const revision = counter?.revision ?? 0;
          if (!Number.isSafeInteger(revision) || revision < 0) invalidHistory();
          const termRows = await tx
            .select()
            .from(templeOfficerTerms)
            .where(eq(templeOfficerTerms.templeId, templeId))
            .orderBy(asc(templeOfficerTerms.id));
          const appointmentRows = await tx
            .select()
            .from(templeOfficerAppointments)
            .where(eq(templeOfficerAppointments.templeId, templeId))
            .orderBy(asc(templeOfficerAppointments.id));
          if (!counter && (termRows.length || appointmentRows.length))
            invalidHistory();
          const serverTimeMs = await officerDatabaseClock(tx, templeId);
          const history = officerHistoryFromSql(termRows, appointmentRows);
          // Join retained references instead of sending an unbounded list of ID parameters.
          const periodRows = history.appointments.length
            ? await tx
                .selectDistinct({
                  membershipId: templeMembershipPeriods.membershipId,
                  userId: templeMembershipPeriods.userId,
                  templeId: templeMembershipPeriods.templeId,
                  leftAt: templeMembershipPeriods.leftAt,
                  motto: templeMembershipPeriods.motto,
                  departureDisplayName:
                    templeMembershipPeriods.departureDisplayName,
                  authUserId: user.id,
                })
                .from(templeMembershipPeriods)
                .innerJoin(
                  templeOfficerAppointments,
                  and(
                    eq(
                      templeMembershipPeriods.membershipId,
                      templeOfficerAppointments.membershipId,
                    ),
                    eq(
                      templeMembershipPeriods.userId,
                      templeOfficerAppointments.userId,
                    ),
                    eq(
                      templeMembershipPeriods.templeId,
                      templeOfficerAppointments.templeId,
                    ),
                  ),
                )
                .leftJoin(user, eq(user.id, templeMembershipPeriods.userId))
                .where(eq(templeOfficerAppointments.templeId, templeId))
            : [];
          const grantRows = history.appointments.length
            ? await tx
                .selectDistinct({
                  membershipId: templeMemberships.id,
                  userId: templeMemberships.userId,
                  templeId: templeMemberships.templeId,
                })
                .from(templeMemberships)
                .innerJoin(
                  templeOfficerAppointments,
                  and(
                    eq(
                      templeMemberships.id,
                      templeOfficerAppointments.membershipId,
                    ),
                    eq(
                      templeMemberships.userId,
                      templeOfficerAppointments.userId,
                    ),
                    eq(
                      templeMemberships.templeId,
                      templeOfficerAppointments.templeId,
                    ),
                  ),
                )
                .where(eq(templeOfficerAppointments.templeId, templeId))
            : [];
          const periods = new Map<string, OfficerEnrollment>(
            periodRows.map((row) => [
              row.membershipId,
              officerEnrollmentFromSql(row),
            ]),
          );
          const grants = new Map(
            grantRows.map((row) => [row.membershipId, row]),
          );
          // Counter SHARE serializes against departures. No holder lock is claimed
          // here: read consistency and write eligibility are different obligations.
          for (const row of history.appointments) {
            const period = periods.get(row.membershipId);
            if (!matchesOfficerEnrollment(row, templeId, period))
              invalidHistory();
            const grant = grants.get(row.membershipId);
            if (period.leftAtMs === null) {
              if (
                !grant ||
                grant.userId !== period.userId ||
                grant.templeId !== period.templeId
              )
                invalidHistory();
            } else if (grant) invalidHistory();
          }
          const activeIds = new Set(
            grantRows
              .filter((row) => periods.get(row.membershipId)?.leftAtMs === null)
              .map((row) => row.membershipId),
          );
          let current: TempleOfficerService[];
          try {
            for (const row of templeOfficerService(history, templeId)) {
              const leftAt = periods.get(row.membershipId)!.leftAtMs;
              if (
                leftAt !== null &&
                (row.endsAtMs === null || row.endsAtMs > leftAt)
              )
                invalidHistory();
            }
            current = templeEligibleOfficersAt(
              history,
              templeId,
              serverTimeMs,
              activeIds,
            );
          } catch {
            return invalidHistory();
          }
          // Always load current choices, even at revision zero. Join on the
          // original enrollment ID alone so a broken identity/closed period is
          // detected instead of silently removing that member from the choices.
          const memberRows = await tx
            .select({
              membershipId: templeMemberships.id,
              userId: templeMemberships.userId,
              templeId: templeMemberships.templeId,
              periodId: templeMembershipPeriods.membershipId,
              periodUserId: templeMembershipPeriods.userId,
              periodTempleId: templeMembershipPeriods.templeId,
              leftAt: templeMembershipPeriods.leftAt,
              motto: templeMembershipPeriods.motto,
              authUserId: user.id,
              authName: user.name,
              profileName: userProfile.displayName,
            })
            .from(templeMemberships)
            .leftJoin(
              templeMembershipPeriods,
              eq(templeMembershipPeriods.membershipId, templeMemberships.id),
            )
            .leftJoin(user, eq(user.id, templeMemberships.userId))
            .leftJoin(userProfile, eq(userProfile.userId, user.id))
            .where(eq(templeMemberships.templeId, templeId))
            .orderBy(asc(templeMemberships.id));
          const members = new Map<string, OfficerAdminMember>();
          for (const row of memberRows) {
            if (
              row.periodId !== row.membershipId ||
              row.periodUserId !== row.userId ||
              row.periodTempleId !== templeId ||
              row.leftAt !== null
            )
              invalidHistory();
            members.set(row.membershipId, memberLabel(row, true));
          }
          for (const row of periodRows) {
            // Counter SHARE keeps appointed departures coherent across these
            // reads. A rejoin has another ID and cannot relabel the old period.
            if (row.authUserId !== row.userId) invalidHistory();
            const currentMember = row.leftAt === null;
            if (members.has(row.membershipId) !== currentMember)
              invalidHistory();
            if (!currentMember)
              members.set(row.membershipId, {
                membershipId: row.membershipId,
                // Older departures have no historical profile-name snapshot.
                // Never substitute a later live name; UI uses motto/Former member.
                displayName: row.departureDisplayName?.trim() || "",
                motto: row.motto?.trim() || null,
                currentMember: false,
              });
          }
          return {
            ok: true,
            snapshot: {
              templeId,
              revision,
              serverTimeMs,
              // Do not let the browser link a former enrollment to a new
              // membership by account ID. Both lists use the period ID.
              history: {
                terms: history.terms,
                appointments: history.appointments.map(
                  ({ userId: _userId, ...appointment }) => appointment,
                ),
              },
              current: current.map(
                ({ userId: _userId, ...service }) => service,
              ),
              members: [...members.values()].sort((a, b) =>
                a.membershipId < b.membershipId
                  ? -1
                  : a.membershipId > b.membershipId
                    ? 1
                    : 0,
              ),
            },
          };
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      if (
        error instanceof InvalidOfficerHistory ||
        error instanceof InvalidOfficerSqlProjection
      )
        return { ok: false, code: "INVALID_HISTORY" };
      const code = templeAuthorizationFailureCode(error);
      if (code === "NOT_AUTHENTICATED") return { ok: false, code };
      if (code === "NOT_AUTHORIZED") return { ok: false, code: "NOT_FOUND" };
      return { ok: false, code: "UNAVAILABLE" };
    }
  };
}
