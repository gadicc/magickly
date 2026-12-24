import "server-only";

import { inventoryRitualAssetJson } from "../offline/ritualAssetInventory";
import { inventoryRitualAssetJsonV2 } from "../offline/ritualAssetInventoryV2";
import type { RitualFileRecord } from "./repository";
import {
  formatRitualFileLocator,
  type RitualFileLocator,
} from "./ritualFileLocator";

/** Authorized exact output; profile 2 has already passed byte/hash/grammar validation. */
export interface RenderedRitualForFileAccess {
  ritual: { id: string; canEdit: boolean };
  contentJson: string;
  /** Selected storage metadata; never inferred from rendered prose. */
  outputFormatVersion: "1" | "2";
}

/** A fresh selected snapshot, distinct from the fixed-profile legacy reader. */
export interface RitualFileAccessReader {
  getSelectedForFileAccess(
    ritualId: string,
  ): Promise<RenderedRitualForFileAccess | null>;
}

/**
 * Authorization is based on the current selected rendered ritual. A link or an
 * uploader identity alone never permits download.
 */
export function createRitualFileAuthorizer(reader: RitualFileAccessReader) {
  return async function authorize(
    record: RitualFileRecord,
    locator: RitualFileLocator,
  ): Promise<boolean> {
    if (
      locator.ritualId !== record.ritualId ||
      locator.attachmentId !== record.attachmentId ||
      locator.fileId !== record.id
    )
      return false;
    const selected = await reader.getSelectedForFileAccess(record.ritualId);
    if (!selected || selected.ritual.id !== record.ritualId) return false;
    const version = selected.outputFormatVersion;
    if (version !== "1" && version !== "2") return false;
    // Editors need a newly finalized attachment before their unsaved source can
    // contain its locator. This grant still comes from the fresh ritual policy.
    if (selected.ritual.canEdit) return true;
    const source = formatRitualFileLocator(locator);
    const options = { knownAppOrigins: [], staticPaths: [] };
    const inventory =
      version === "2"
        ? inventoryRitualAssetJsonV2(selected.contentJson, options)
        : inventoryRitualAssetJson(selected.contentJson, options);
    return (
      inventory.enumerationComplete &&
      inventory.occurrences.some(
        (occurrence) =>
          occurrence.networkReference === source &&
          occurrence.reference.kind === "private-ritual-file" &&
          occurrence.reference.ritualId === locator.ritualId &&
          occurrence.reference.attachmentId === locator.attachmentId &&
          occurrence.reference.fileId === locator.fileId,
      )
    );
  };
}
