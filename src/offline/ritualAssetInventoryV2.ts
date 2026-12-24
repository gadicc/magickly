import { readRitualReaderV2 } from "../doc/ritualReaderV2";
import {
  inventoryRitualAssetJson,
  RITUAL_ASSET_INVENTORY_PROFILE,
  type RitualAssetInventory,
  type RitualAssetInventoryOptions,
} from "./ritualAssetInventory";

/**
 * Validate every interpreted profile-2 participant/message branch before the
 * unchanged asset walk. Both passes see the exact same unresolved bytes: local
 * personalization must never move the manifest's original image paths.
 * Opaque legacy/hall data retains its existing rendering/inventory contract.
 */
export function inventoryRitualAssetJsonV2(
  contentJson: unknown,
  options: RitualAssetInventoryOptions,
): RitualAssetInventory {
  if (typeof contentJson !== "string" || !readRitualReaderV2(contentJson))
    return {
      profile: RITUAL_ASSET_INVENTORY_PROFILE,
      occurrences: [],
      issues: [{ code: "unsupported-reader-profile", path: [] }],
      enumerationComplete: false,
    };
  return inventoryRitualAssetJson(contentJson, options);
}
