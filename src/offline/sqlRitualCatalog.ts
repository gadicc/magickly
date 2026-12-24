import "server-only";
import { and, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { temples } from "../db/schema/memberships";
import {
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  rituals,
} from "../db/schema/rituals";
import { countHallRowsInJson, HALL_MARKER } from "../doc/ritualHallCount";
import { liveRitual, loadSqlRitualPrincipal } from "../doc/sqlPolicy";
import { selectedSqlReadArtifact } from "../doc/sqlReadRendered";
import {
  listReadableSqlRituals,
  type SqlRitualReadDatabase,
} from "../doc/sqlReads";
import {
  selectedSqlArtifact,
  selectedSqlLegacyArchive,
} from "../doc/sqlRendered";
import { isUuidV7 } from "../lib/ids";
import { isRitualBundlePublicationPolicyId } from "./ritualBundlePublication";
import type { RitualCapabilitiesV1 } from "./ritualCapabilities";
import {
  catalogOutputVersions,
  LEGACY_RITUAL_CATALOG_CAPABILITIES,
  RITUAL_CATALOG_UNAVAILABLE,
  type SqlRitualCatalogResult,
} from "./ritualCatalogHttp";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import {
  completedIntent,
  intentBindsSelection,
  newestBundleFirst,
} from "./sqlRitualBundleReads";

const artifactJson = ritualCompiledArtifacts.contentJson;
/** Marker occurrences in the stored text; the content never leaves Postgres. */
const artifactHallCount = sql<
  number | null
>`(char_length(${artifactJson}) - char_length(replace(${artifactJson}, ${HALL_MARKER}::text, ''))) / ${HALL_MARKER.length}::integer`;
/** The selected output, by the rule `selectSqlRenderedRitual` applies. */
const artifactJoin = and(
  isNotNull(rituals.currentCompiledArtifactId),
  selectedSqlArtifact(rituals),
);
const supportedArtifactJoin = and(
  isNotNull(rituals.currentCompiledArtifactId),
  selectedSqlReadArtifact(rituals),
);
const archiveJoin = and(
  isNull(rituals.currentCompiledArtifactId),
  selectedSqlLegacyArchive(rituals),
);

export {
  createRitualCatalogHandler,
  RITUAL_CATALOG_UNAVAILABLE,
  type SqlRitualCatalogEntry,
  type SqlRitualCatalogResult,
} from "./ritualCatalogHttp";

/**
 * The signed-in caller's readable rituals of the temples they are a member
 * of (any grade; a global administrator's access to other temples does not
 * add tabs), whose current revision is published, i.e. whose bundle the
 * caller could receive now. One read-only repeatable-read snapshot loads
 * the principal, the ritual list's selection and access
 * (`listReadableSqlRituals`), the selected outputs' digests, the
 * publications, and then the hall counts of the listed rituals only. A
 * ritual is published when its newest accepted publication for the current
 * descriptor binds the current selection, as `createSqlRitualBundleReader`
 * decides; that reader also decodes the bundle, which the catalog does not,
 * so a corrupt publication is listed and then fails to fetch.
 *
 * Returns null when no signed-in user is verified, and "unavailable" when
 * no publication policy is accepted, no known output is compatible, or bundles
 * cannot be delivered: an
 * empty list would tell clients that every downloaded ritual is gone.
 */
export function createSqlRitualCatalogReader(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: {
    acceptedPublicationPolicyIds: readonly string[];
    deliveryAvailable?: boolean;
  },
) {
  // The same validation as createSqlRitualBundleReader.
  if (
    !Array.isArray(options.acceptedPublicationPolicyIds) ||
    options.acceptedPublicationPolicyIds.length > 32 ||
    Array.from(options.acceptedPublicationPolicyIds).some(
      (value) => !isRitualBundlePublicationPolicyId(value),
    )
  )
    throw new RangeError("Invalid ritual bundle publication policy");
  const policies = [...new Set(options.acceptedPublicationPolicyIds)];
  const available = policies.length > 0 && options.deliveryAvailable !== false;
  return async (
    capabilities: RitualCapabilitiesV1 = LEGACY_RITUAL_CATALOG_CAPABILITIES,
  ): Promise<SqlRitualCatalogResult> => {
    const versions = catalogOutputVersions(capabilities);
    const outputJoin =
      versions.size === 1 && versions.has("1")
        ? artifactJoin
        : supportedArtifactJoin;
    const actorId = await getVerifiedActorId();
    if (!isUuidV7(actorId)) return null;
    return db.transaction(
      async (tx): Promise<SqlRitualCatalogResult> => {
        const actor = await loadSqlRitualPrincipal(tx, actorId);
        if (!actor) return null;
        if (!available) return RITUAL_CATALOG_UNAVAILABLE;
        // Version skew cannot authoritatively empty the member's temple tabs.
        if (versions.size === 0) return RITUAL_CATALOG_UNAVAILABLE;
        const memberOf = new Set(
          actor.templeMemberships.map((item) => item.templeId),
        );
        const temple = (await listReadableSqlRituals(tx, actor)).flatMap(
          ({ row }) =>
            row.scope === "temple" &&
            row.templeId !== null &&
            memberOf.has(row.templeId) &&
            row.templeSlug !== null
              ? [{ ...row, templeSlug: row.templeSlug }]
              : [],
        );
        if (temple.length === 0) return [];
        const outputs = await tx
          .select({
            id: rituals.id,
            artifactSha256: ritualCompiledArtifacts.contentSha256,
            artifactVersion: ritualCompiledArtifacts.outputFormatVersion,
            artifactId: ritualCompiledArtifacts.id,
            artifactRevisionId: ritualCompiledArtifacts.revisionId,
            archiveSha256: legacyRitualCompiledArchives.contentSha256,
          })
          .from(rituals)
          .leftJoin(ritualCompiledArtifacts, outputJoin)
          .leftJoin(legacyRitualCompiledArchives, archiveJoin)
          .where(
            and(
              inArray(
                rituals.id,
                temple.map((row) => row.id),
              ),
              liveRitual,
            ),
          );
        const digests = new Map(
          outputs.flatMap((output) => {
            const contentSha256 = output.artifactSha256 ?? output.archiveSha256;
            const outputFormatVersion =
              output.artifactSha256 !== null
                ? output.artifactVersion === "1" ||
                  output.artifactVersion === "2"
                  ? output.artifactVersion
                  : null
                : output.archiveSha256 !== null
                  ? "1"
                  : null;
            if (
              contentSha256 === null ||
              outputFormatVersion === null ||
              !versions.has(outputFormatVersion)
            )
              return [];
            return [
              [
                output.id,
                {
                  contentSha256,
                  outputFormatVersion,
                  artifactId: output.artifactId,
                  revisionId: output.artifactRevisionId,
                },
              ] as const,
            ];
          }),
        );
        const descriptors = new Map(
          temple.flatMap((row) => {
            const digest = digests.get(row.id);
            if (!digest) return [];
            if (digest.outputFormatVersion === "1")
              return [
                [
                  row.id,
                  createRitualRenderDescriptor(row, digest).descriptorSha256,
                ] as const,
              ];
            const { currentRevisionId, currentCompiledArtifactId } = row;
            if (
              currentRevisionId === null ||
              currentCompiledArtifactId === null ||
              digest.revisionId !== currentRevisionId ||
              digest.artifactId !== currentCompiledArtifactId
            )
              throw new TypeError("Invalid selected ritual catalog identity");
            return [
              [
                row.id,
                createRitualRenderDescriptorV2(
                  {
                    id: row.id,
                    version: row.version,
                    currentRevisionId,
                    currentCompiledArtifactId,
                  },
                  digest,
                ).descriptorSha256,
              ] as const,
            ];
          }),
        );
        if (descriptors.size === 0) return [];
        const candidates = await tx
          .select({
            ritualId: ritualBundles.ritualId,
            descriptorSha256: ritualBundlePublicationIntents.descriptorSha256,
            currentRevisionId: ritualBundlePublicationIntents.currentRevisionId,
            currentCompiledArtifactId:
              ritualBundlePublicationIntents.currentCompiledArtifactId,
            parentVersion: ritualBundlePublicationIntents.parentVersion,
            contentSha256: ritualBundlePublicationIntents.contentSha256,
          })
          .from(ritualBundles)
          .innerJoin(ritualBundlePublicationIntents, completedIntent)
          .where(
            and(
              inArray(ritualBundles.ritualId, [...descriptors.keys()]),
              inArray(ritualBundlePublicationIntents.descriptorSha256, [
                ...new Set(descriptors.values()),
              ]),
              inArray(
                ritualBundlePublicationIntents.publicationPolicyId,
                policies,
              ),
            ),
          )
          .orderBy(...newestBundleFirst);
        // The reader takes the newest row for the ritual and its descriptor.
        const chosen = new Map<string, (typeof candidates)[number]>();
        for (const candidate of candidates)
          if (
            descriptors.get(candidate.ritualId) ===
              candidate.descriptorSha256 &&
            !chosen.has(candidate.ritualId)
          )
            chosen.set(candidate.ritualId, candidate);
        const listed = temple.filter((row) => {
          const digest = digests.get(row.id);
          const intent = chosen.get(row.id);
          return digest && intent && intentBindsSelection(intent, row, digest);
        });
        if (listed.length === 0) return [];
        // Counted only for listed rituals; a legacy archive is parsed here.
        const counted = await tx
          .select({
            id: rituals.id,
            artifactHallCount,
            archiveJson: legacyRitualCompiledArchives.contentJson,
          })
          .from(rituals)
          .leftJoin(ritualCompiledArtifacts, outputJoin)
          .leftJoin(legacyRitualCompiledArchives, archiveJoin)
          .where(
            and(
              inArray(
                rituals.id,
                listed.map((row) => row.id),
              ),
              liveRitual,
            ),
          );
        const hallCounts = new Map(
          counted.map((row) => [
            row.id,
            row.artifactHallCount !== null
              ? Number(row.artifactHallCount)
              : row.archiveJson !== null
                ? countHallRowsInJson(row.archiveJson)
                : 0,
          ]),
        );
        const names = new Map(
          (
            await tx
              .select({ id: temples.id, name: temples.name })
              .from(temples)
              .where(
                inArray(temples.id, [
                  ...new Set(listed.map((row) => row.templeId as string)),
                ]),
              )
          ).map((temple) => [temple.id, temple.name]),
        );
        return listed.map((row) => ({
          id: row.id,
          title: row.title,
          templeSlug: row.templeSlug,
          templeName: names.get(row.templeId as string) ?? row.templeSlug,
          updatedAt: row.updatedAt,
          hallCount: hallCounts.get(row.id) ?? 0,
        }));
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  };
}
