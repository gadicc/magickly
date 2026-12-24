import {
  type RitualHallDisplay,
  type RitualRow,
  ritualHalls,
} from "../doc/ritualHalls";
import { readRitualReaderV2 } from "../doc/ritualReaderV2";
import type { RitualBundleAnyV } from "./storage";

/** The owned hall rows and their authored language; no retained ritual/profile. */
export interface RitualHallProjection {
  halls: readonly RitualHallDisplay[];
  contentLocale?: "en";
}
/** Invalid data draws no halls; callers retain their existing metadata-only fallback. */
export type RitualHallProjectionResult =
  | { kind: "ready"; projection: RitualHallProjection }
  | { kind: "invalid" };

/**
 * Project an already-authorized supported snapshot; this grants no read itself.
 * Inline expansion cannot add halls or change their order/literal captions.
 * Exclude raw context indices and clone only retained rows, not private prose.
 * Keep this total: the catalog may call it from a React state updater.
 */
export function readRitualHallProjection(
  bundle: Pick<RitualBundleAnyV, "version" | "renderedJson">,
): RitualHallProjectionResult {
  try {
    let root: unknown;
    let contentLocale: "en" | undefined;
    switch (bundle.version) {
      case 1:
        // Retain legacy JSON.parse policy, including last-key-wins behavior.
        root = JSON.parse(bundle.renderedJson);
        break;
      case 2:
        // Original bytes first: normalization could erase duplicate keys.
        root = readRitualReaderV2(bundle.renderedJson);
        if (!root) return { kind: "invalid" };
        contentLocale = "en";
        break;
      default:
        // Future typed versions require a decision; untrusted runtime values
        // still fail closed rather than throwing from a state updater.
        void (bundle.version satisfies never);
        return { kind: "invalid" };
    }
    const halls = ritualHalls(root as RitualRow).map((hall) => ({
      ordinal: hall.ordinal,
      name: hall.name,
      context: hall.context,
      row: structuredClone(hall.row),
    }));
    return {
      kind: "ready",
      projection: { halls, ...(contentLocale ? { contentLocale } : {}) },
    };
  } catch {
    // Match legacy empty-halls presentation for malformed/walk-invalid data.
    return { kind: "invalid" };
  }
}
