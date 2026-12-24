import "server-only";
import { createHash } from "node:crypto";
import { createUuidV7, isUuidV7 } from "../lib/ids";
import type { RitualRenderDescriptorV1 } from "./permissionContract";
import type { RitualAssetPlan } from "./ritualAssetPlan";
import type { RitualAssetPlanMetadata } from "./ritualAssetPlanTypes";
import {
  type ExpectedRitualBundleManifest,
  parseRitualBundleManifest,
  RITUAL_BUNDLE_MANIFEST_LIMITS,
  type RitualBundleManifestV1,
  type RitualBundleManifestV2,
} from "./ritualBundleManifest";
import { parseRitualBundleManifestV2 } from "./ritualBundleManifestV2";
import {
  parseRitualRenderDescriptorAnyV,
  type RitualRenderDescriptorAnyV,
  type RitualRenderDescriptorV2,
} from "./ritualReadContractV2";

const TIMEOUT_MS = 30_000;
const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const id = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();
const digest = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Persist these identities before provider writes; retries must reuse them. */
export interface RitualBundleIdentity {
  bundleId: string;
  /** Corresponds to the immutable plan's asset order. */
  assetKeys: readonly string[];
}

/**
 * Owned server preparation, never proof of publication, permission or download
 * readiness. The private plan includes provenance that must stay out of delivery.
 */
export interface PreparedRitualBundle<
  M extends
    | RitualBundleManifestV1
    | RitualBundleManifestV2 = RitualBundleManifestV1,
> {
  readonly kind: "prepared";
  readonly manifest: M;
  readonly manifestJson: string;
  readonly manifestSha256: string;
  readonly plan: RitualAssetPlanMetadata;
  copyBytes(assetKey: string): Uint8Array | null;
  dispose(): void;
}
export type PreparedRitualBundleV2 =
  PreparedRitualBundle<RitualBundleManifestV2>;

type PrepareOptions<D extends RitualRenderDescriptorAnyV> = {
  ritualId: string;
  descriptor: D;
  title: string;
  contentJson: string;
  plan: RitualAssetPlan;
  identity?: RitualBundleIdentity;
  signal?: AbortSignal;
  timeoutMs?: number;
};
type Binding<D> = Omit<ExpectedRitualBundleManifest, "descriptor"> & {
  descriptor: D;
};
const PROFILE1 = Object.freeze({
  version: 1 as const,
  parse: parseRitualBundleManifest,
});
const PROFILE2 = Object.freeze({
  version: 2 as const,
  parse: parseRitualBundleManifestV2,
});

/** Safe preparation failures contain no protected text, references or byte content. */
export class PrepareRitualBundleError extends Error {
  constructor(
    readonly code:
      | "INVALID_INPUT"
      | "INCOMPLETE"
      | "SNAPSHOT_MISMATCH"
      | "ABORTED"
      | "TIMEOUT",
  ) {
    super(code);
    this.name = "PrepareRitualBundleError";
  }
}
function fail(code: PrepareRitualBundleError["code"]): never {
  throw new PrepareRitualBundleError(code);
}

/**
 * Bind a trusted owned image plan to the exact selected-render descriptor and
 * recheck all copied bytes. The caller selects content in an authorized SQL
 * snapshot; this helper neither authenticates nor invents a grant. A publisher
 * must recheck that selection and current access after durable object writes.
 *
 * Omit identity only for a new preparation. Capture its IDs before starting
 * durable work; an uncertain publication must not allocate a replacement bundle.
 * The deadline is cooperative and does not interrupt synchronous hashing.
 */
export async function prepareRitualBundle(
  options: PrepareOptions<RitualRenderDescriptorV1>,
): Promise<PreparedRitualBundle> {
  return prepareCore(options, PROFILE1);
}

/**
 * Preserve unresolved profile-2 bytes. Only the fixed manifest parser validates
 * reader grammar and image coverage; a planner wrapper is not such proof.
 * Strict descriptor copying also fixes key order for identical retry inputs.
 * The named low-level publisher 2 accepts this evidence after its SQL policy and
 * selection checks. Production orchestration remains gated.
 */
export async function prepareRitualBundleV2(
  options: PrepareOptions<RitualRenderDescriptorV2>,
): Promise<PreparedRitualBundleV2> {
  try {
    // Preserve inherited options without reading any accessor twice.
    const owned = {
      ritualId: options.ritualId,
      descriptor: options.descriptor,
      title: options.title,
      contentJson: options.contentJson,
      plan: options.plan,
      identity: options.identity,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    } satisfies Record<keyof PrepareOptions<RitualRenderDescriptorV2>, unknown>;
    const descriptor = parseRitualRenderDescriptorAnyV(owned.descriptor);
    if (descriptor?.outputFormatVersion !== "2") fail("INCOMPLETE");
    return prepareCore({ ...owned, descriptor }, PROFILE2);
  } catch (error) {
    if (error instanceof PrepareRitualBundleError) throw error;
    fail("INVALID_INPUT");
  }
}

async function prepareCore<
  D extends RitualRenderDescriptorAnyV,
  M extends (RitualBundleManifestV1 | RitualBundleManifestV2) & {
    descriptor: D;
  },
