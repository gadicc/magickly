import "server-only";
import { readRitualReaderV2 } from "../doc/ritualReaderV2";
import { RITUAL_ASSET_INVENTORY_LIMITS } from "./ritualAssetInventory";
import {
  createRitualAssetPlan,
  type RitualAssetPlan,
  RitualAssetPlanError,
} from "./ritualAssetPlan";

type PlanOptions = Parameters<typeof createRitualAssetPlan>[1];

/**
 * Fail fast before catalog/image work, using the exact unresolved raw bytes.
 * This does not brand a plan: preparation must still parse its fixed manifest.
 * Bounded reader work is outside the delegate's cooperative image-plan deadline.
 */
export async function createRitualAssetPlanV2(
  contentJson: string,
  options: PlanOptions,
): Promise<RitualAssetPlan> {
  let owned: PlanOptions;
  try {
    // Named reads retain inherited fields and observe each getter only once.
    owned = {
      contentSha256: options.contentSha256,
      knownAppOrigins: options.knownAppOrigins,
      staticCatalog: options.staticCatalog,
      legacyCatalog: options.legacyCatalog,
      privateCatalog: options.privateCatalog,
      externalCatalog: options.externalCatalog,
      generatedCatalog: options.generatedCatalog,
      signal: options.signal,
      limits: options.limits,
    } satisfies Record<keyof PlanOptions, unknown>;
  } catch {
    throw new RitualAssetPlanError("INVALID_INPUT");
  }
  if (owned.signal?.aborted) throw new RitualAssetPlanError("ABORTED");
  if (
    typeof contentJson !== "string" ||
    contentJson.length > RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes
  )
    throw new RitualAssetPlanError("INVALID_INPUT");
  let valid = false;
  try {
    valid = readRitualReaderV2(contentJson) !== null;
  } catch {
    // Unexpected parser faults must not expose source text or implementation errors.
  }
  if (!valid) throw new RitualAssetPlanError("INVALID_INPUT");
  // No await before delegation: the old planner snapshots catalogs in this tick.
  return createRitualAssetPlan(contentJson, owned);
}
