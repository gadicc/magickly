import "server-only";

import path from "node:path";
import { createExternalRitualImageCatalog } from "../files/externalRitualImageCatalog";
import { createGeneratedRitualImageCatalog } from "../files/generatedRitualImageCatalog";
import { readLegacyPublicR2StorageConfigs } from "../files/legacyPublicR2";
import type { LegacyRitualImageSource } from "../files/legacyRitualImageCatalog";
import { createLegacyRitualImageCatalog } from "../files/legacyRitualImageCatalog";
import { legacyStaticImageAliases } from "../files/legacyStaticImages";
import { createPrivateRitualImageCatalog } from "../files/privateRitualImageCatalog";
import type { RitualFileLocator } from "../files/ritualFileLocator";
import type { AuthorizedRitualFile } from "../files/ritualFileService";
import { RITUAL_PUBLICATION_STATIC_PATHS } from "../files/ritualPublicationStaticPaths";
import { createStaticRitualImageCatalog } from "../files/staticRitualImageCatalog";
import { isUuidV7 } from "../lib/ids";
import {
  type PreparedRitualBundle,
  type PreparedRitualBundleV2,
  PrepareRitualBundleError,
  prepareRitualBundle,
  prepareRitualBundleV2,
  type RitualBundleIdentity,
} from "./prepareRitualBundle";
import {
  inventoryRitualAssetJson,
  RITUAL_ASSET_INVENTORY_LIMITS,
  RITUAL_KNOWN_APP_ORIGINS,
} from "./ritualAssetInventory";
import { inventoryRitualAssetJsonV2 } from "./ritualAssetInventoryV2";
import { createRitualAssetPlan, type RitualAssetPlan } from "./ritualAssetPlan";
import { createRitualAssetPlanV2 } from "./ritualAssetPlanV2";
import {
  RITUAL_BUNDLE_MANIFEST_LIMITS,
  type RitualBundleManifestAnyV,
  type RitualBundleManifestV1,
  type RitualBundleManifestV2,
} from "./ritualBundleManifest";
import { bundleTextSha256 } from "./ritualBundlePublication";
import { deriveRitualPublicationIdentity } from "./ritualPublicationIdentity";
import { parseRitualRenderDescriptorAnyV } from "./ritualReadContractV2";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import type {
  RitualPublicationSelection,
  RitualPublicationSelectionV2,
} from "./sqlRitualPublicationSelection";

const KNOWN_APP_ORIGINS = RITUAL_KNOWN_APP_ORIGINS;
const STATIC_INVENTORY_PATHS = Object.freeze([
  ...RITUAL_PUBLICATION_STATIC_PATHS,
  ...Object.keys(legacyStaticImageAliases),
]);

interface RitualPublicationPlanDependencies {
  publicDirectory: string;
  environment: Readonly<Record<string, string | undefined>>;
  readAuthorizedPrivateFile(
    locator: RitualFileLocator,
  ): Promise<AuthorizedRitualFile | null>;
  loadLegacySources(
    sha256: readonly string[],
  ): Promise<LegacyRitualImageSource[]>;
}

type Selection = RitualPublicationSelection | RitualPublicationSelectionV2;
type Input<S extends Selection> = { selection: S; operationId: string };
interface Profile<S extends Selection, M extends RitualBundleManifestAnyV> {
  readonly plan: typeof createRitualAssetPlan;
  readonly prepare: (options: {
    ritualId: string;
    title: string;
    contentJson: string;
    descriptor: S["descriptor"];
    plan: RitualAssetPlan;
    identity: RitualBundleIdentity;
    signal: AbortSignal;
  }) => Promise<PreparedRitualBundle<M>>;
}
const PROFILE1 = Object.freeze({
  plan: createRitualAssetPlan,
  prepare: prepareRitualBundle,
} satisfies Profile<RitualPublicationSelection, RitualBundleManifestV1>);
const PROFILE2 = Object.freeze({
  plan: createRitualAssetPlanV2,
  prepare: prepareRitualBundleV2,
} satisfies Profile<RitualPublicationSelectionV2, RitualBundleManifestV2>);

/** Owned raw-profile preparation only; authority and current selection remain SQL-owned. */
export type RitualPublicationPlanBuilderV2 = (
  input: Input<RitualPublicationSelectionV2>,
  signal?: AbortSignal,
) => Promise<PreparedRitualBundleV2>;

const unique = (values: readonly string[]) => [...new Set(values)].sort();
/**
 * Builds owned v5/v3 evidence from the exact authorized selected rendering.
 * Catalogs are closed to reviewed static paths, protected SQL/R2 snapshots,
 * canonical private locators, the fixed external allowlist and local renderers.
 */
