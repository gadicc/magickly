import { inventoryRitualAssetJsonV2 } from "./ritualAssetInventoryV2";
import {
  type ExpectedRitualBundleManifest,
  parseRitualBundleManifestForProfile,
  type RitualBundleManifestV2,
} from "./ritualBundleManifest";
import {
  parseRitualRenderDescriptorAnyV,
  type RitualRenderDescriptorV2,
} from "./ritualReadContractV2";

export type { RitualBundleManifestV2 } from "./ritualBundleManifest";

/** Expected profile-2 binding, supplied only after authorized delivery validation. */
export interface ExpectedRitualBundleManifestV2
  extends Omit<ExpectedRitualBundleManifest, "descriptor"> {
  descriptor: RitualRenderDescriptorV2;
}
/** Own immutable raw profile 2 without changing V1 manifest acceptance or identity. */
export async function parseRitualBundleManifestV2(
  manifestJson: unknown,
  expected: ExpectedRitualBundleManifestV2,
): Promise<RitualBundleManifestV2 | null> {
  const parsed = await parseRitualBundleManifestForProfile(
    manifestJson,
    expected,
    {
      version: 2,
      descriptor(value) {
        const parsed = parseRitualRenderDescriptorAnyV(value);
        return parsed?.outputFormatVersion === "2" ? parsed : null;
      },
      inventory: inventoryRitualAssetJsonV2,
    },
  );
  return parsed?.version === 2 ? parsed : null;
}
