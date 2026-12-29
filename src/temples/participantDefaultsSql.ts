import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  templeMembershipPeriods,
  templeMemberships,
} from "../db/schema/memberships";
import { templeRitualOfficeMappings } from "../db/schema/ritualOfficeMappings";
import { templeOfficerHistories } from "../db/schema/templeOfficers";
import { templeParticipantSettings } from "../db/schema/templeParticipantSettings";
import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "../doc/ritualParticipantBindings";
import { matchesOfficerEnrollment } from "./officerHistoryChange";
import { selectTempleOfficerHistoryRows } from "./officerHistoryRowsSql";
import type { OfficerSqlDatabase } from "./officerRead";
import {
  officerDatabaseClock,
  officerEnrollmentFromSql,
  officerHistoryFromSql,
} from "./officerSqlRows";
import { templeOfficerService, templeOfficersAt } from "./officerTerms";
import {
  parseTempleParticipantDefaultRequest,
  projectTempleDefaultRoles,
  type TempleParticipantDefaultContext,
  type TempleParticipantDefaultFailure,
  type TempleParticipantDefaultRequest,
  type TempleParticipantDefaultResult,
} from "./participantDefaults";
import {
  isParticipantSettingsId,
  parseStoredParticipantSettings,
  type StoredParticipantSettings,
} from "./participantSettings";

