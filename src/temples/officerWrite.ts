import "server-only";

import { createHash } from "node:crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  templeMembershipPeriods,
  templeMemberships,
  temples,
} from "../db/schema/memberships";
import {
  templeOfficerAppointments,
  templeOfficerHistories,
  templeOfficerHistoryEvents,
  templeOfficerTerms,
} from "../db/schema/templeOfficers";
import { isUuidV7 } from "../lib/ids";
import {
  buildOfficerCandidate,
  InvalidOfficerCandidate,
} from "./officerCandidate";
import {
  InvalidOfficerCommand,
  OFFICER_BATCH_MAX_BYTES,
  parseOfficerBatch,
} from "./officerCommands";
import type { OfficerSqlDatabase } from "./officerRead";
import {
  InvalidOfficerSqlProjection,
  officerAppointmentInsertValues,
  officerAppointmentSetValues,
  officerDatabaseClock,
  officerEnrollmentFromSql,
  officerHistoryFromSql,
  officerTermInsertValues,
  officerTermSetValues,
} from "./officerSqlRows";
import { templeOfficerService } from "./officerTerms";
import {
  lockActorAndAuthorize,
  resolveTempleRouteId,
  templeAuthorizationFailureCode,
} from "./sql";

type FailureCode =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "OPERATION_CONFLICT"
  | "REVISION_CHANGED"
  | "REVISION_EXHAUSTED"
  | InvalidOfficerCandidate["code"]
  | "UNAVAILABLE";

/** An immutable outcome, not a current roster or a promise of continuing access. */
export type OfficerWriteResult =
  | {
      ok: true;
      templeId: string;
      eventId: string;
      beforeRevision: number;
      afterRevision: number;
      replayed: boolean;
    }
  | { ok: false; code: FailureCode };

class OfficerWriteFailure extends Error {
  constructor(readonly code: FailureCode) {
    super(code);
  }
}
function fail(code: FailureCode): never {
  throw new OfficerWriteFailure(code);
}
const canonical = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();
function revision(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) fail("INVALID_HISTORY");
  return value;
}
function failureCode(error: unknown): FailureCode {
  if (error instanceof OfficerWriteFailure) return error.code;
  if (error instanceof InvalidOfficerCommand) return "INVALID_REQUEST";
  if (error instanceof InvalidOfficerCandidate) return error.code;
  if (error instanceof InvalidOfficerSqlProjection) return "INVALID_HISTORY";
  const authorization = templeAuthorizationFailureCode(error);
  if (authorization === "NOT_AUTHENTICATED") return authorization;
  if (authorization === "NOT_AUTHORIZED") return "NOT_FOUND";
  const seen = new Set<unknown>();
  let current = error;
  for (
    let i = 0;
    i < 5 && current && typeof current === "object" && !seen.has(current);
    i++
  ) {
    seen.add(current);
    const row = current as Record<string, unknown>;
    const constraint = row.constraint ?? row.constraint_name;
    if (row.code === "23505") {
      if (
        constraint === "temple_officer_terms_pkey" ||
        constraint === "temple_officer_appointments_pkey" ||
        constraint === "temple_officer_terms_identity"
      )
        return "TARGET_EXISTS";
      if (constraint === "temple_officer_history_events_operation")
        return "OPERATION_CONFLICT";
    }
    current = row.cause;
  }
  // Includes lock/deadlock rollback and unknown COMMIT acknowledgement.
  return "UNAVAILABLE";
}

/**
 * Publish exactly one parsed roster batch per READ COMMITTED transaction.
 * The callback supplies the verified server session; body identity is only an
 * account-switch precondition. Retry an unknown outcome with the unchanged
 * operation/body. Replays still require current administrator authorization,
 * so a later revocation may prevent confirmation of an earlier committed write.
 * SQL triggers alone produce audit snapshots. No transport or UI is activated.
 */
