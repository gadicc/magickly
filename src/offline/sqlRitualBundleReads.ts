import "server-only";
import { and, asc, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import { rituals } from "../db/schema/rituals";
import { getRitualAccess } from "../doc/access";
import {
  liveRitual,
  loadSqlRitualPrincipal,
  type SqlRitualParentRow,
  type SqlRitualSelectDatabase,
  sqlRitualParentFields,
  sqlRitualPolicy,
} from "../doc/sqlPolicy";
import { selectSqlReadRenderIdentity } from "../doc/sqlReadRendered";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import { selectSqlRenderedRitual } from "../doc/sqlRendered";
import { selectSqlRenderedRitualV2 } from "../doc/sqlRenderedV2";
import { isUuidV7 } from "../lib/ids";
import type { RitualRenderDescriptorV1 } from "./permissionContract";
import {
  type RitualBundleAssetMime,
  type RitualBundleManifestAnyV,
  type RitualBundleManifestV1,
  type RitualBundleManifestV2,
} from "./ritualBundleManifest";
import { isRitualBundlePublicationPolicyId } from "./ritualBundlePublication";
import {
  decodeRitualBundleRecords,
  decodeRitualBundleRecordsV2,
} from "./ritualBundleRecords";
import type {
  RitualRenderDescriptorAnyV,
  RitualRenderDescriptorV2,
} from "./ritualReadContractV2";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";

/** Canonical expected identity is a binding, never session verification. */
export interface RitualBundleReadRequest {
  expectedActorId: string;
  ritualId: string;
  bundleId?: string;
}
export interface RitualBundleAssetReadRequest extends RitualBundleReadRequest {
  bundleId: string;
  assetKey: string;
}

/** Authorized completed manifest only; private plan/storage evidence is excluded. */
export interface SqlRitualBundleManifest {
  manifestJson: string;
  manifestSha256: string;
  manifest: RitualBundleManifestV1;
}

/**
 * Server-only snapshot for a later bounded object read. This is not a browser
 * capability or lease. Reauthorize after provider I/O and compare this complete
 * binding before exposing bytes; a former successful lookup grants no future read.
 */
export interface SqlRitualBundleAsset {
  expectedActorId: string;
  /** Immutable object provenance, needed by the private storage verifier. */
  operationId: string;
  ritualId: string;
  bundleId: string;
  assetKey: string;
  manifestSha256: string;
  descriptor: RitualRenderDescriptorV1;
  publicationPolicyId: string;
  sha256: string;
  mime: RitualBundleAssetMime;
  byteSize: number;
  location: { provider: string; bucket: string; objectKey: string };
  receiptSha256: string;
}

/** Strict profile-2 manifest projection; private evidence remains excluded. */
export interface SqlRitualBundleManifestV2 {
  manifestJson: string;
  manifestSha256: string;
  manifest: RitualBundleManifestV2;
}

/** Complete server-only profile-2 lookup, requiring fresh authorization after I/O. */
export interface SqlRitualBundleAssetV2
  extends Omit<SqlRitualBundleAsset, "descriptor"> {
  descriptor: RitualRenderDescriptorV2;
}

/** Complete strict-reader lookup of either profile; never a future access grant. */
export type SqlRitualBundleAssetAnyV =
  | SqlRitualBundleAsset
  | SqlRitualBundleAssetV2;

/** Fixed-profile SQL reader only; it grants no future object or offline access. */
export interface SqlRitualBundleReaderV2 {
  getManifest(
    input: RitualBundleReadRequest,
  ): Promise<SqlRitualBundleManifestV2 | null>;
  getAsset(
    input: RitualBundleAssetReadRequest,
  ): Promise<SqlRitualBundleAssetV2 | null>;
}

/** Completed manifest from either installed profile; no private storage evidence. */
export interface SqlRitualSupportedBundleManifest {
  manifestJson: string;
  manifestSha256: string;
  manifest: RitualBundleManifestAnyV;
}

/** Current authorized selection only; a later object read must reauthorize. */
export interface SqlRitualSupportedBundleReader {
  getManifest(
    input: RitualBundleReadRequest,
  ): Promise<SqlRitualSupportedBundleManifest | null>;
  getAsset(
    input: RitualBundleAssetReadRequest,
  ): Promise<SqlRitualBundleAssetAnyV | null>;
}

type ManifestProjection<M> = {
  manifestJson: string;
  manifestSha256: string;
  manifest: M;
};
type AssetProjection<D> = Omit<SqlRitualBundleAsset, "descriptor"> & {
  descriptor: D;
};
interface ReaderProjection<D, M> {
  getManifest(
    input: RitualBundleReadRequest,
  ): Promise<ManifestProjection<M> | null>;
  getAsset(
    input: RitualBundleAssetReadRequest,
  ): Promise<AssetProjection<D> | null>;
}
type Selected = NonNullable<
  Awaited<ReturnType<typeof selectSqlRenderedRitual>>
>;
interface ReaderProfile<D, M> {
  select: typeof selectSqlRenderedRitual;
  describe(parent: SqlRitualParentRow, selected: Selected): D;
  decode(
    ...args: Parameters<typeof decodeRitualBundleRecords>
  ): Promise<{ manifest: M } | null>;
}
type ReaderResolver<D, M> = (
  tx: SqlRitualSelectDatabase,
  parent: SqlRitualParentRow,
) => Promise<{ selected: Selected; profile: ReaderProfile<D, M> } | null>;

function fixedProfile<D, M>(
  profile: ReaderProfile<D, M>,
): ReaderResolver<D, M> {
  return async (tx: SqlRitualSelectDatabase, parent: SqlRitualParentRow) => {
    const selected = await profile.select(tx, parent);
    return selected ? { selected, profile } : null;
  };
}

const PROFILE1 = Object.freeze({
  select: selectSqlRenderedRitual,
  describe: createRitualRenderDescriptor,
  decode: decodeRitualBundleRecords,
});
const PROFILE2 = Object.freeze({
  select: selectSqlRenderedRitualV2,
  describe(parent: SqlRitualParentRow, selected: Selected) {
    const { id, currentRevisionId, currentCompiledArtifactId, version } =
      parent;
    // Successful selection implies both pointers; this only narrows the type.
    if (currentRevisionId === null || currentCompiledArtifactId === null)
      throw new TypeError("Invalid selected profile-2 parent");
    return createRitualRenderDescriptorV2(
      { id, currentRevisionId, currentCompiledArtifactId, version },
      selected,
    );
  },
  decode: decodeRitualBundleRecordsV2,
});

async function supportedProfile(
  tx: SqlRitualSelectDatabase,
  parent: SqlRitualParentRow,
): ReturnType<
  ReaderResolver<RitualRenderDescriptorAnyV, RitualBundleManifestAnyV>
> {
  const identity = await selectSqlReadRenderIdentity(tx, parent);
  if (!identity) return null;
  // Identity only routes; the fixed selectors enforce their output predicates.
  // Both queries run after READ inside the same read-only RR snapshot.
  let profile: ReaderProfile<
    RitualRenderDescriptorAnyV,
    RitualBundleManifestAnyV
  >;
  switch (identity.outputFormatVersion) {
    case "1":
      profile = PROFILE1;
      break;
    case "2":
      profile = PROFILE2;
      break;
  }
  const selected = await profile.select(tx, parent);
  return selected ? { selected, profile } : null;
}

const canonicalId = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();

function request(
  value: unknown,
  asset: boolean,
): RitualBundleAssetReadRequest | RitualBundleReadRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const allowed = asset
    ? ["expectedActorId", "ritualId", "bundleId", "assetKey"]
    : ["expectedActorId", "ritualId", "bundleId"];
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !allowed.includes(key)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) return null;
  }
  const row = value as Record<string, unknown>;
  if (
    !canonicalId(row.expectedActorId) ||
    !canonicalId(row.ritualId) ||
    (row.bundleId !== undefined && !canonicalId(row.bundleId)) ||
    (asset && (!canonicalId(row.bundleId) || !canonicalId(row.assetKey)))
  )
    return null;
  return {
    expectedActorId: row.expectedActorId,
    ritualId: row.ritualId,
    ...(row.bundleId === undefined ? {} : { bundleId: row.bundleId }),
    ...(asset ? { assetKey: row.assetKey as string } : {}),
  };
}