>(
  options: PrepareOptions<D>,
  profile: {
    readonly version: NoInfer<M["version"]>;
    readonly parse: (raw: unknown, expected: Binding<D>) => Promise<M | null>;
  },
): Promise<PreparedRitualBundle<M>> {
  const captured = new Map<string, Uint8Array>();
  const dispose = () => {
    for (const bytes of captured.values()) bytes.fill(0);
    captured.clear();
  };
  try {
    const started = performance.now();
    const { version, parse } = profile;
    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
    const signal = options.signal;
    const { ritualId, title, contentJson } = options;
    const check = () => {
      if (signal?.aborted) fail("ABORTED");
      if (performance.now() - started >= timeoutMs) fail("TIMEOUT");
    };
    if (
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > TIMEOUT_MS ||
      !id(ritualId) ||
      typeof title !== "string" ||
      !title.isWellFormed() ||
      Buffer.byteLength(title) > RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes ||
      typeof contentJson !== "string" ||
      !contentJson.isWellFormed() ||
      Buffer.byteLength(contentJson) >
        RITUAL_BUNDLE_MANIFEST_LIMITS.renderedBytes
    )
      fail("INVALID_INPUT");
    check();
    // Nothing supplied by the caller may change across an await, including nested
    // provenance and explicitly reserved UUIDs. Do not freeze the caller's objects.
    const descriptor = structuredClone(options.descriptor);
    const sourcePlan = options.plan;
    const plan = structuredClone(sourcePlan.metadata);
    if (
      plan.profile !== "magickli-ritual-asset-plan-v5" ||
      plan.inventoryProfile !== "magickli-jrt-assets-v3" ||
      !digest(plan.sha256) ||
      !digest(plan.validationSha256) ||
      !Array.isArray(plan.assets) ||
      plan.assets.length > RITUAL_BUNDLE_MANIFEST_LIMITS.assets ||
      !Array.isArray(plan.occurrences) ||
      plan.occurrences.length > RITUAL_BUNDLE_MANIFEST_LIMITS.occurrences ||
      !Array.isArray(plan.issues)
    )
      fail("INVALID_INPUT");
    if (plan.resolutionComplete !== true || plan.issues.length)
      fail("INCOMPLETE");
    const { sha256: planSha256, ...planIdentity } = plan;
    if (
      hash(JSON.stringify(planIdentity)) !== planSha256 ||
      hash(contentJson) !== plan.contentSha256 ||
      descriptor?.contentSha256 !== plan.contentSha256
    )
      fail("SNAPSHOT_MISMATCH");
    const identity = options.identity
      ? structuredClone(options.identity)
      : {
          bundleId: createUuidV7(),
          assetKeys: plan.assets.map(() => createUuidV7()),
        };
    if (
      !id(identity.bundleId) ||
      !Array.isArray(identity.assetKeys) ||
      identity.assetKeys.length !== plan.assets.length ||
      Array.from(identity.assetKeys).some((key) => !id(key)) ||
      new Set([identity.bundleId, ...identity.assetKeys]).size !==
        plan.assets.length + 1
    )
      fail("INVALID_INPUT");
    const manifestInput = {
      version,
      bundleId: identity.bundleId,
      ritualId,
      descriptor,
      title,
      renderedJson: contentJson,
      assets: plan.assets.map((asset, index) => ({
        key: identity.assetKeys[index],
        reference: asset.networkReference,
        sha256: asset.sha256,
        mime: asset.mime,
        bytes: asset.bytes,
        purpose: "read",
      })),
      occurrences: plan.occurrences.map((item) => {
        if (
          item.assetIndex === null ||
          !Number.isSafeInteger(item.assetIndex) ||
          item.assetIndex < 0 ||
          item.assetIndex >= plan.assets.length
        )
          fail("INCOMPLETE");
        return {
          path: item.path,
          src: item.src,
          displayFragment: item.displayFragment,
          assetKey: identity.assetKeys[item.assetIndex],
        };
      }),
    } satisfies Omit<RitualBundleManifestV1, "version" | "descriptor"> & {
      version: 1 | 2;
      descriptor: D;
    };
    const manifestJson = JSON.stringify(manifestInput);
    if (
      Buffer.byteLength(manifestJson) >
      RITUAL_BUNDLE_MANIFEST_LIMITS.manifestBytes
    )
      fail("INVALID_INPUT");
    const manifestSha256 = hash(manifestJson);
    const manifest = await parse(manifestJson, {
      manifestSha256,
      bundleId: identity.bundleId,
      ritualId,
      descriptor,
    });
    check();
    if (!manifest || manifest.version !== version) fail("INCOMPLETE");
    // The parser already bounds the complete declared batch before any copy.
    for (let index = 0; index < manifest.assets.length; index++) {
      check();
      const asset = manifest.assets[index];
      let bytes: Uint8Array | undefined;
      try {
        let copied: Uint8Array | null;
        try {
          copied = sourcePlan.copyBytes(index);
        } catch {
          fail("INCOMPLETE");
        }
        if (!(copied instanceof Uint8Array)) fail("INCOMPLETE");
        bytes = copied;
        if (bytes.length !== asset.bytes || hash(bytes) !== asset.sha256)
          fail("SNAPSHOT_MISMATCH");
        check();
        captured.set(asset.key, bytes);
        bytes = undefined;
      } finally {
        bytes?.fill(0);
      }
    }
    check();
    return Object.freeze({
      kind: "prepared" as const,
      manifest: freeze(manifest),
      manifestJson,
      manifestSha256,
      plan: freeze(plan),
      copyBytes(assetKey: string) {
        const bytes = captured.get(assetKey);
        return bytes ? Uint8Array.from(bytes) : null;
      },
      dispose,
    });
  } catch (error) {
    dispose();
    if (error instanceof PrepareRitualBundleError) throw error;
    fail("INVALID_INPUT");
  }
}
