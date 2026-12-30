import "server-only";
import { type SqlRitualParentRow, sqlRitualPolicy } from "../doc/sqlPolicy";
import {
  listReadableSqlRituals,
  listReadableSqlRitualsById,
} from "../doc/sqlReads";
import type { OfficerSqlDatabase } from "./officerRead";
import { isParticipantSettingsId } from "./participantSettings";
import { parseRitualTitleLookup } from "./ritualTitleLookup";
import {
  loadSelectedTemplePrincipal,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

/** SSR-only title list, not artifact validation, mapping state or a new read grant. */
export interface RitualOfficeMappingChoicePage {
  readonly rituals: readonly { readonly id: string; readonly title: string }[];
  readonly nextCursor: string | null;
}

/** Shared chooser boundary after normal catalog access: never borrow another temple's ritual even if independently readable. */
export function isSelectedTempleRitualChoice(
  row: SqlRitualParentRow,
  templeId: string,
): boolean {
  if (row.currentCompiledArtifactId === null) return false;
  const policy = sqlRitualPolicy(row);
  return (
    policy !== null &&
    (policy.scope.kind !== "temple" || policy.scope.templeId === templeId)
  );
}

/** Current optional decorations only: fresh selected-temple admin authority and actual bounded catalog SQL. */
export async function readSelectedTempleRitualTitles(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  input: unknown,
): Promise<{
  readonly templeId: string;
  readonly rituals: readonly { readonly id: string; readonly title: string }[];
}> {
  const request = parseRitualTitleLookup(input);
  if (!request) throw new TempleRitualScopeFailure("INVALID_REQUEST");
  const actorId = await getVerifiedActorId();
  if (!isParticipantSettingsId(actorId))
    throw new TempleRitualScopeFailure("NOT_AUTHENTICATED");
  if (actorId !== request.expectedActorId)
    throw new TempleRitualScopeFailure("ACCOUNT_CHANGED");
  return database.transaction(
    async (tx) => {
      const principal = await loadSelectedTemplePrincipal(
        tx,
        request.templeId,
        actorId,
        "mapping-read",
      );
      const readable = await listReadableSqlRitualsById(
        tx,
        principal,
        request.ritualIds,
      );
      return Object.freeze({
        templeId: request.templeId,
        rituals: Object.freeze(
          readable
            .filter(({ row }) =>
              isSelectedTempleRitualChoice(row, request.templeId),
            )
            .map(({ row }) => Object.freeze({ id: row.id, title: row.title })),
        ),
      });
    },
    { isolationLevel: "read committed" },
  );
}

/** Reuse the ritual catalog's actual access evaluation under the locked selected-temple principal. */
export async function readRitualOfficeMappingChoices(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  templeId: unknown,
  after: unknown = undefined,
): Promise<RitualOfficeMappingChoicePage> {
  if (
    !isParticipantSettingsId(templeId) ||
    (after !== undefined && !isParticipantSettingsId(after))
  )
    throw new TempleRitualScopeFailure("INVALID_REQUEST");
  const actorId = await getVerifiedActorId();
  if (!isParticipantSettingsId(actorId))
    throw new TempleRitualScopeFailure("NOT_AUTHENTICATED");
  return database.transaction(
    async (tx) => {
      const principal = await loadSelectedTemplePrincipal(
        tx,
        templeId,
        actorId,
        "mapping-read",
      );
      const readable = await listReadableSqlRituals(tx, principal);
      const rows = readable
        .filter(({ row }) => {
          return (
            (after === undefined || row.id > after) &&
            isSelectedTempleRitualChoice(row, templeId)
          );
        })
        .slice(0, 51);
      const rituals = rows
        .slice(0, 50)
        .map(({ row }) => Object.freeze({ id: row.id, title: row.title }));
      return Object.freeze({
        rituals: Object.freeze(rituals),
        nextCursor: rows.length > 50 ? rituals.at(-1)!.id : null,
      });
    },
    { isolationLevel: "read committed" },
  );
}
