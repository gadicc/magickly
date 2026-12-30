import "server-only";
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { user } from "../db/schema/auth";
import {
  templeMembershipPeriods,
  templeMemberships,
} from "../db/schema/memberships";
import { userProfile } from "../db/schema/userProfile";
import {
  CEREMONY_MEMBER_PAGE_SIZE,
  type CeremonyMemberChoiceFailure,
  type CeremonyMemberPage,
  type CeremonySelectedMembers,
  parseListCeremonyMembers,
  parseReadCeremonyMembers,
} from "./ceremonyMemberChoices";
import type { OfficerSqlDatabase } from "./officerRead";
import { isParticipantSettingsId } from "./participantSettings";
import {
  loadSelectedTemplePrincipal,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

// One SQL definition controls both the visible name and pagination. No JS trim or
// unbounded profile text crosses this boundary. Motto is independently bounded.
const display = sql<string>`coalesce(nullif(btrim(${userProfile.displayName}),''),nullif(btrim(${user.name}),''),'')`;
const key = sql<string>`left(${display},128) collate "C"`;
const fields = {
  membershipId: templeMemberships.id,
  sortKey: key,
  displayName: sql<string>`left(${display},128)`,
  nameTruncated: sql<boolean>`char_length(${display})>128`,
  motto: sql<string | null>`left(${templeMemberships.motto},128)`,
  mottoTruncated: sql<boolean>`coalesce(char_length(${templeMemberships.motto})>128,false)`,
};
const currentPeriod = and(
  eq(templeMembershipPeriods.membershipId, templeMemberships.id),
  eq(templeMembershipPeriods.userId, templeMemberships.userId),
  eq(templeMembershipPeriods.templeId, templeMemberships.templeId),
  isNull(templeMembershipPeriods.leftAt),
);
function safe(error: unknown): {
  readonly ok: false;
  readonly code: CeremonyMemberChoiceFailure;
} {
  if (
    error instanceof TempleRitualScopeFailure &&
    [
      "NOT_AUTHENTICATED",
      "ACCOUNT_CHANGED",
      "NOT_FOUND",
      "INVALID_REQUEST",
    ].includes(error.code)
  )
    return { ok: false, code: error.code as CeremonyMemberChoiceFailure };
  return { ok: false, code: "UNAVAILABLE" };
}
/** Admin-only current enrollment labels, independent from saved forms, consent and office history. */
export function createSqlCeremonyMemberChoices(
  db: OfficerSqlDatabase,
  getActorId: () => Promise<string | null>,
) {
  async function run<
    R extends { readonly expectedActorId: string; readonly templeId: string },
    T,
  >(
    value: unknown,
    parse: (v: unknown) => R | null,
    work: (
      tx: Parameters<Parameters<OfficerSqlDatabase["transaction"]>[0]>[0],
      r: R,
    ) => Promise<T>,
  ): Promise<
    T | { readonly ok: false; readonly code: CeremonyMemberChoiceFailure }
  > {
    try {
      const request = parse(value);
      if (!request) return { ok: false, code: "INVALID_REQUEST" };
      const actor = await getActorId();
      if (!isParticipantSettingsId(actor))
        return { ok: false, code: "NOT_AUTHENTICATED" };
      if (actor !== request.expectedActorId)
        return { ok: false, code: "ACCOUNT_CHANGED" };
      return await db.transaction(async (tx) => {
        await loadSelectedTemplePrincipal(
          tx,
          request.templeId,
          actor,
          "mapping-read",
        );
        return work(tx, request);
      });
    } catch (error) {
      return safe(error);
    }
  }
  return {
    list: (value: unknown): Promise<CeremonyMemberPage> =>
      run(value, parseListCeremonyMembers, async (tx, r) => {
        const boundary = r.after
          ? or(
              gt(key, r.after.sortKey),
              and(
                eq(key, r.after.sortKey),
                gt(templeMemberships.id, r.after.membershipId),
              ),
            )
          : undefined;
        const rows = await tx
          .select(fields)
          .from(templeMemberships)
          .innerJoin(templeMembershipPeriods, currentPeriod)
          .innerJoin(user, eq(user.id, templeMemberships.userId))
          .leftJoin(userProfile, eq(userProfile.userId, user.id))
          .where(and(eq(templeMemberships.templeId, r.templeId), boundary))
          .orderBy(asc(key), asc(templeMemberships.id))
          .limit(CEREMONY_MEMBER_PAGE_SIZE + 1);
        const members = rows
            .slice(0, CEREMONY_MEMBER_PAGE_SIZE)
            .map((row) => Object.freeze(row)),
          last = members.at(-1);
        return Object.freeze({
          ok: true as const,
          templeId: r.templeId,
          members: Object.freeze(members),
          nextCursor:
            rows.length > CEREMONY_MEMBER_PAGE_SIZE && last
              ? Object.freeze({
                  sortKey: last.sortKey,
                  membershipId: last.membershipId,
                })
              : null,
        });
      }),
    selected: (value: unknown): Promise<CeremonySelectedMembers> =>
      run(value, parseReadCeremonyMembers, async (tx, r) => {
        const rows = r.membershipIds.length
          ? await tx
              .select(fields)
              .from(templeMemberships)
              .innerJoin(templeMembershipPeriods, currentPeriod)
              .innerJoin(user, eq(user.id, templeMemberships.userId))
              .leftJoin(userProfile, eq(userProfile.userId, user.id))
              .where(
                and(
                  eq(templeMemberships.templeId, r.templeId),
                  inArray(templeMemberships.id, [...r.membershipIds]),
                ),
              )
              .orderBy(asc(templeMemberships.id))
              .limit(64)
          : [];
        return Object.freeze({
          ok: true as const,
          templeId: r.templeId,
          members: Object.freeze(rows.map((row) => Object.freeze(row))),
        });
      }),
  };
}