import {
  parseStoredRitualOfficeMapping,
  resolveRitualOfficeMapping,
} from "./ritualOfficeMapping";
import {
  loadAuthorizedTempleRitualScope,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

function fail(code: TempleParticipantDefaultFailure): never {
  throw new TempleRitualScopeFailure(code);
}

const sha = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
/** Internal owned resolution for issuance in the same transaction; none of this object is a wire grant. */
export interface TempleDefaultContextResolution {
  readonly context: TempleParticipantDefaultContext;
  readonly schema: RitualParticipantBindingSchema;
  readonly observedAtMs: number;
  readonly nextTransitionMs: number | null;
  readonly baselineTag: string;
}
/**
 * Caller owns the parsed request and a freshly verified matching actor. Shares
 * the exact locked kernel with delivery; all reads after the counter stay plain.
 */
export async function resolveTempleDefaultsInTx(
  tx: Transaction,
  request: TempleParticipantDefaultRequest,
  actorId: string,
): Promise<TempleDefaultContextResolution> {
  const scope = await loadAuthorizedTempleRitualScope(
    tx,
    request,
    actorId,
    "context-read",
  );
  const { schema } = scope;
  const mappingRows = await tx
    .select({
      schemaVersion: templeRitualOfficeMappings.schemaVersion,
      revision: templeRitualOfficeMappings.revision,
      bindingSchemaSha256: templeRitualOfficeMappings.bindingSchemaSha256,
      overrides: templeRitualOfficeMappings.overrides,
    })
    .from(templeRitualOfficeMappings)
    .where(
      and(
        eq(templeRitualOfficeMappings.templeId, request.templeId),
        eq(templeRitualOfficeMappings.ritualId, request.ritualId),
      ),
    )
    .limit(2);
  if (mappingRows.length > 1) fail("INVALID_MAPPING");
  const storedMapping = mappingRows.length
    ? parseStoredRitualOfficeMapping(mappingRows[0])
    : null;
  if (mappingRows.length && !storedMapping) fail("INVALID_MAPPING");
  const resolution = resolveRitualOfficeMapping(
    schema,
    scope.bindingSchemaSha256,
    storedMapping,
  );
  if (!resolution.ok) fail(resolution.code);
  const offices = resolution.offices;
  const [counter] = await tx
    .select({ revision: templeOfficerHistories.revision })
    .from(templeOfficerHistories)
    .where(eq(templeOfficerHistories.templeId, request.templeId))
    .for("share");
  if (
    counter &&
    (!Number.isSafeInteger(counter.revision) || counter.revision < 0)
  )
    fail("INVALID_HISTORY");
  const observedAtMs = await officerDatabaseClock(tx, request.templeId);
  const { termRows, appointmentRows } = await selectTempleOfficerHistoryRows(
    tx,
    request.templeId,
  );
  if (!counter && (termRows.length || appointmentRows.length))
    fail("INVALID_HISTORY");
  let services: ReturnType<typeof templeOfficerService>;
  let active: ReturnType<typeof templeOfficersAt>;
  try {
    const history = officerHistoryFromSql(termRows, appointmentRows);
    services = templeOfficerService(history, request.templeId);
    active = templeOfficersAt(history, request.templeId, observedAtMs);
  } catch {
    fail("INVALID_HISTORY");
  }
  const requiredOffices = new Set(
    [...offices.values()].filter((office): office is string => office !== null),
  );
  const selected = active.filter((row) => requiredOffices.has(row.office));
  const memberships = [...new Set(selected.map((row) => row.membershipId))];
  const grantRows = memberships.length
    ? await tx
        .select({
          membershipId: templeMemberships.id,
          userId: templeMemberships.userId,
          templeId: templeMemberships.templeId,
        })
        .from(templeMemberships)
        .where(
          and(
            eq(templeMemberships.templeId, request.templeId),
            inArray(templeMemberships.id, memberships),
          ),
        )
    : [];
  const periodRows = memberships.length
    ? await tx
        .select({
          membershipId: templeMembershipPeriods.membershipId,
          userId: templeMembershipPeriods.userId,
          templeId: templeMembershipPeriods.templeId,
          leftAt: templeMembershipPeriods.leftAt,
        })
        .from(templeMembershipPeriods)
        .where(
          and(
            eq(templeMembershipPeriods.templeId, request.templeId),
            inArray(templeMembershipPeriods.membershipId, memberships),
          ),
        )
    : [];
  const settingRows = memberships.length
    ? await tx
        .select({
          membershipId: templeParticipantSettings.membershipId,
          schemaVersion: templeParticipantSettings.schemaVersion,
          title: templeParticipantSettings.title,
          pronouns: templeParticipantSettings.pronouns,
          revision: templeParticipantSettings.revision,
        })
        .from(templeParticipantSettings)
        .where(
          and(
            eq(templeParticipantSettings.locale, "en"),
            inArray(templeParticipantSettings.membershipId, memberships),
          ),
        )
    : [];
  const grants = new Map(grantRows.map((row) => [row.membershipId, row]));
  const periods = new Map(periodRows.map((row) => [row.membershipId, row]));
  const settings = new Map(settingRows.map((row) => [row.membershipId, row]));
  if (
    grants.size !== grantRows.length ||
    periods.size !== periodRows.length ||
    settings.size !== settingRows.length
  )
    fail("INVALID_HISTORY");
  const holders = new Map<string, StoredParticipantSettings>();
  for (const service of selected) {
    const grant = grants.get(service.membershipId),
      period = periods.get(service.membershipId);
    if (
      !grant ||
      grant.userId !== service.userId ||
      grant.templeId !== request.templeId ||
      !period
    )
      fail("INVALID_HISTORY");
    try {
      if (
        period.leftAt !== null ||
        !matchesOfficerEnrollment(
          service,
          request.templeId,
          officerEnrollmentFromSql(period),
        )
      )
        fail("INVALID_HISTORY");
    } catch {
      fail("INVALID_HISTORY");
    }
    const row = settings.get(service.membershipId);
    const parsed = row
      ? parseStoredParticipantSettings({
          schemaVersion: row.schemaVersion,
          title: row.title,
          pronouns: row.pronouns,
          revision: row.revision,
        })
      : Object.freeze({ title: null, pronouns: null, revision: 0 });
    if (!parsed) fail("INVALID_SETTINGS");
    holders.set(service.office, parsed);
  }
  let roles: ReturnType<typeof projectTempleDefaultRoles>;
  try {
    roles = projectTempleDefaultRoles(schema, holders, offices);
  } catch {
    fail("INVALID_SETTINGS");
  }
  const context: TempleParticipantDefaultContext = Object.freeze({
    version: 1,
    templeId: request.templeId,
    ritualId: request.ritualId,
    locale: "en",
    contentSha256: scope.contentSha256,
    mapping: resolution.mapping,
    roles,
  });
  let nextTransitionMs: number | null = null;
  for (const service of services)
    if (requiredOffices.has(service.office))
      for (const boundary of [service.startsAtMs, service.endsAtMs])
        if (
          boundary !== null &&
          boundary > observedAtMs &&
          (nextTransitionMs === null || boundary < nextTransitionMs)
        )
          nextTransitionMs = boundary;
  const provenanceRoles = schema.roles.map((role) => {
    const office = offices.get(role.role) ?? null,
      service = selected.find((row) => row.office === office);
    return {
      role: role.role,
      office,
      appointmentId: service?.appointmentId ?? null,
      membershipId: service?.membershipId ?? null,
      settingsRevision: office ? (holders.get(office)?.revision ?? 0) : 0,
    };
  });
  const baselineTag = sha(
    "magickli/temple-participant-defaults/v1\n" +
      JSON.stringify({
        context,
        extractor: serializeRitualParticipantBindingSchema(schema),
        artifactId: scope.artifactId,
        roles: provenanceRoles,
      }),
  );
  return Object.freeze({
    context,
    schema,
    observedAtMs,
    nextTransitionMs,
    baselineTag,
  });
}

/**
 * On-demand internal kernel, never a read grant or an admin snapshot. SHARE on
 * temple/counter excludes normal writers and observes raw departure atomically.
 * Holder grant/period/settings reads MUST stay lock-free after the counter:
 * a raw departure can hold those rows while waiting for that same counter.
 */
export function createSqlTempleParticipantDefaultReader(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  return async (input: unknown): Promise<TempleParticipantDefaultResult> => {
    try {
      const request = parseTempleParticipantDefaultRequest(input);
      if (!request) fail("INVALID_REQUEST");
      const actorId = await getVerifiedActorId();
      if (!isParticipantSettingsId(actorId)) fail("NOT_AUTHENTICATED");
      if (actorId !== request.expectedActorId) fail("ACCOUNT_CHANGED");
      return await database.transaction(
        async (tx): Promise<TempleParticipantDefaultResult> => {
          const resolved = await resolveTempleDefaultsInTx(
            tx,
            request,
            actorId,
          );
          return Object.freeze({
            ok: true,
            context: resolved.context,
            freshness: Object.freeze({
              observedAtMs: resolved.observedAtMs,
              nextTransitionMs: resolved.nextTransitionMs,
            }),
            provenance: Object.freeze({ baselineTag: resolved.baselineTag }),
          });
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      return Object.freeze({
        ok: false,
        code:
          error instanceof TempleRitualScopeFailure
            ? error.code
            : "UNAVAILABLE",
      });
    }
  };
}
