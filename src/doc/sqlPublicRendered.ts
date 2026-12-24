import "server-only";
import { isUuidV7 } from "../lib/ids";
import { getRitualAccess } from "./access";
import { decodePublicV2, publicReadingGeneration } from "./publicReadingV2";
import { loadSqlRitualParent, sqlRitualPolicy } from "./sqlPolicy";
import type { SqlRitualMetadata, SqlRitualReadDatabase } from "./sqlReads";
import { selectSqlRenderedRitual } from "./sqlRendered";
import { selectSqlRenderedRitualV2 } from "./sqlRenderedV2";

/** Existing public metadata; a session can never supply editing rights here. */
export type SqlPublicRitualMetadata = Omit<SqlRitualMetadata, "canEdit"> & {
  canEdit: false;
};

/** Stored output version owns interpretation; no source, history or pointer IDs. */
export type SqlPublicRenderedRitual = {
  ritual: SqlPublicRitualMetadata;
  contentJson: string;
  contentSha256: string;
} & ({ kind: "v1" } | { kind: "v2"; generation: string });

/** Anonymous presentation boundary, independent of sessions and offline leases. */
export interface SqlPublicRenderedReader {
  getRendered(ritualId: string): Promise<SqlPublicRenderedRitual | null>;
}

/**
 * Authorize the live public parent and read its exact selected output in one
 * snapshot. Keep the pinned legacy projection first: its hash spelling and
 * archive behavior must not inherit the stricter profile-2 identity checks.
 */
export function createSqlPublicRenderedReader(
  db: SqlRitualReadDatabase,
): SqlPublicRenderedReader {
  return {
    async getRendered(ritualId) {
      if (!isUuidV7(ritualId)) return null;
      const id = ritualId.toLowerCase();
      return db.transaction(
        async (tx) => {
          const row = await loadSqlRitualParent(tx, id);
          if (
            !row ||
            row.currentRevisionId === null ||
            !getRitualAccess(sqlRitualPolicy(row), null).read
          )
            return null;
          const ritual: SqlPublicRitualMetadata = {
            id: row.id,
            title: row.title,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            canEdit: false,
          };
          const legacy = await selectSqlRenderedRitual(tx, row);
          if (legacy) return { kind: "v1" as const, ritual, ...legacy };
          if (row.currentCompiledArtifactId === null) return null;
          // This selector binds the same pointer and revision, only for version 2.
          // A query failure propagates; it is never a reason to try another copy.
          const selected = await selectSqlRenderedRitualV2(tx, row);
          if (!selected) return null;
          const bytes = decodePublicV2(
            selected.contentJson,
            selected.contentSha256,
          );
          if (!bytes) return null;
          return {
            kind: "v2" as const,
            ritual,
            ...bytes,
            generation: publicReadingGeneration({
              ritualId: row.id,
              artifactId: row.currentCompiledArtifactId,
              contentSha256: bytes.contentSha256,
            }),
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
  };
}
