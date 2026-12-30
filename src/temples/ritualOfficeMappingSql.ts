import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { templeRitualOfficeMappings } from "../db/schema/ritualOfficeMappings";
import { canonicalOfficeForRole } from "./canonicalOfficeMapping";
import {
  type CeremonyOfficeDefaultsReply,
  ceremonyOfficeDefaultsKernelFailure,
} from "./ceremonyOfficeDefaults";
import type { OfficerSqlDatabase } from "./officerRead";
import {
  parseTempleParticipantDefaultRequest,
  ritualOfficeResolutionProblem,
  type TempleParticipantDefaultFailure,
  type TempleParticipantDefaultRequest,
} from "./participantDefaults";
import { isParticipantSettingsId } from "./participantSettings";
import {
  equalRitualOfficeMappingState,
  isBindableRitualMappingRole,
  parseStoredRitualOfficeMapping,
  RITUAL_OFFICE_MAPPING_MAX_REVISION,
  type RitualOfficeOverrides,
  resolveRitualOfficeMapping,
  type StoredRitualOfficeMapping,
} from "./ritualOfficeMapping";
import { parseSaveRitualOfficeMapping } from "./ritualOfficeMappingCommands";
import { parseOpenCurrentRitualOfficeMapping } from "./ritualOfficeMappingOpen";
import {
  type AuthorizedTempleRitualScope,
  loadAuthorizedTempleRitualScope,
  loadCurrentTempleRitualMappingScope,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
export type RitualOfficeMappingFailure =
  | TempleParticipantDefaultFailure
  | "INVALID_MAPPING"
  | "MAPPING_STALE"
  | "REVISION_CHANGED"
  | "REVISION_EXHAUSTED";
/** Private management state; never a default-context DTO or authority to load member data. */
export interface RitualOfficeMappingSnapshot {
  readonly version: 1;
  readonly templeId: string;
  readonly ritualId: string;
  readonly locale: "en";
  readonly contentSha256: string;
  readonly bindingSchemaSha256: string;
  readonly storedBindingSchemaSha256: string | null;
  readonly revision: number;
  readonly status: "default" | "current" | "stale";
  readonly overrides: RitualOfficeOverrides;
  readonly removedRoles: readonly string[];
  readonly roles: readonly {
    readonly role: string;
    readonly bindable: boolean;
    readonly defaultOffice: string | null;
  }[];
}
export type RitualOfficeMappingReadResult =
  | { readonly ok: true; readonly snapshot: RitualOfficeMappingSnapshot }
  | { readonly ok: false; readonly code: RitualOfficeMappingFailure };
export type RitualOfficeMappingSaveResult =
  | Extract<RitualOfficeMappingReadResult, { ok: false }>
  | {
      readonly ok: true;
      readonly snapshot: RitualOfficeMappingSnapshot;
      readonly unchanged: boolean;
    };
class MappingFailure extends Error {
  constructor(readonly code: RitualOfficeMappingFailure) {
    super(code);
  }
}
function fail(code: RitualOfficeMappingFailure): never {
  throw new MappingFailure(code);
}
function failure(error: unknown): {
  ok: false;
  code: RitualOfficeMappingFailure;
} {
  if (
    error instanceof MappingFailure ||
    error instanceof TempleRitualScopeFailure
  )
    return { ok: false, code: error.code };
  const seen = new Set<unknown>();
  let current = error;
  for (
    let i = 0;
    i < 5 && current && typeof current === "object" && !seen.has(current);
    i++
  ) {
    seen.add(current);
    const row = current as { code?: unknown; cause?: unknown };
    if (row.code === "23505") return { ok: false, code: "REVISION_CHANGED" };
    if (row.code === "23503") return { ok: false, code: "NOT_FOUND" };
    current = row.cause;
  }
  return { ok: false, code: "UNAVAILABLE" };
}
const fields = {
  schemaVersion: templeRitualOfficeMappings.schemaVersion,
  revision: templeRitualOfficeMappings.revision,
  bindingSchemaSha256: templeRitualOfficeMappings.bindingSchemaSha256,
  overrides: templeRitualOfficeMappings.overrides,
};
type MappingTarget = Pick<
  TempleParticipantDefaultRequest,
  "templeId" | "ritualId"
>;
const where = (request: MappingTarget) =>
  and(
    eq(templeRitualOfficeMappings.templeId, request.templeId),
    eq(templeRitualOfficeMappings.ritualId, request.ritualId),
  );
async function currentMapping(
  tx: Transaction,
  request: MappingTarget,
  writing: boolean,
): Promise<StoredRitualOfficeMapping | null> {
  const query = tx
    .select(fields)
    .from(templeRitualOfficeMappings)
    .where(where(request))
    .limit(2);
  const rows = writing ? await query.for("update") : await query;
  if (rows.length === 0) return null;
  if (rows.length !== 1) fail("INVALID_MAPPING");
  const parsed = parseStoredRitualOfficeMapping(rows[0]);
  if (!parsed) fail("INVALID_MAPPING");
  return parsed;
}
function snapshot(
  request: MappingTarget,
  scope: AuthorizedTempleRitualScope,
  current: StoredRitualOfficeMapping | null,
): RitualOfficeMappingSnapshot {
  const resolution = resolveRitualOfficeMapping(
    scope.schema,
    scope.bindingSchemaSha256,
    current,
  );
  if (!resolution.ok && resolution.code !== "MAPPING_STALE")
    fail(resolution.code);
  const roleKeys = new Set(scope.schema.roles.map(({ role }) => role));
  return Object.freeze({
    version: 1,
    templeId: request.templeId,
    ritualId: request.ritualId,
    locale: "en",
    contentSha256: scope.contentSha256,
    bindingSchemaSha256: scope.bindingSchemaSha256,
    storedBindingSchemaSha256: current?.bindingSchemaSha256 ?? null,
    revision: current?.revision ?? 0,
    status: !resolution.ok
      ? "stale"
      : resolution.mapping === "canonical-office-v1"
        ? "default"
        : "current",
    overrides: current?.overrides ?? Object.freeze({}),
    removedRoles: Object.freeze(
      Object.keys(current?.overrides ?? {}).filter(
        (role) => !roleKeys.has(role),
      ),
    ),
    roles: Object.freeze(
      scope.schema.roles.map(({ role }) =>
        Object.freeze({
          role,
          bindable: isBindableRitualMappingRole(role),
          defaultOffice: canonicalOfficeForRole(role),
        }),
      ),
    ),
  });
}

/** Current-member administrators only; complete-state retries never claim operation authorship. */
export function createSqlRitualOfficeMappingService(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  async function actor(expectedActorId: string) {
    const actorId = await getVerifiedActorId();
    if (!isParticipantSettingsId(actorId)) fail("NOT_AUTHENTICATED");
    if (actorId !== expectedActorId) fail("ACCOUNT_CHANGED");
    return actorId;
  }
  // Projection remains inside the same authorized read transaction for both consumers.
  async function readMapping<T>(
    request: TempleParticipantDefaultRequest,
    actorId: string,
    project: (
      scope: AuthorizedTempleRitualScope,
      current: StoredRitualOfficeMapping | null,
    ) => T,
  ): Promise<T> {
    return database.transaction(
      async (tx) => {
        const scope = await loadAuthorizedTempleRitualScope(
          tx,
          request,
          actorId,
          "mapping-read",
        );
        const current = await currentMapping(tx, request, false);
        return project(scope, current);
      },
      { isolationLevel: "read committed" },
    );
  }
  return {
    async openCurrent(input: unknown): Promise<RitualOfficeMappingReadResult> {
      try {
        const request = parseOpenCurrentRitualOfficeMapping(input);
        if (!request) fail("INVALID_REQUEST");
        const actorId = await actor(request.expectedActorId);
        return await database.transaction(
          async (tx) => {
            const scope = await loadCurrentTempleRitualMappingScope(
              tx,
              request,
              actorId,
            );
            const current = await currentMapping(tx, request, false);
            return { ok: true, snapshot: snapshot(request, scope, current) };
          },
          { isolationLevel: "read committed" },
        );
      } catch (error) {
        return failure(error);
      }
    },
    async read(input: unknown): Promise<RitualOfficeMappingReadResult> {
      try {
        const request = parseTempleParticipantDefaultRequest(input);
        if (!request) fail("INVALID_REQUEST");
        const actorId = await actor(request.expectedActorId);
        return await readMapping(request, actorId, (scope, current) => ({
          ok: true as const,
          snapshot: snapshot(request, scope, current),
        }));
      } catch (error) {
        return failure(error);
      }
    },
    /** Exact office choices only: no holders, profile settings, history or ceremony reads. */
    async resolveOfficeDefaults(
      input: unknown,
    ): Promise<CeremonyOfficeDefaultsReply> {
      try {
        const request = parseTempleParticipantDefaultRequest(input);
        if (!request) fail("INVALID_REQUEST");
        const actorId = await actor(request.expectedActorId);
        return await readMapping(request, actorId, (scope, current) => {
          const resolution = resolveRitualOfficeMapping(
            scope.schema,
            scope.bindingSchemaSha256,
            current,
          );
          if (!resolution.ok) fail(resolution.code);
          if (ritualOfficeResolutionProblem(scope.schema, resolution.offices))
            fail("INVALID_MAPPING");
          return Object.freeze({
            ok: true as const,
            templeId: request.templeId,
            ritualId: request.ritualId,
            contentSha256: scope.contentSha256,
            roles: Object.freeze(
              scope.schema.roles.map(({ role }) =>
                Object.freeze({
                  role,
                  office: resolution.offices.get(role) ?? null,
                }),
              ),
            ),
          });
        });
      } catch (error) {
        return ceremonyOfficeDefaultsKernelFailure(failure(error).code);
      }
    },
    async save(input: unknown): Promise<RitualOfficeMappingSaveResult> {
      try {
        const request = parseSaveRitualOfficeMapping(input);
        if (!request) fail("INVALID_REQUEST");
        const actorId = await actor(request.expectedActorId);
        return await database.transaction(
          async (tx) => {
            const scope = await loadAuthorizedTempleRitualScope(
              tx,
              request,
              actorId,
              "mapping-write",
            );
            if (request.bindingSchemaSha256 !== scope.bindingSchemaSha256)
              fail("MAPPING_STALE");
            const roleKeys = new Set(
              scope.schema.roles.map(({ role }) => role),
            );
            if (
              Object.keys(request.overrides).some((role) => !roleKeys.has(role))
            )
              fail("INVALID_REQUEST");
            const current = await currentMapping(tx, request, true),
              revision = current?.revision ?? 0;
            // Even a full reset must not overwrite corrupt/future stored state. Valid
            // old-role state is explicitly stale and can be corrected against this schema.
            snapshot(request, scope, current);
            if (request.expectedRevision > revision) fail("REVISION_CHANGED");
            if (
              equalRitualOfficeMappingState(
                current,
                request.overrides,
                scope.bindingSchemaSha256,
              )
            )
              return {
                ok: true,
                unchanged: true,
                snapshot: snapshot(request, scope, current),
              };
            if (request.expectedRevision !== revision) fail("REVISION_CHANGED");
            if (revision >= RITUAL_OFFICE_MAPPING_MAX_REVISION)
              fail("REVISION_EXHAUSTED");
            const bindingSchemaSha256 = Object.keys(request.overrides).length
              ? scope.bindingSchemaSha256
              : null;
            const values = {
              schemaVersion: 1,
              revision: revision + 1,
              bindingSchemaSha256,
              overrides: request.overrides,
              updatedAt: sql`pg_catalog.date_trunc('milliseconds',pg_catalog.clock_timestamp())`,
            };
            const rows = current
              ? await tx
                  .update(templeRitualOfficeMappings)
                  .set(values)
                  .where(
                    and(
                      where(request),
                      eq(templeRitualOfficeMappings.revision, revision),
                    ),
                  )
                  .returning(fields)
              : await tx
                  .insert(templeRitualOfficeMappings)
                  .values({
                    templeId: request.templeId,
                    ritualId: request.ritualId,
                    ...values,
                  })
                  .returning(fields);
            if (rows.length !== 1) fail("REVISION_CHANGED");
            const saved = parseStoredRitualOfficeMapping(rows[0]);
            if (!saved) fail("INVALID_MAPPING");
            return {
              ok: true,
              unchanged: false,
              snapshot: snapshot(request, scope, saved),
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