// JSON text projection avoids PGlite's bare-text leading-BOM decoding quirk.
const assetFields = {
  ...getTableColumns(ritualBundleAssets),
  reference: sql<string>`to_json(${ritualBundleAssets.reference})`,
  storageProvider: sql<string>`to_json(${ritualBundleAssets.storageProvider})`,
  bucket: sql<string>`to_json(${ritualBundleAssets.bucket})`,
  objectKey: sql<string>`to_json(${ritualBundleAssets.objectKey})`,
};

/** A delivery marker joined to the completed intent it was published from. */
export const completedIntent = and(
  eq(ritualBundlePublicationIntents.operationId, ritualBundles.operationId),
  eq(ritualBundlePublicationIntents.bundleId, ritualBundles.bundleId),
  eq(ritualBundlePublicationIntents.ritualId, ritualBundles.ritualId),
  eq(
    ritualBundlePublicationIntents.currentRevisionId,
    ritualBundles.currentRevisionId,
  ),
);

/** The order the reader picks a ritual's publication in: newest first. */
export const newestBundleFirst = [
  desc(ritualBundles.publishedAt),
  desc(ritualBundles.bundleId),
];

/** Whether a publication intent was made for exactly this current selection. */
export function intentBindsSelection(
  intent: Pick<
    typeof ritualBundlePublicationIntents.$inferSelect,
    | "currentRevisionId"
    | "currentCompiledArtifactId"
    | "parentVersion"
    | "contentSha256"
  >,
  parent: Pick<
    SqlRitualParentRow,
    "currentRevisionId" | "currentCompiledArtifactId" | "version"
  >,
  selected: { contentSha256: string },
) {
  return (
    intent.currentRevisionId === parent.currentRevisionId &&
    intent.currentCompiledArtifactId === parent.currentCompiledArtifactId &&
    intent.parentVersion === parent.version &&
    intent.contentSha256 === selected.contentSha256
  );
}

