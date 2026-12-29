import "server-only";
import { sqlRitualPolicy } from "../doc/sqlPolicy";
import { listReadableSqlRituals } from "../doc/sqlReads";
import type { OfficerSqlDatabase } from "./officerRead";
import { isParticipantSettingsId } from "./participantSettings";
import {
  loadSelectedTemplePrincipal,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

/** SSR-only title list, not artifact validation, mapping state or a new read grant. */
export interface RitualOfficeMappingChoicePage {
  readonly rituals: readonly { readonly id: string; readonly title: string }[];
  readonly nextCursor: string | null;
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
          if (
            row.currentCompiledArtifactId === null ||
            (after !== undefined && row.id <= after)
          )
            return false;
          const policy = sqlRitualPolicy(row);
          return (
            policy !== null &&
            (policy.scope.kind !== "temple" ||
              policy.scope.templeId === templeId)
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
