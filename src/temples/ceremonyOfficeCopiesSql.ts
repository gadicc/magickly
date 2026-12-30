import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  templeMembershipPeriods,
  templeMemberships,
} from "../db/schema/memberships";
import { templeCeremonyConsents } from "../db/schema/templeCeremonies";
import { templeParticipantSettings } from "../db/schema/templeParticipantSettings";
import { matchesOfficerEnrollment } from "./officerHistoryChange";
import { selectTempleOfficerHistoryRows } from "./officerHistoryRowsSql";
import type { OfficerSqlDatabase } from "./officerRead";
import {
  InvalidOfficerSqlProjection,
  officerEnrollmentFromSql,
  officerHistoryFromSql,
} from "./officerSqlRows";
import { templeOfficersAt } from "./officerTerms";
import {
  type MemberParticipantSettings,
  parseStoredParticipantSettings,
} from "./participantSettings";

/** Authorized current wording only, never a history/person-directory projection. */
export interface CeremonyOfficeCopy {
  readonly membershipId: string;
  readonly settingsRevision: number;
  readonly settings: MemberParticipantSettings;
}
type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
/**
 * Caller holds fresh ceremony/temple authority and counter SHARE. Every SQL read
 * here is plain: no late holder locks or live-row FKs. Null means corrupt data;
 * a map entry with null means a legitimate vacancy/unshared/historic fallback.
 * SQL failures propagate unchanged; only pure conversion errors become null.
 */
export async function readScheduledCeremonyOfficeCopies(
  tx: Transaction,
  templeId: string,
  performanceInstantMs: number,
  offices: ReadonlySet<string>,
): Promise<ReadonlyMap<string, CeremonyOfficeCopy | null> | null> {
  const copies = new Map<string, CeremonyOfficeCopy | null>(
    [...offices].map((office) => [office, null]),
  );
  if (offices.size === 0) return copies;
  const { termRows, appointmentRows } = await selectTempleOfficerHistoryRows(
    tx,
    templeId,
  );
  let selected: ReturnType<typeof templeOfficersAt>;
  try {
    selected = templeOfficersAt(
      officerHistoryFromSql(termRows, appointmentRows),
      templeId,
      performanceInstantMs,
    ).filter((service) => offices.has(service.office));
  } catch (error) {
    if (
      error instanceof TypeError ||
      error instanceof InvalidOfficerSqlProjection
    )
      return null;
    throw error;
  }
  const selectedOffices = new Set(selected.map((service) => service.office));
  if (selectedOffices.size !== selected.length) return null;
  const memberIds = [
    ...new Set(selected.map((service) => service.membershipId)),
  ];
  if (memberIds.length === 0) return copies;
  // ID-only LEFT JOIN is deliberate: a present mismatched grant must be seen
  // and refused, rather than disguised as a legitimate missing historic grant.
  const identities = await tx
    .select({
      membershipId: templeMembershipPeriods.membershipId,
      userId: templeMembershipPeriods.userId,
      templeId: templeMembershipPeriods.templeId,
      leftAt: templeMembershipPeriods.leftAt,
      grantId: templeMemberships.id,
      grantUserId: templeMemberships.userId,
      grantTempleId: templeMemberships.templeId,
    })
    .from(templeMembershipPeriods)
    .leftJoin(
      templeMemberships,
      eq(templeMemberships.id, templeMembershipPeriods.membershipId),
    )
    .where(
      and(
        eq(templeMembershipPeriods.templeId, templeId),
        inArray(templeMembershipPeriods.membershipId, memberIds),
      ),
    );
  const periods = new Map(identities.map((row) => [row.membershipId, row]));
  if (periods.size !== identities.length || periods.size !== memberIds.length)
    return null;
  const eligible = new Set<string>();
  try {
    for (const service of selected) {
      const row = periods.get(service.membershipId);
      if (!row) return null;
      const enrollment = officerEnrollmentFromSql(row);
      if (!matchesOfficerEnrollment(service, templeId, enrollment)) return null;
      if (enrollment.leftAtMs !== null) {
        if (
          row.grantId !== null ||
          service.endsAtMs === null ||
          service.endsAtMs > enrollment.leftAtMs
        )
          return null;
        // A legitimate past holder remains in history, but their closed consent
        // and any new enrollment for the same user cannot supply copied wording.
        continue;
      }
      if (
        row.grantId !== service.membershipId ||
        row.grantUserId !== service.userId ||
        row.grantTempleId !== templeId
      )
        return null;
      eligible.add(service.membershipId);
    }
  } catch (error) {
    if (
      error instanceof TypeError ||
      error instanceof InvalidOfficerSqlProjection
    )
      return null;
    throw error;
  }
  if (eligible.size === 0) return copies;
  // Read forms only through current matching enrollment + explicit copy consent.
  // Do not load opted-out wording and then hide it in JavaScript.
  const rows = await tx
    .select({
      membershipId: templeParticipantSettings.membershipId,
      userId: templeMembershipPeriods.userId,
      templeId: templeMembershipPeriods.templeId,
      schemaVersion: templeParticipantSettings.schemaVersion,
      title: templeParticipantSettings.title,
      pronouns: templeParticipantSettings.pronouns,
      revision: templeParticipantSettings.revision,
    })
    .from(templeParticipantSettings)
    .innerJoin(
      templeMembershipPeriods,
      eq(
        templeMembershipPeriods.membershipId,
        templeParticipantSettings.membershipId,
      ),
    )
    .innerJoin(
      templeMemberships,
      and(
        eq(templeMemberships.id, templeMembershipPeriods.membershipId),
        eq(templeMemberships.userId, templeMembershipPeriods.userId),
        eq(templeMemberships.templeId, templeMembershipPeriods.templeId),
      ),
    )
    .innerJoin(
      templeCeremonyConsents,
      and(
        eq(
          templeCeremonyConsents.membershipId,
          templeMembershipPeriods.membershipId,
        ),
        eq(templeCeremonyConsents.userId, templeMembershipPeriods.userId),
        eq(templeCeremonyConsents.templeId, templeMembershipPeriods.templeId),
        eq(templeCeremonyConsents.allowed, true),
        eq(templeCeremonyConsents.noticeVersion, 1),
      ),
    )
    .where(
      and(
        eq(templeMembershipPeriods.templeId, templeId),
        isNull(templeMembershipPeriods.leftAt),
        eq(templeParticipantSettings.locale, "en"),
        inArray(templeParticipantSettings.membershipId, [...eligible]),
      ),
    );
  const members = new Map<string, CeremonyOfficeCopy>();
  for (const row of rows) {
    const period = periods.get(row.membershipId);
    if (
      !eligible.has(row.membershipId) ||
      !period ||
      row.userId !== period.userId ||
      row.templeId !== templeId ||
      members.has(row.membershipId)
    )
      return null;
    const stored = parseStoredParticipantSettings({
      schemaVersion: row.schemaVersion,
      revision: row.revision,
      title: row.title,
      pronouns: row.pronouns,
    });
    if (!stored) return null;
    members.set(
      row.membershipId,
      Object.freeze({
        membershipId: row.membershipId,
        settingsRevision: stored.revision,
        settings: Object.freeze({
          title: stored.title,
          pronouns: stored.pronouns,
        }),
      }),
    );
  }
  for (const service of selected)
    copies.set(service.office, members.get(service.membershipId) ?? null);
  return copies;
}