export function createRitualPublicationPlanBuilder(
  dependencies: RitualPublicationPlanDependencies,
): (
  input: Input<RitualPublicationSelection>,
  signal?: AbortSignal,
) => Promise<PreparedRitualBundle> {
  return core<RitualPublicationSelection, RitualBundleManifestV1>(
    dependencies,
    PROFILE1,
  );
}

/**
 * Own and preflight the exact unresolved selection before catalog acquisition.
 * Used by the publication runtime only for an authorized profile-2 selection.
 * Catalog cancellation/cleanup and cooperative deadlines retain their existing
 * contracts; this helper adds neither authentication nor a whole-operation timer.
 */
export function createRitualPublicationPlanBuilderV2(
  dependencies: RitualPublicationPlanDependencies,
): RitualPublicationPlanBuilderV2 {
  const build = core<RitualPublicationSelectionV2, RitualBundleManifestV2>(
    dependencies,
    PROFILE2,
  );
  return async function (input, signal = new AbortController().signal) {
    return build(ownSelectionV2(input, signal), signal);
  };
}

function fail(code: PrepareRitualBundleError["code"]): never {
  throw new PrepareRitualBundleError(code);
}
const canonicalId = (value: unknown) =>
  isUuidV7(value) && value === value.toLowerCase();
const bounded = (
  value: unknown,
  units: number,
  bytes: number,
): value is string =>
  typeof value === "string" &&
  value.length <= units &&
  value.isWellFormed() &&
  Buffer.byteLength(value) <= bytes;

function ownSelectionV2(
  input: Input<RitualPublicationSelectionV2>,
  signal: AbortSignal,
): Input<RitualPublicationSelectionV2> {
  if (signal.aborted) fail("ABORTED");
  let owned: RitualPublicationSelectionV2 & { operationId: string };
  try {
    const selected = input.selection;
    owned = {
      operationId: input.operationId,
      ritualId: selected.ritualId,
      title: selected.title,
      contentJson: selected.contentJson,
      currentRevisionId: selected.currentRevisionId,
      currentCompiledArtifactId: selected.currentCompiledArtifactId,
      version: selected.version,
      descriptor: selected.descriptor,
    } satisfies Record<
      keyof RitualPublicationSelectionV2 | "operationId",
      unknown
    >;
  } catch {
    fail("INVALID_INPUT");
  }
  // Descriptor precedence and data-only copying match the fixed preparer2 boundary.
  const descriptor = parseRitualRenderDescriptorAnyV(owned.descriptor);
  if (!descriptor || descriptor.outputFormatVersion !== "2") fail("INCOMPLETE");
  if (
    !canonicalId(owned.ritualId) ||
    !canonicalId(owned.currentRevisionId) ||
    !canonicalId(owned.currentCompiledArtifactId) ||
    !canonicalId(owned.operationId) ||
    !Number.isSafeInteger(owned.version) ||
    owned.version < 0 ||
    Object.is(owned.version, -0)
  )
    fail("INVALID_INPUT");
  if (
    !bounded(
      owned.title,
      RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes,
      RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes,
    ) ||
    !bounded(
      owned.contentJson,
      RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes,
      Math.min(
        RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes,
        RITUAL_BUNDLE_MANIFEST_LIMITS.renderedBytes,
      ),
    )
  )
    fail("INVALID_INPUT");
  const contentSha256 = bundleTextSha256(owned.contentJson);
  if (contentSha256 !== descriptor.contentSha256) fail("SNAPSHOT_MISMATCH");
  let expected: ReturnType<typeof createRitualRenderDescriptorV2>;
  try {
    expected = createRitualRenderDescriptorV2(
      {
        id: owned.ritualId,
        currentRevisionId: owned.currentRevisionId,
        currentCompiledArtifactId: owned.currentCompiledArtifactId,
        version: owned.version,
      },
      { contentSha256 },
    );
  } catch {
    fail("INVALID_INPUT");
  }
  if (
    descriptor.descriptorSha256 !== expected.descriptorSha256 ||
    descriptor.contentSha256 !== expected.contentSha256 ||
    descriptor.outputFormat !== expected.outputFormat ||
    descriptor.outputFormatVersion !== expected.outputFormatVersion
  )
    fail("SNAPSHOT_MISMATCH");
  let inventory: ReturnType<typeof inventoryRitualAssetJsonV2>;
  try {
    inventory = inventoryRitualAssetJsonV2(owned.contentJson, {
      knownAppOrigins: KNOWN_APP_ORIGINS,
      staticPaths: STATIC_INVENTORY_PATHS,
    });
  } catch {
    fail("INVALID_INPUT");
  }
  if (
    inventory.issues.some(
      (issue) => issue.code === "unsupported-reader-profile",
    )
  )
    fail("INVALID_INPUT");
  if (inventory.issues.length || inventory.enumerationComplete !== true)
    fail("INCOMPLETE");
  if (signal.aborted) fail("ABORTED");
  const { operationId, ...selected } = owned;
  return Object.freeze({
    operationId,
    selection: Object.freeze({
      ...selected,
      descriptor: Object.freeze(descriptor),
    }),
  });
}