/**
 * Fixed profile-1 current-access reader. Every call verifies the signed-in canonical
 * actor, then reloads identity, policy, selected output and completed publication
 * in one read-only repeatable-read snapshot. Later revocation affects the next
 * call. All denied/missing/stale/corrupt/operational failures return null; this
 * result is never an authoritative offline revocation response.
 *
 * An omitted bundle selects the newest accepted-policy publication for the exact
 * current selection. A corrupt chosen publication fails closed without silently
 * falling back to an older snapshot. Pending reservations are never readable.
 */
export function createSqlRitualBundleReader(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { acceptedPublicationPolicyIds: readonly string[] },
): {
  getManifest(
    input: RitualBundleReadRequest,
  ): Promise<SqlRitualBundleManifest | null>;
  getAsset(
    input: RitualBundleAssetReadRequest,
  ): Promise<SqlRitualBundleAsset | null>;
} {
  return readerCore<RitualRenderDescriptorV1, RitualBundleManifestV1>(
    db,
    getVerifiedActorId,
    options,
    fixedProfile(PROFILE1),
  );
}

/**
 * Unused strict profile-2 completed-bundle reader. No archive fallback, provider
 * read, runtime composition or permission-policy change is introduced here.
 */
export function createSqlRitualBundleReaderV2(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { acceptedPublicationPolicyIds: readonly string[] },
): SqlRitualBundleReaderV2 {
  return readerCore<RitualRenderDescriptorV2, RitualBundleManifestV2>(
    db,
    getVerifiedActorId,
    options,
    fixedProfile(PROFILE2),
  );
}

/**
 * Reader for the two installed output profiles. Route the current identity
 * inside the authorized SQL snapshot; never retry another profile or publication.
 */
export function createSqlRitualSupportedBundleReader(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { acceptedPublicationPolicyIds: readonly string[] },
): SqlRitualSupportedBundleReader {
  const reader = readerCore<
    RitualRenderDescriptorAnyV,
    RitualBundleManifestAnyV
  >(db, getVerifiedActorId, options, supportedProfile);
  return {
    getManifest: reader.getManifest,
    async getAsset(input: RitualBundleAssetReadRequest) {
      const asset = await reader.getAsset(input);
      if (!asset) return null;
      // Reproject the nested discriminant into a complete outer union member.
      const { descriptor } = asset;
      return descriptor.outputFormatVersion === "1"
        ? { ...asset, descriptor }
        : { ...asset, descriptor };
    },
  };
}

function readerCore<
  D extends RitualRenderDescriptorAnyV,
  M extends RitualBundleManifestAnyV & { descriptor: D },
