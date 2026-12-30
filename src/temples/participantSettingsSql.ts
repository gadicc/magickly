import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";
import { user } from "../db/schema/auth";
import {
  templeMembershipPeriods,
  templeMemberships,
  temples,
} from "../db/schema/memberships";
import { templeParticipantSettings } from "../db/schema/templeParticipantSettings";
import type { OfficerSqlDatabase } from "./officerRead";
import {
  equalMemberParticipantSettings,
  isParticipantSettingsId,
  type MemberParticipantSettings,
  PARTICIPANT_SETTINGS_MAX_REVISION,
  type ParticipantSettingsScope,
  parseParticipantSettingsScope,
  parseSaveParticipantSettings,
  parseStoredParticipantSettings,
} from "./participantSettings";

type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
type FailureCode =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "INVALID_SETTINGS"
  | "REVISION_CHANGED"
  | "REVISION_EXHAUSTED"
  | "UNAVAILABLE";

/** Self-only snapshot. No account name, officer directory, audit, or clock is projected. */
export interface ParticipantSettingsSnapshot extends MemberParticipantSettings {
  readonly templeId: string;
  readonly membershipId: string;
  readonly templeName: string;
  readonly locale: "en";
  readonly revision: number;
}

export type ParticipantSettingsReadResult =
  | { ok: true; snapshot: ParticipantSettingsSnapshot }
  | { ok: false; code: FailureCode };
export type ParticipantSettingsSaveResult =
  | { ok: true; snapshot: ParticipantSettingsSnapshot; unchanged: boolean }
  | { ok: false; code: FailureCode };

export class ParticipantSettingsFailure extends Error {
  constructor(readonly code: FailureCode) {
    super(code);
  }
}
function fail(code: FailureCode): never {
  throw new ParticipantSettingsFailure(code);
}
function failure(error: unknown): { ok: false; code: FailureCode } {
  if (error instanceof ParticipantSettingsFailure)
    return { ok: false, code: error.code };
  const seen = new Set<unknown>();
  let current = error;
  for (
    let i = 0;
    i < 5 && current && typeof current === "object" && !seen.has(current);
    i++
  ) {
    seen.add(current);
    const row = current as Record<string, unknown>;
    if (row.code === "23505") return { ok: false, code: "REVISION_CHANGED" };
    if (row.code === "23503") return { ok: false, code: "NOT_FOUND" };
    current = row.cause;
  }
  return { ok: false, code: "UNAVAILABLE" };
}

/** Self-only even for administrators. Parent precedes actor/grant; retained history is no grant. */
export async function lockOwnParticipantEnrollment(
  tx: Transaction,
  actorId: string,
  target: ParticipantSettingsScope,
  writing: boolean,
): Promise<string> {
  const [parent] = await tx
    .select({ id: temples.id, name: temples.name })
    .from(temples)
    .where(eq(temples.id, target.templeId))
    .for(writing ? "no key update" : "share");
  if (!parent) fail("NOT_FOUND");
  const [identity] = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, actorId))
    .for("key share");
  if (!identity) fail("NOT_AUTHENTICATED");
  const [grant] = await tx
    .select({ id: templeMemberships.id })
    .from(templeMemberships)
    .where(
      and(
        eq(templeMemberships.id, target.membershipId),
        eq(templeMemberships.templeId, target.templeId),
        eq(templeMemberships.userId, actorId),
      ),
    )
    .for("share");
  if (!grant) fail("NOT_FOUND");
  const [period] = await tx
    .select({ id: templeMembershipPeriods.membershipId })
    .from(templeMembershipPeriods)
    .where(
      and(
        eq(templeMembershipPeriods.membershipId, grant.id),
        eq(templeMembershipPeriods.templeId, target.templeId),
        eq(templeMembershipPeriods.userId, actorId),
        isNull(templeMembershipPeriods.leftAt),
      ),
    );
  if (!period) fail("NOT_FOUND");
  return parent.name;
}

