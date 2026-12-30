import "server-only";
import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  templeMembershipPeriods,
  templeMemberships,
  temples,
} from "../db/schema/memberships";
import { getRitualAccess, type RitualPrincipal } from "../doc/access";
import {
  OFFICE_MAPPING_APPLICABILITY_DOMAIN,
  serializeRitualOfficeMappingApplicability,
} from "../doc/ritualOfficeMappingApplicability";
import {
  type RitualParticipantBindingSchema,
  readRitualParticipantBindingSchema,
} from "../doc/ritualParticipantBindings";
import {
  loadSqlRitualParent,
  loadSqlRitualPrincipal,
  sqlRitualPolicy,
} from "../doc/sqlPolicy";
import { selectSqlRenderedRitualV2 } from "../doc/sqlRenderedV2";
import type { OfficerSqlDatabase } from "./officerRead";
import type {
  TempleParticipantDefaultFailure,
  TempleParticipantDefaultRequest,
} from "./participantDefaults";

type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
/** Safe internal code only; raw database causes never become consumer-visible text. */
export class TempleRitualScopeFailure extends Error {
  constructor(readonly code: TempleParticipantDefaultFailure) {
    super(code);
  }
}
function fail(code: TempleParticipantDefaultFailure): never {
  throw new TempleRitualScopeFailure(code);
}
const sha = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
/** Scope facts only: neither a directory, raw artifact, admin snapshot nor a delivery grant. */
export interface AuthorizedTempleRitualScope {
  readonly artifactId: string;
  readonly contentSha256: string;
  readonly schema: RitualParticipantBindingSchema;
  readonly bindingSchemaSha256: string;
}

/**
 * Caller first owns the request and matches it to a fresh verified session.
 * Common parent/principal/ritual lock ordering for ordinary contexts and mapping
 * management. Management still requires current enrollment and ritual access;
 * global administration never bypasses selected-temple membership.
 */
export async function loadAuthorizedTempleRitualScope(
  tx: Transaction,
  request: TempleParticipantDefaultRequest,
  actorId: string,
  mode: "context-read" | "mapping-read" | "mapping-write",
): Promise<AuthorizedTempleRitualScope> {
  if (actorId !== request.expectedActorId) fail("ACCOUNT_CHANGED");
  const principal = await loadSelectedTemplePrincipal(
    tx,
    request.templeId,
    actorId,
    mode,
  );
  return loadRitualScope(tx, request, principal, {
    mode,
    expected: { pinned: request.expectedContentSha256 },
  });
}

/** Shared locked enrollment phase; management never bypasses selected-temple membership. */
export async function loadSelectedTemplePrincipal(
  tx: Transaction,
  templeId: string,
  actorId: string,
  mode: "context-read" | "mapping-read" | "mapping-write",
): Promise<RitualPrincipal> {
  await tx.execute(
    sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
  );
  const [temple] = await tx
    .select({ id: temples.id })
    .from(temples)
    .where(eq(temples.id, templeId))
    .for(mode === "mapping-write" ? "no key update" : "share");
  if (!temple) fail("NOT_FOUND");
  const principal = await loadSqlRitualPrincipal(tx, actorId, true);
  if (!principal) fail("NOT_AUTHENTICATED");
  const membership = principal.templeMemberships.find(
    (grant) => grant.templeId === templeId,
  );
  if (
    !membership ||
    (mode !== "context-read" && !principal.globalAdmin && !membership.admin)
  )
    fail("NOT_FOUND");
  const [actorGrant] = await tx
    .select({ id: templeMemberships.id })
    .from(templeMemberships)
    .where(
      and(
        eq(templeMemberships.userId, actorId),
        eq(templeMemberships.templeId, templeId),
      ),
    );
  if (!actorGrant) fail("NOT_FOUND");
  const [actorPeriod] = await tx
    .select({ id: templeMembershipPeriods.membershipId })
    .from(templeMembershipPeriods)
    .where(
      and(
        eq(templeMembershipPeriods.membershipId, actorGrant.id),
        eq(templeMembershipPeriods.userId, actorId),
        eq(templeMembershipPeriods.templeId, templeId),
        isNull(templeMembershipPeriods.leftAt),
      ),
    );
  if (!actorPeriod) fail("NOT_FOUND");
  return principal;
}