>(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { acceptedPublicationPolicyIds: readonly string[] },
  resolve: ReaderResolver<D, M>,
): ReaderProjection<D, M> {
  if (
    !Array.isArray(options.acceptedPublicationPolicyIds) ||
    options.acceptedPublicationPolicyIds.length > 32 ||
    Array.from(options.acceptedPublicationPolicyIds).some(
      (value) => !isRitualBundlePublicationPolicyId(value),
    )
  )
    throw new RangeError("Invalid ritual bundle publication policy");
  const policies = [...new Set(options.acceptedPublicationPolicyIds)];

  async function read(input: unknown, asset: boolean) {
    try {
      const bound = request(input, asset);
      if (!bound || policies.length === 0) return null;
      const actorId = await getVerifiedActorId();
      if (!canonicalId(actorId) || actorId !== bound.expectedActorId)
        return null;
      return await db.transaction(
        async (tx) => {
          const principal = await loadSqlRitualPrincipal(tx, actorId);
          if (!principal) return null;
          const [parent] = await tx
            .select({
              ...sqlRitualParentFields,
              title: sql<string>`to_json(${rituals.title})`,
            })
            .from(rituals)
            .where(and(eq(rituals.id, bound.ritualId), liveRitual));
          if (
            !parent ||
            !getRitualAccess(sqlRitualPolicy(parent), principal).read
          )
            return null;
          const selection = await resolve(tx, parent);
          if (!selection) return null;
          const { selected, profile } = selection;
          const descriptor = profile.describe(parent, selected);
          const [candidate] = await tx
            .select({
              marker: ritualBundles,
              intent: ritualBundlePublicationIntents,
            })
            .from(ritualBundles)
            .innerJoin(ritualBundlePublicationIntents, completedIntent)
            .where(
              and(
                eq(ritualBundles.ritualId, bound.ritualId),
                eq(
                  ritualBundlePublicationIntents.descriptorSha256,
                  descriptor.descriptorSha256,
                ),
                inArray(
                  ritualBundlePublicationIntents.publicationPolicyId,
                  policies,
                ),
                bound.bundleId === undefined
                  ? undefined
                  : eq(ritualBundles.bundleId, bound.bundleId),
              ),
            )
            .orderBy(...newestBundleFirst)
            .limit(1);
          if (!candidate) return null;
          const { marker, intent } = candidate;
          if (!intentBindsSelection(intent, parent, selected)) return null;
          const rows = await tx
            .select(assetFields)
            .from(ritualBundleAssets)
            .where(
              and(
                eq(ritualBundleAssets.operationId, intent.operationId),
                eq(ritualBundleAssets.bundleId, marker.bundleId),
                eq(ritualBundleAssets.ritualId, parent.id),
              ),
            )
            .orderBy(asc(ritualBundleAssets.assetIndex));
          const decoded = await profile.decode(intent, rows, marker);
          if (
            !decoded ||
            decoded.manifest.title !== parent.title ||
            decoded.manifest.renderedJson !== selected.contentJson
          )
            return null;
          return {
            bound,
            intent,
            descriptor,
            manifest: decoded.manifest,
            rows,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    } catch {
      return null;
    }
  }

  return {
    async getManifest(
      input: RitualBundleReadRequest,
    ): Promise<ManifestProjection<M> | null> {
      const found = await read(input, false);
      return found
        ? {
            manifestJson: found.intent.manifestJson,
            manifestSha256: found.intent.manifestSha256,
            manifest: found.manifest,
          }
        : null;
    },
    async getAsset(
      input: RitualBundleAssetReadRequest,
    ): Promise<AssetProjection<D> | null> {
      const found = await read(input, true);
      if (!found || !("assetKey" in found.bound)) return null;
      const assetKey = found.bound.assetKey;
      const row = found.rows.find((value) => value.key === assetKey);
      const entry = found.manifest.assets.find(
        (value) => value.key === assetKey,
      );
      if (!row || !entry || row.receiptSha256 === null) return null;
      return {
        expectedActorId: found.bound.expectedActorId,
        operationId: found.intent.operationId,
        ritualId: found.bound.ritualId,
        bundleId: found.manifest.bundleId,
        assetKey: row.key,
        manifestSha256: found.intent.manifestSha256,
        descriptor: { ...found.descriptor },
        publicationPolicyId: found.intent.publicationPolicyId,
        sha256: row.sha256,
        mime: entry.mime,
        byteSize: row.byteSize,
        location: {
          provider: row.storageProvider,
          bucket: row.bucket,
          objectKey: row.objectKey,
        },
        receiptSha256: row.receiptSha256,
      };
    },
  };
}