async function snapshot(
  tx: Transaction,
  target: ParticipantSettingsScope,
  templeName: string,
  writing: boolean,
): Promise<ParticipantSettingsSnapshot> {
  const query = tx
    .select({
      schemaVersion: templeParticipantSettings.schemaVersion,
      title: templeParticipantSettings.title,
      pronouns: templeParticipantSettings.pronouns,
      revision: templeParticipantSettings.revision,
    })
    .from(templeParticipantSettings)
    .where(
      and(
        eq(templeParticipantSettings.membershipId, target.membershipId),
        eq(templeParticipantSettings.locale, target.locale),
      ),
    );
  const rows = await query.for(writing ? "update" : "share");
  if (rows.length > 1) fail("INVALID_SETTINGS");
  const row = rows[0];
  const base = {
    templeId: target.templeId,
    membershipId: target.membershipId,
    locale: target.locale,
    templeName,
  };
  if (!row) return { ...base, title: null, pronouns: null, revision: 0 };
  const settings = parseStoredParticipantSettings(row);
  if (!settings) fail("INVALID_SETTINGS");
  return { ...base, ...settings };
}

/**
 * Fresh self-only settings with READ COMMITTED row locks. Parent serialization
 * lets later context readers take SHARE for a consistent roster/preference view.
 * No member history or officer revision is written, and no application delete exists.
 */
export function createSqlParticipantSettingsService(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  async function actor(target: ParticipantSettingsScope): Promise<string> {
    const actorId = await getVerifiedActorId();
    if (!isParticipantSettingsId(actorId)) fail("NOT_AUTHENTICATED");
    if (actorId !== target.expectedActorId) fail("ACCOUNT_CHANGED");
    return actorId;
  }
  return {
    async read(input: unknown): Promise<ParticipantSettingsReadResult> {
      try {
        const target = parseParticipantSettingsScope(input);
        if (!target) fail("INVALID_REQUEST");
        const actorId = await actor(target);
        return await database.transaction(
          async (tx) => {
            await tx.execute(
              sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
            );
            const name = await lockOwnParticipantEnrollment(
              tx,
              actorId,
              target,
              false,
            );
            return {
              ok: true,
              snapshot: await snapshot(tx, target, name, false),
            };
          },
          { isolationLevel: "read committed" },
        );
      } catch (error) {
        return failure(error);
      }
    },
    async save(input: unknown): Promise<ParticipantSettingsSaveResult> {
      try {
        const request = parseSaveParticipantSettings(input);
        if (!request) fail("INVALID_REQUEST");
        const actorId = await actor(request);
        return await database.transaction(
          async (tx) => {
            await tx.execute(
              sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
            );
            const name = await lockOwnParticipantEnrollment(
              tx,
              actorId,
              request,
              true,
            );
            const current = await snapshot(tx, request, name, true);
            if (request.expectedRevision > current.revision)
              fail("REVISION_CHANGED");
            // Matching-state retry confirms current state after full authorization.
            // This depends on self-only writes; revisit before adding admin overrides.
            if (equalMemberParticipantSettings(request, current))
              return { ok: true, snapshot: current, unchanged: true };
            if (request.expectedRevision !== current.revision)
              fail("REVISION_CHANGED");
            if (current.revision >= PARTICIPANT_SETTINGS_MAX_REVISION)
              fail("REVISION_EXHAUSTED");
            const values = {
              schemaVersion: 1,
              title: request.title,
              pronouns: request.pronouns,
              revision: current.revision + 1,
              updatedAt: sql`pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp())`,
            };
            const changed =
              current.revision === 0
                ? await tx
                    .insert(templeParticipantSettings)
                    .values({
                      membershipId: request.membershipId,
                      locale: request.locale,
                      ...values,
                    })
                    .returning({ revision: templeParticipantSettings.revision })
                : await tx
                    .update(templeParticipantSettings)
                    .set(values)
                    .where(
                      and(
                        eq(
                          templeParticipantSettings.membershipId,
                          request.membershipId,
                        ),
                        eq(templeParticipantSettings.locale, request.locale),
                        eq(
                          templeParticipantSettings.revision,
                          request.expectedRevision,
                        ),
                      ),
                    )
                    .returning({
                      revision: templeParticipantSettings.revision,
                    });
            if (changed.length !== 1 || changed[0].revision !== values.revision)
              fail("REVISION_CHANGED");
            return {
              ok: true,
              unchanged: false,
              snapshot: {
                ...current,
                title: request.title,
                pronouns: request.pronouns,
                revision: values.revision,
              },
            };
          },
          { isolationLevel: "read committed" },
        );
      } catch (error) {
        return failure(error);
      }
    },
  };
}
