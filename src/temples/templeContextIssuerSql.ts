import "server-only";
import { createHash } from "node:crypto";
import { and, eq, exists, isNotNull, isNull, sql } from "drizzle-orm";
import {
  templeMembershipPeriods,
  templeMemberships,
} from "../db/schema/memberships";
import {
  templeOfficerAppointments,
  templeOfficerHistories,
} from "../db/schema/templeOfficers";
import { loadSqlRitualParent, sqlRitualPolicy } from "../doc/sqlPolicy";
import { createUuidV7 } from "../lib/ids";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../offline/lease";
import {
  parseTempleContextRequest,
  serializeTempleContextProjection,
  TEMPLE_CONTEXT_PICKER_MAX_BYTES,
  TEMPLE_CONTEXT_PICKER_MAX_ENTRIES,
  type TempleContextRequest,
  type TempleContextResponse,
  type TempleContextResponseScope,
} from "../offline/templeContextContract";
import type { OfficerSqlDatabase } from "./officerRead";
import { officerDatabaseClock } from "./officerSqlRows";
import { resolveTempleDefaultsInTx } from "./participantDefaultsSql";
import { isParticipantSettingsId } from "./participantSettings";
import { readSqlOwnTempleChoices } from "./sql";
import { isTempleContextWithdrawalGeneration } from "./templeContextWithdrawal";
import {
  loadTempleContextSelectionScope,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

/** Inject real Loom purpose methods at runtime; tests use only a synthetic static keyring. */
export interface TempleContextIdentityPurposes {
  readonly context: {
    mac(
      text: string,
      binding: {
        templeId: string;
        ritualId: string;
        locale: "en";
        contentSha256: string;
      },
    ): Promise<string>;
  };
  readonly withdrawal: {
    mac(text: string, binding: { templeId: string }): Promise<string>;
  };
}
const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
function bound(request: TempleContextRequest): TempleContextResponseScope {
  return {
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    templeId: request.templeId,
    ritualId: request.ritualId,
    locale: "en",
    contentSha256: request.expectedContentSha256,
  };
}
/** Fresh READ COMMITTED resolution; no server snapshots, delivery grants, or participant values persist. */
export function createSqlTempleContextIssuer(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  purposes: TempleContextIdentityPurposes,
) {
  return async (input: unknown): Promise<TempleContextResponse | null> => {
    const request = parseTempleContextRequest(input);
    if (!request) return null;
    const base = bound(request);
    try {
      const actorId = await getVerifiedActorId();
      if (
        !isParticipantSettingsId(actorId) ||
        actorId !== request.expectedActorId
      )
        return { ...base, kind: "authentication-required" };
      return await database.transaction(
        async (tx) => {
          await tx.execute(
            sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
          );
          let templeId = request.templeId;
          if (templeId === null) {
            // An unlocked hint chooses the lock path only. Every path rechecks the
            // actual access predicate and pinned content under authoritative locks.
            const hint = await loadSqlRitualParent(tx, request.ritualId);
            const policy = hint ? sqlRitualPolicy(hint) : null;
            if (policy?.scope.kind === "temple")
              templeId = policy.scope.templeId;
            else {
              await loadTempleContextSelectionScope(tx, request, actorId);
              const choices = await readSqlOwnTempleChoices(
                tx,
                actorId,
                TEMPLE_CONTEXT_PICKER_MAX_ENTRIES + 1,
              );
              if (choices.length > TEMPLE_CONTEXT_PICKER_MAX_ENTRIES)
                return { ...base, kind: "unavailable" };
              const reply: TempleContextResponse = {
                ...base,
                templeId: null,
                kind: "temple-selection-required",
                temples: choices.map(({ id, name }) => ({
                  templeId: id,
                  name,
                })),
              };
              return Buffer.byteLength(JSON.stringify(reply), "utf8") <=
                TEMPLE_CONTEXT_PICKER_MAX_BYTES
                ? reply
                : { ...base, kind: "unavailable" };
            }
          }
          const resolved = await resolveTempleDefaultsInTx(
            tx,
            { ...request, templeId },
            actorId,
          );
          if (request.templeId === null) {
            // The kernel still holds the ritual SHARE lock. A temple hint may
            // not turn into an implicit selection after a move to group/public.
            const lockedParent = await loadSqlRitualParent(
              tx,
              request.ritualId,
            );
            const lockedPolicy = lockedParent
              ? sqlRitualPolicy(lockedParent)
              : null;
            if (
              lockedPolicy?.scope.kind !== "temple" ||
              lockedPolicy.scope.templeId !== templeId
            )
              throw new TempleRitualScopeFailure("NOT_FOUND");
          }
          // The kernel awaited its checkedAt clock after the counter SHARE.
          // A later plain snapshot sees owner period closures committed during
          // that wait, without acquiring period locks or UPDATE privileges.
          const [enrolled] = await tx
            .select({ id: templeMemberships.id })
            .from(templeMemberships)
            .innerJoin(
              templeMembershipPeriods,
              and(
                eq(templeMembershipPeriods.membershipId, templeMemberships.id),
                eq(templeMembershipPeriods.userId, templeMemberships.userId),
                eq(
                  templeMembershipPeriods.templeId,
                  templeMemberships.templeId,
                ),
              ),
            )
            .where(
              and(
                eq(templeMemberships.userId, actorId),
                eq(templeMemberships.templeId, templeId),
                isNull(templeMembershipPeriods.leftAt),
              ),
            );
          if (!enrolled) throw new TempleRitualScopeFailure("NOT_FOUND");
          const [counter] = await tx
            .select({
              generation: templeOfficerHistories.contextWithdrawalGeneration,
            })
            .from(templeOfficerHistories)
            .where(eq(templeOfficerHistories.templeId, templeId));
          const generation = counter?.generation ?? 0;
          if (!isTempleContextWithdrawalGeneration(generation))
            throw new Error("Invalid withdrawal boundary");
          // Plain reads only after the kernel counter SHARE, including former
          // holders. Retained appointment FKs preserve these original periods.
          const [departures] = await tx
            .select({
              count: sql<number>`count(*)`.mapWith(Number),
              lastMs: sql<
                number | null
              >`(extract(epoch from max(${templeMembershipPeriods.leftAt}))*1000)::bigint`.mapWith(
                (value) => (value === null ? null : Number(value)),
              ),
            })
            .from(templeMembershipPeriods)
            .where(
              and(
                eq(templeMembershipPeriods.templeId, templeId),
                isNotNull(templeMembershipPeriods.leftAt),
                exists(
                  tx
                    .select({ one: sql`1` })
                    .from(templeOfficerAppointments)
                    .where(
                      and(
                        eq(templeOfficerAppointments.templeId, templeId),
                        eq(
                          templeOfficerAppointments.membershipId,
                          templeMembershipPeriods.membershipId,
                        ),
                      ),
                    ),
                ),
              ),
            );
          if (
            !departures ||
            !Number.isSafeInteger(departures.count) ||
            departures.count < 0 ||
            (departures.lastMs !== null &&
              (!Number.isSafeInteger(departures.lastMs) ||
                departures.lastMs < 0)) ||
            (departures.count === 0) !== (departures.lastMs === null)
          )
            throw new Error("Invalid withdrawal boundary");
          const contextJson = serializeTempleContextProjection(
            resolved.context.roles,
            resolved.schema,
          );
          const contextSha256 = sha(contextJson);
          const binding = {
            templeId,
            ritualId: request.ritualId,
            locale: "en" as const,
            contentSha256: request.expectedContentSha256,
          };
          const withdrawalTag = sha(
            "magickli/temple-context-withdrawal/v1\n" +
              JSON.stringify({
                templeId,
                generation,
                departures: departures.count,
                lastDepartureMs: departures.lastMs,
              }),
          );
          const contextIdentity = sha(
            "magickli/temple-context-identity/v1\n" +
              (await purposes.context.mac(resolved.baselineTag, binding)),
          );
          const withdrawalIdentity = sha(
            "magickli/temple-context-withdrawal-identity/v1\n" +
              (await purposes.withdrawal.mac(withdrawalTag, { templeId })),
          );
          const checkedAtMs = resolved.observedAtMs,
            expiresAtMs = checkedAtMs + OFFLINE_AUTHORIZATION_WINDOW_MS;
          const respondedAtMs = await officerDatabaseClock(tx, templeId);
          if (
            !Number.isSafeInteger(expiresAtMs) ||
            !Number.isSafeInteger(checkedAtMs) ||
            !Number.isSafeInteger(respondedAtMs) ||
            checkedAtMs < 0 ||
            respondedAtMs < checkedAtMs ||
            respondedAtMs >= expiresAtMs
          )
            throw new Error("Invalid issuance clock");
          return {
            ...base,
            templeId,
            kind: "available",
            contextJson,
            authorization: {
              version: 1,
              leaseId: createUuidV7(),
              ownerId: actorId,
              ...binding,
              contextIdentity,
              withdrawalIdentity,
              contextSha256,
              checkedAtMs,
              respondedAtMs,
              expiresAtMs,
            },
          };
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      const code =
        error instanceof TempleRitualScopeFailure ? error.code : "UNAVAILABLE";
      return {
        ...base,
        kind:
          code === "NOT_AUTHENTICATED" || code === "ACCOUNT_CHANGED"
            ? "authentication-required"
            : code === "NOT_FOUND"
              ? "denied"
              : code === "CONTENT_CHANGED"
                ? "content-changed"
                : "unavailable",
      };
    }
  };
}