type RitualExpectation =
  | {
      mode: "context-read" | "mapping-read" | "mapping-write";
      expected: { pinned: string };
    }
  | { mode: "mapping-read"; expected: { current: true } };

/** Explicit management opening only; context delivery always uses the pinned loader. */
export async function loadCurrentTempleRitualMappingScope(
  tx: Transaction,
  request: Pick<
    TempleParticipantDefaultRequest,
    "templeId" | "ritualId" | "expectedActorId"
  >,
  actorId: string,
): Promise<AuthorizedTempleRitualScope> {
  if (actorId !== request.expectedActorId) fail("ACCOUNT_CHANGED");
  const principal = await loadSelectedTemplePrincipal(
    tx,
    request.templeId,
    actorId,
    "mapping-read",
  );
  return loadRitualScope(tx, request, principal, {
    mode: "mapping-read",
    expected: { current: true },
  });
}

/** Bootstrap suffix only: authenticate the principal before validating the same locked ritual/content policy. */
export async function loadTempleContextSelectionScope(
  tx: Transaction,
  request: Omit<TempleParticipantDefaultRequest, "templeId">,
  actorId: string,
): Promise<AuthorizedTempleRitualScope> {
  if (actorId !== request.expectedActorId) fail("ACCOUNT_CHANGED");
  const principal = await loadSqlRitualPrincipal(tx, actorId, true);
  if (!principal) fail("NOT_AUTHENTICATED");
  return loadRitualScope(tx, { ...request, templeId: null }, principal, {
    mode: "context-read",
    expected: { pinned: request.expectedContentSha256 },
  });
}

/** Current policy only; callers first establish the selected temple enrollment.
 * Historical ceremony reads/replays must not require today's content artifact. */
export async function loadAuthorizedTempleRitualPolicy(
  tx: Transaction,
  request: { readonly templeId: string | null; readonly ritualId: string },
  principal: RitualPrincipal,
) {
  const parent = await loadSqlRitualParent(tx, request.ritualId, "share");
  if (!parent) fail("NOT_FOUND");
  const policy = sqlRitualPolicy(parent);
  if (!policy || !getRitualAccess(policy, principal).read) fail("NOT_FOUND");
  if (
    policy.scope.kind === "temple" &&
    policy.scope.templeId !== request.templeId
  )
    fail("NOT_FOUND");
  return parent;
}

async function loadRitualScope(
  tx: Transaction,
  request: { readonly templeId: string | null; readonly ritualId: string },
  principal: RitualPrincipal,
  expectation: RitualExpectation,
): Promise<AuthorizedTempleRitualScope> {
  const parent = await loadAuthorizedTempleRitualPolicy(tx, request, principal);
  return loadAuthorizedTempleRitualContent(tx, parent, expectation.expected);
}

/** Exact current output from an already-authorized, SHARE-locked policy row.
 * This suffix grants no permission and never substitutes a historical artifact. */
export async function loadAuthorizedTempleRitualContent(
  tx: Transaction,
  parent: NonNullable<Awaited<ReturnType<typeof loadSqlRitualParent>>>,
  expected: { readonly pinned: string } | { readonly current: true },
): Promise<AuthorizedTempleRitualScope> {
  let artifact: Awaited<ReturnType<typeof selectSqlRenderedRitualV2>>;
  try {
    artifact = await selectSqlRenderedRitualV2(tx, parent);
  } catch (error) {
    if (error instanceof TypeError) fail("INVALID_CONTENT");
    throw error;
  }
  if (!artifact || parent.currentCompiledArtifactId === null)
    fail("UNSUPPORTED_CONTENT");
  if (sha(artifact.contentJson) !== artifact.contentSha256)
    fail("INVALID_CONTENT");
  if ("pinned" in expected && artifact.contentSha256 !== expected.pinned)
    fail("CONTENT_CHANGED");
  const schema = readRitualParticipantBindingSchema(artifact.contentJson);
  if (!schema) fail("UNSUPPORTED_CONTENT");
  return Object.freeze({
    artifactId: parent.currentCompiledArtifactId,
    contentSha256: artifact.contentSha256,
    schema,
    bindingSchemaSha256: sha(
      OFFICE_MAPPING_APPLICABILITY_DOMAIN +
        serializeRitualOfficeMappingApplicability(schema),
    ),
  });
}
