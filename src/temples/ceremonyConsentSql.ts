import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { templeCeremonyConsents } from "../db/schema/templeCeremonies";
import { templeOfficerHistories } from "../db/schema/templeOfficers";
import {
  CEREMONY_MAX_REVISION,
  type CeremonyConsentScope,
  parseCeremonyConsentScope,
  parseSetCeremonyConsent,
} from "./ceremonyCommands";
import type { OfficerSqlDatabase } from "./officerRead";
import { isParticipantSettingsId } from "./participantSettings";
import {
  lockOwnParticipantEnrollment,
  ParticipantSettingsFailure,
} from "./participantSettingsSql";

type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
export type CeremonyConsentFailure =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "REVISION_CHANGED"
  | "REVISION_EXHAUSTED"
  | "UNAVAILABLE";
/** Self-only permission fact; no settings, other members or ceremony copies returned. */
export interface CeremonyConsentSnapshot {
  readonly templeId: string;
  readonly membershipId: string;
  readonly allowed: boolean;
  readonly revision: number;
  readonly noticeVersion: 1 | null;
}
export type CeremonyConsentResult =
  | {
      readonly ok: true;
      readonly snapshot: CeremonyConsentSnapshot;
      readonly unchanged: boolean;
    }
  | { readonly ok: false; readonly code: CeremonyConsentFailure };
class ConsentFailure extends Error {
  constructor(readonly code: CeremonyConsentFailure) {
    super(code);
  }
}
function fail(code: CeremonyConsentFailure): never {
  throw new ConsentFailure(code);
}
function failure(
  error: unknown,
): Extract<CeremonyConsentResult, { ok: false }> {
  if (error instanceof ConsentFailure) return { ok: false, code: error.code };
  // The shared self-enrollment helper exposes safe failure codes only. Never
  // return SQL messages, private causes or row details from driver failures.
  if (
    error instanceof ParticipantSettingsFailure &&
    ["NOT_FOUND", "NOT_AUTHENTICATED"].includes(error.code)
  )
    return {
      ok: false,
      code: error.code as "NOT_FOUND" | "NOT_AUTHENTICATED",
    };
  return { ok: false, code: "UNAVAILABLE" };
}
async function snapshot(
  tx: Transaction,
  scope: CeremonyConsentScope,
  writing: boolean,
): Promise<CeremonyConsentSnapshot> {
  const query = tx
    .select({
      allowed: templeCeremonyConsents.allowed,
      revision: templeCeremonyConsents.revision,
      noticeVersion: templeCeremonyConsents.noticeVersion,
    })
    .from(templeCeremonyConsents)
    .where(
      and(
        eq(templeCeremonyConsents.membershipId, scope.membershipId),
        eq(templeCeremonyConsents.userId, scope.expectedActorId),
        eq(templeCeremonyConsents.templeId, scope.templeId),
      ),
    );
  const [row] = await query.for(writing ? "update" : "share");
  if (
    row &&
    (!Number.isInteger(row.revision) ||
      row.revision < 1 ||
      row.revision > CEREMONY_MAX_REVISION ||
      (row.allowed ? row.noticeVersion !== 1 : row.noticeVersion !== null))
  )
    fail("UNAVAILABLE");
  return Object.freeze({
    templeId: scope.templeId,
    membershipId: scope.membershipId,
    allowed: row?.allowed ?? false,
    revision: row?.revision ?? 0,
    noticeVersion: (row?.noticeVersion ?? null) as 1 | null,
  });
}
/**
 * Explicit per-enrollment copy permission. Every call checks fresh self authority;
 * complete-state retries confirm current state, never authorship. The SQL trigger
 * atomically retires every copied revision on false, including raw SQL changes.
 * No route/UI is enabled by this factory; enabling requires noticeVersion1.
 */
export function createSqlCeremonyConsentService(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  async function run(
    value: unknown,
    writing: boolean,
  ): Promise<CeremonyConsentResult> {
    try {
      const request = writing
        ? parseSetCeremonyConsent(value)
        : parseCeremonyConsentScope(value);
      if (!request) fail("INVALID_REQUEST");
      const actor = await getVerifiedActorId();
      if (!isParticipantSettingsId(actor)) fail("NOT_AUTHENTICATED");
      if (actor !== request.expectedActorId) fail("ACCOUNT_CHANGED");
      return await database.transaction(
        async (tx) => {
          const [isolation] = await tx
            .select({
              level: sql<string>`pg_catalog.current_setting('transaction_isolation')`,
            })
            .from(sql`(values (1)) as ceremony_isolation_probe(value)`);
          if (isolation?.level !== "read committed") fail("UNAVAILABLE");
          await tx.execute(
            sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
          );
          await lockOwnParticipantEnrollment(
            tx,
            actor,
            { ...request, locale: "en" },
            writing,
          );
          const current = await snapshot(tx, request, writing);
          if (!writing) return { ok: true, snapshot: current, unchanged: true };
          const set = parseSetCeremonyConsent(request);
          if (!set) fail("INVALID_REQUEST");
          if (set.expectedRevision > current.revision) fail("REVISION_CHANGED");
          if (
            set.allowed === current.allowed &&
            set.noticeVersion === current.noticeVersion
          )
            return { ok: true, snapshot: current, unchanged: true };
          if (set.expectedRevision !== current.revision)
            fail("REVISION_CHANGED");
          if (current.revision >= CEREMONY_MAX_REVISION)
            fail("REVISION_EXHAUSTED");
          if (current.revision === 0)
            await tx
              .insert(templeOfficerHistories)
              .values({ templeId: request.templeId })
              .onConflictDoNothing();
          const state = {
            allowed: set.allowed,
            noticeVersion: set.noticeVersion,
            revision: current.revision + 1,
          };
          if (current.revision === 0) {
            await tx.insert(templeCeremonyConsents).values({
              membershipId: request.membershipId,
              userId: actor,
              templeId: request.templeId,
              ...state,
            });
          } else {
            const changed = await tx
              .update(templeCeremonyConsents)
              .set(state)
              .where(
                and(
                  eq(templeCeremonyConsents.membershipId, request.membershipId),
                  eq(templeCeremonyConsents.userId, actor),
                  eq(templeCeremonyConsents.templeId, request.templeId),
                  eq(templeCeremonyConsents.revision, current.revision),
                ),
              )
              .returning({ revision: templeCeremonyConsents.revision });
            if (changed.length !== 1) fail("REVISION_CHANGED");
          }
          return {
            ok: true,
            snapshot: Object.freeze({ ...current, ...state }),
            unchanged: false,
          };
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      return failure(error);
    }
  }
  return {
    read: (value: unknown) => run(value, false),
    set: (value: unknown) => run(value, true),
  };
}
