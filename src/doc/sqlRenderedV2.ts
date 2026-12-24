import "server-only";
import { and, eq } from "drizzle-orm";
import { ritualCompiledArtifacts } from "../db/schema/rituals";
import type { SqlRitualParentRow, SqlRitualSelectDatabase } from "./sqlPolicy";

/**
 * Exact profile-2 bytes from an already-authorized transaction snapshot. A null
 * pointer never falls back to an archive; this neither validates reader grammar
 * nor authorizes the parent. Stored hashes are checked again by manifest parsing.
 */
export async function selectSqlRenderedRitualV2(
  tx: SqlRitualSelectDatabase,
  parent: Pick<
    SqlRitualParentRow,
    "currentRevisionId" | "currentCompiledArtifactId"
  >,
): Promise<Readonly<{ contentJson: string; contentSha256: string }> | null> {
  const { currentRevisionId, currentCompiledArtifactId } = parent;
  if (currentRevisionId === null || currentCompiledArtifactId === null)
    return null;
  const rows = await tx
    .select({
      artifactId: ritualCompiledArtifacts.id,
      revisionId: ritualCompiledArtifacts.revisionId,
      contentJson: ritualCompiledArtifacts.contentJson,
      contentSha256: ritualCompiledArtifacts.contentSha256,
      outputFormat: ritualCompiledArtifacts.outputFormat,
      outputFormatVersion: ritualCompiledArtifacts.outputFormatVersion,
    })
    .from(ritualCompiledArtifacts)
    .where(
      and(
        eq(ritualCompiledArtifacts.id, currentCompiledArtifactId),
        eq(ritualCompiledArtifacts.revisionId, currentRevisionId),
        eq(ritualCompiledArtifacts.outputFormat, "json-rich-text"),
        eq(ritualCompiledArtifacts.outputFormatVersion, "2"),
      ),
    )
    .limit(2);
  if (rows.length === 0) return null;
  const row = rows[0];
  if (
    rows.length !== 1 ||
    row.artifactId !== currentCompiledArtifactId ||
    row.revisionId !== currentRevisionId ||
    row.outputFormat !== "json-rich-text" ||
    row.outputFormatVersion !== "2" ||
    typeof row.contentJson !== "string" ||
    typeof row.contentSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(row.contentSha256)
  )
    throw new TypeError("Invalid selected profile-2 ritual output");
  return Object.freeze({
    contentJson: row.contentJson,
    contentSha256: row.contentSha256,
  });
}