export function createSqlOfficerWriter(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  return async (input: unknown): Promise<OfficerWriteResult> => {
    try {
      const request = parseOfficerBatch(input);
      const actorId = await getVerifiedActorId();
      if (!canonical(actorId)) fail("NOT_AUTHENTICATED");
      if (actorId !== request.expectedActorId) fail("ACCOUNT_CHANGED");
      return await database.transaction(
        async (tx): Promise<OfficerWriteResult> => {
          await tx.execute(
            sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
          );
          const templeId = await resolveTempleRouteId(
            tx,
            "temples",
            request.templeId,
          );
          if (!templeId) fail("NOT_FOUND");
          const [parent] = await tx
            .select({ id: temples.id })
            .from(temples)
            .where(eq(temples.id, templeId))
            .for("no key update");
          if (!parent) fail("NOT_FOUND");
          await lockActorAndAuthorize(tx, actorId, templeId);
          const serialized = JSON.stringify({ ...request, templeId });
          if (Buffer.byteLength(serialized, "utf8") > OFFICER_BATCH_MAX_BYTES)
            fail("INVALID_REQUEST");
          const requestHash = createHash("sha256")
            .update(serialized, "utf8")
            .digest("hex");

          // Two-key namespace ("OFFR"); collisions only serialize unrelated requests.
          await tx.execute(
            sql`select pg_catalog.pg_advisory_xact_lock(${0x4f464652}::integer,pg_catalog.hashtext(${request.operationId}::text))`,
          );
          // A separate RC statement sees a receipt committed while waiting above.
          const [receipt] = await tx
            .select({
              id: templeOfficerHistoryEvents.id,
              templeId: templeOfficerHistoryEvents.templeId,
              actorId: templeOfficerHistoryEvents.actorId,
              kind: templeOfficerHistoryEvents.kind,
              requestHash: templeOfficerHistoryEvents.requestHash,
              beforeRevision: templeOfficerHistoryEvents.beforeRevision,
              afterRevision: templeOfficerHistoryEvents.afterRevision,
            })
            .from(templeOfficerHistoryEvents)
            .where(
              eq(templeOfficerHistoryEvents.operationId, request.operationId),
            );
          if (receipt) {
            if (
              receipt.kind !== "command" ||
              receipt.actorId !== actorId ||
              receipt.templeId !== templeId ||
              receipt.requestHash !== requestHash
            )
              fail("OPERATION_CONFLICT");
            return {
              ok: true,
              templeId,
              eventId: receipt.id,
              beforeRevision: revision(receipt.beforeRevision),
              afterRevision: revision(receipt.afterRevision),
              replayed: true,
            };
          }

          const targets = request.operations
            .filter((operation) => operation.kind === "appoint")
            .map((operation) => operation.membershipId);
          const existingHolders = tx
            .select({ id: templeOfficerAppointments.membershipId })
            .from(templeOfficerAppointments)
            .where(
              and(
                eq(templeOfficerAppointments.templeId, templeId),
                isNull(templeOfficerAppointments.voidedAt),
                isNull(templeOfficerAppointments.cancelledAt),
              ),
            );
          const heldGrants = await tx
            .select({
              membershipId: templeMemberships.id,
              userId: templeMemberships.userId,
              templeId: templeMemberships.templeId,
            })
            .from(templeMemberships)
            .where(
              and(
                eq(templeMemberships.templeId, templeId),
                or(
                  inArray(templeMemberships.id, existingHolders),
                  inArray(templeMemberships.id, targets),
                ),
              ),
            )
            .orderBy(asc(templeMemberships.id))
            .for("key share", { of: templeMemberships });
          const locked = new Map(
            heldGrants.map((row) => [row.membershipId, row]),
          );
          let [counter] = await tx
            .select({ revision: templeOfficerHistories.revision })
            .from(templeOfficerHistories)
            .where(eq(templeOfficerHistories.templeId, templeId))
            .for("update");
          if (!counter) {
            [counter] = await tx
              .insert(templeOfficerHistories)
              .values({ templeId, revision: 0 })
              .returning({ revision: templeOfficerHistories.revision });
          }
          if (!counter) fail("UNAVAILABLE");
          const beforeRevision = revision(counter.revision);
          if (beforeRevision !== request.expectedRevision)
            fail("REVISION_CHANGED");
          const nowMs = await officerDatabaseClock(tx, templeId);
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
          const before = officerHistoryFromSql(termRows, appointmentRows);
          const existingEnrollments = tx
            .select({ id: templeOfficerAppointments.membershipId })
            .from(templeOfficerAppointments)
            .where(eq(templeOfficerAppointments.templeId, templeId));
          // Never lock a grant or open period after the counter. The deferred
          // privacy trigger may recheck an already closed period at commit.
          const periodRows = await tx
            .select({
              membershipId: templeMembershipPeriods.membershipId,
              userId: templeMembershipPeriods.userId,
              templeId: templeMembershipPeriods.templeId,
              leftAt: templeMembershipPeriods.leftAt,
            })
            .from(templeMembershipPeriods)
            .where(
              and(
                eq(templeMembershipPeriods.templeId, templeId),
                or(
                  inArray(
                    templeMembershipPeriods.membershipId,
                    existingEnrollments,
                  ),
                  inArray(templeMembershipPeriods.membershipId, targets),
                ),
              ),
            );
          const enrollments = new Map(
            periodRows.map((row) => {
              const grant = locked.get(row.membershipId);
              const held =
                !!grant &&
                grant.userId === row.userId &&
                grant.templeId === row.templeId;
              return [
                row.membershipId,
                officerEnrollmentFromSql(row, held),
              ] as const;
            }),
          );
          let service;
          try {
            service = templeOfficerService(before, templeId);
          } catch {
            return fail("INVALID_HISTORY");
          }
          // Temple serialization covers every pre-existing live holder. A missing
          // identity-matched grant here is corrupt history, not a refreshable CAS race.
          for (const row of service) {
            const enrollment = enrollments.get(row.membershipId);
            if (
              enrollment?.leftAtMs === null &&
              (row.endsAtMs === null || row.endsAtMs > nowMs) &&
              !enrollment.grantLocked
            )
              fail("INVALID_HISTORY");
          }
          const { writes } = buildOfficerCandidate(
            before,
            templeId,
            request.operations,
            enrollments,
            nowMs,
          );
          const changed = !!(
            writes.terms.inserted.length ||
            writes.terms.updated.length ||
            writes.appointments.inserted.length ||
            writes.appointments.updated.length
          );
          if (changed && beforeRevision === Number.MAX_SAFE_INTEGER)
            fail("REVISION_EXHAUSTED");
          const afterRevision = beforeRevision + (changed ? 1 : 0);
          const [event] = await tx
            .insert(templeOfficerHistoryEvents)
            .values({
              templeId,
              beforeRevision,
              afterRevision,
              kind: "command",
              actorId,
              operationId: request.operationId,
              requestHash,
              note: request.note,
              observedAt: new Date(nowMs),
            })
            .returning({ id: templeOfficerHistoryEvents.id });
          if (!event) fail("UNAVAILABLE");
          if (changed) {
            const [context] = await tx
              .select({
                previous: sql<
                  string | null
                >`pg_catalog.current_setting('magickli.officer_event_id',true)`,
              })
              .from(temples)
              .where(eq(temples.id, templeId));
            await tx.execute(
              sql`select pg_catalog.set_config('magickli.officer_event_id',${event.id},true)`,
            );
            for (const row of writes.terms.inserted)
              await tx
                .insert(templeOfficerTerms)
                .values(officerTermInsertValues(row, nowMs));
            for (const row of writes.terms.updated) {
              const updated = await tx
                .update(templeOfficerTerms)
                .set(officerTermSetValues(row, nowMs))
                .where(
                  and(
                    eq(templeOfficerTerms.id, row.id),
                    eq(templeOfficerTerms.templeId, templeId),
                  ),
                )
                .returning({ id: templeOfficerTerms.id });
              if (updated.length !== 1) fail("UNAVAILABLE");
            }
            for (const row of writes.appointments.inserted)
              await tx
                .insert(templeOfficerAppointments)
                .values(officerAppointmentInsertValues(row, templeId, nowMs));
            for (const row of writes.appointments.updated) {
              const updated = await tx
                .update(templeOfficerAppointments)
                .set(officerAppointmentSetValues(row, nowMs))
                .where(
                  and(
                    eq(templeOfficerAppointments.id, row.id),
                    eq(templeOfficerAppointments.templeId, templeId),
                  ),
                )
                .returning({ id: templeOfficerAppointments.id });
              if (updated.length !== 1) fail("UNAVAILABLE");
            }
            const advanced = await tx
              .update(templeOfficerHistories)
              .set({ revision: afterRevision })
              .where(
                and(
                  eq(templeOfficerHistories.templeId, templeId),
                  eq(templeOfficerHistories.revision, beforeRevision),
                ),
              )
              .returning({ templeId: templeOfficerHistories.templeId });
            if (advanced.length !== 1) fail("UNAVAILABLE");
            await tx.execute(
              sql`select pg_catalog.set_config('magickli.officer_event_id',${context?.previous ?? ""},true)`,
            );
          }
          await tx.execute(
            sql`set constraints public.temple_officer_event_complete immediate`,
          );
          return {
            ok: true,
            templeId,
            eventId: event.id,
            beforeRevision,
            afterRevision,
            replayed: false,
          };
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      return { ok: false, code: failureCode(error) };
    }
  };
}