// Preserve V1's original input/dependency reads and acquisition/teardown order.
function core<S extends Selection, M extends RitualBundleManifestAnyV>(
  dependencies: RitualPublicationPlanDependencies,
  profile: Profile<S, M>,
) {
  if (
    !path.isAbsolute(dependencies.publicDirectory) ||
    path.resolve(dependencies.publicDirectory) !== dependencies.publicDirectory
  )
    throw new TypeError("Invalid ritual publication public directory");
  return async function build(
    input: Input<S>,
    signal = new AbortController().signal,
  ): Promise<PreparedRitualBundle<M>> {
    const inventory = inventoryRitualAssetJson(input.selection.contentJson, {
      knownAppOrigins: KNOWN_APP_ORIGINS,
      staticPaths: STATIC_INVENTORY_PATHS,
    });
    const occurrences = inventory.occurrences;
    const staticPaths = unique(
      occurrences.flatMap((item) => {
        if (item.reference.kind !== "local-static") return [];
        const pathname = item.reference.pathname;
        return [
          legacyStaticImageAliases[
            pathname as keyof typeof legacyStaticImageAliases
          ] ?? pathname,
        ];
      }),
    );
    const privateReferences = unique(
      occurrences.flatMap((item) =>
        item.reference.kind === "private-ritual-file"
          ? [item.networkReference]
          : [],
      ),
    );
    const externalReferences = unique(
      occurrences.flatMap((item) =>
        item.reference.kind === "external" ? [item.networkReference] : [],
      ),
    );
    const generatedReferences = unique(
      occurrences.flatMap((item) =>
        item.reference.kind === "generated-tree-of-life"
          ? [item.networkReference]
          : [],
      ),
    );
    const legacyDigests = unique(
      occurrences.flatMap((item) =>
        item.reference.kind === "legacy-file2" ? [item.reference.sha256] : [],
      ),
    );
    const catalogs: { dispose(): void }[] = [];
    let plan: RitualAssetPlan | undefined;
    try {
      const staticCatalog = await createStaticRitualImageCatalog({
        publicDirectory: dependencies.publicDirectory,
        paths: staticPaths,
        signal,
      });
      catalogs.push(staticCatalog);
      const privateCatalog = privateReferences.length
        ? await createPrivateRitualImageCatalog({
            references: privateReferences,
            readAuthorized: dependencies.readAuthorizedPrivateFile,
            signal,
          })
        : undefined;
      if (privateCatalog) catalogs.push(privateCatalog);
      const externalCatalog = externalReferences.length
        ? await createExternalRitualImageCatalog({
            references: externalReferences,
            signal,
          })
        : undefined;
      if (externalCatalog) catalogs.push(externalCatalog);
      const generatedCatalog = generatedReferences.length
        ? await createGeneratedRitualImageCatalog({
            references: generatedReferences,
            knownAppOrigins: KNOWN_APP_ORIGINS,
            signal,
          })
        : undefined;
      if (generatedCatalog) catalogs.push(generatedCatalog);
      const legacySources = legacyDigests.length
        ? await dependencies.loadLegacySources(legacyDigests)
        : [];
      const legacyCatalog = legacySources.length
        ? await createLegacyRitualImageCatalog({
            storage: readLegacyPublicR2StorageConfigs(dependencies.environment),
            sources: legacySources,
            signal,
          })
        : undefined;
      if (legacyCatalog) catalogs.push(legacyCatalog);
      plan = await profile.plan(input.selection.contentJson, {
        contentSha256: input.selection.descriptor.contentSha256,
        knownAppOrigins: KNOWN_APP_ORIGINS,
        staticCatalog,
        ...(privateCatalog ? { privateCatalog } : {}),
        ...(externalCatalog ? { externalCatalog } : {}),
        ...(generatedCatalog ? { generatedCatalog } : {}),
        ...(legacyCatalog ? { legacyCatalog } : {}),
        signal,
      });
      return await profile.prepare({
        ritualId: input.selection.ritualId,
        title: input.selection.title,
        contentJson: input.selection.contentJson,
        descriptor: input.selection.descriptor,
        plan,
        identity: deriveRitualPublicationIdentity(
          input.operationId,
          plan.metadata.assets.length,
        ),
        signal,
      });
    } finally {
      plan?.dispose();
      for (const catalog of catalogs.reverse()) catalog.dispose();
    }
  };
}
