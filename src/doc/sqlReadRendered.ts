import "server-only";
import { and, eq, inArray, type SQLWrapper } from "drizzle-orm";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
} from "../db/schema/rituals";
import type { SqlRitualParentRow, SqlRitualSelectDatabase } from "./sqlPolicy";
import { selectedSqlLegacyArchive } from "./sqlRendered";

type Ref = string | SQLWrapper;
type Identity = {
  contentSha256: string;
  revisionId: string;
  outputFormat: "json-rich-text";
};
/** Selected supported identity only; private compiled content is not projected. */
export type SqlRitualReadRenderIdentity = Identity &
  (
    | { source: "artifact"; artifactId: string; outputFormatVersion: "1" }
    | { source: "artifact"; artifactId: string; outputFormatVersion: "2" }
    | { source: "archive"; artifactId: null; outputFormatVersion: "1" }
  );

/** New read protocols only; the existing V1 predicate remains independently pinned. */
export function selectedSqlReadArtifact(parent: {
  currentRevisionId: Ref;
  currentCompiledArtifactId: Ref;
}) {
  return and(
    eq(ritualCompiledArtifacts.id, parent.currentCompiledArtifactId),
    eq(ritualCompiledArtifacts.revisionId, parent.currentRevisionId),
    eq(ritualCompiledArtifacts.outputFormat, "json-rich-text"),
    inArray(ritualCompiledArtifacts.outputFormatVersion, ["1", "2"]),
  );
}

/**
 * Call only after authorizing this parent in the same snapshot. An existing
 * selected pointer never falls back to another artifact or an archive. Missing
 * or unsupported output returns null; impossible query results throw.
 */
export async function selectSqlReadRenderIdentity(
  tx: SqlRitualSelectDatabase,
  parent: Readonly<
    Pick<
      SqlRitualParentRow,
      "id" | "currentRevisionId" | "currentCompiledArtifactId"
    >
  >,
): Promise<SqlRitualReadRenderIdentity | null> {
  const { id, currentRevisionId, currentCompiledArtifactId } = parent;
  if (currentRevisionId === null) return null;
  if (currentCompiledArtifactId !== null) {
    const [artifact] = await tx
      .select({
        artifactId: ritualCompiledArtifacts.id,
        revisionId: ritualCompiledArtifacts.revisionId,
        contentSha256: ritualCompiledArtifacts.contentSha256,
        outputFormat: ritualCompiledArtifacts.outputFormat,
        outputFormatVersion: ritualCompiledArtifacts.outputFormatVersion,
      })
      .from(ritualCompiledArtifacts)
      .where(
        selectedSqlReadArtifact({
          currentRevisionId,
          currentCompiledArtifactId,
        }),
      );
    if (!artifact) return null;
    if (
      artifact.artifactId !== currentCompiledArtifactId ||
      artifact.revisionId !== currentRevisionId ||
      artifact.outputFormat !== "json-rich-text" ||
      !/^[a-f0-9]{64}$/.test(artifact.contentSha256)
    )
      throw new TypeError("Invalid selected ritual identity");
    const identity = {
      source: "artifact" as const,
      artifactId: artifact.artifactId,
      revisionId: artifact.revisionId,
      contentSha256: artifact.contentSha256,
      outputFormat: "json-rich-text" as const,
    };
    switch (artifact.outputFormatVersion) {
      case "1":
        return { ...identity, outputFormatVersion: "1" };
      case "2":
        return { ...identity, outputFormatVersion: "2" };
      default:
        throw new TypeError("Invalid selected ritual identity");
    }
  }
  const [archive] = await tx
    .select({
      ritualId: legacyRitualCompiledArchives.ritualId,
      revisionId: legacyRitualCompiledArchives.claimedRevisionId,
      contentSha256: legacyRitualCompiledArchives.contentSha256,
    })
    .from(legacyRitualCompiledArchives)
    .where(selectedSqlLegacyArchive({ id, currentRevisionId }));
  if (!archive) return null;
  if (
    archive.ritualId !== id ||
    archive.revisionId !== currentRevisionId ||
    !/^[a-f0-9]{64}$/.test(archive.contentSha256)
  )
    throw new TypeError("Invalid selected ritual identity");
  return {
    source: "archive",
    artifactId: null,
    revisionId: archive.revisionId,
    contentSha256: archive.contentSha256,
    outputFormat: "json-rich-text",
    outputFormatVersion: "1",
  };
}
