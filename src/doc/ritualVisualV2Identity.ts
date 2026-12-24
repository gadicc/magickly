import { createRitualNodeId } from "./ritualNodeIds";
import { parseVisualV2Json } from "./ritualVisualV2Json";
import {
  assignVisualV2Ids,
  collectVisualV2NodeIds,
  isVisualV2Record as record,
} from "./ritualVisualV2MetadataCore";
import {
  parseRitualSemanticV2Json,
  type RitualSemanticDocumentV2,
} from "./semanticV2";

/**
 * Own and repair a bounded, prospective visual document before whole-document
 * validation. First occurrences retain their IDs; copied/split nodes and markup
 * in EVERY MF2 variant receive fresh identities. Roles/bindings never change.
 * Legacy raw data stays opaque; hall children have IDs but no MF2 interpretation.
 * Opaque href/raw values are not rewritten. Missing/null node IDs and MF2 u:id
 * (including a literal null value) are new-node placeholders; corrupt IDs fail.
 * Paste must clear IDs on the inserted slice first, preserving existing targets
 * even when the copy is inserted above its source. Document-order repair alone
 * cannot identify which occurrence was the original; it also supports splits.
 * Failure returns null and never exposes a partially repaired document.
 */
export function repairRitualVisualV2Json(
  source: unknown,
  fresh: () => string = createRitualNodeId,
): RitualSemanticDocumentV2 | null {
  try {
    const candidate: unknown = parseVisualV2Json(source);
    if (
      !record(candidate) ||
      candidate.format !== "magickli-ritual" ||
      candidate.version !== 2 ||
      !Array.isArray(candidate.nodes)
    )
      return null;
    const slots = collectVisualV2NodeIds(candidate.nodes);
    if (!assignVisualV2Ids(slots, fresh)) return null;
    // This rejects unsupported attributes, malformed messages, undeclared roles,
    // duplicate declarations and misplaced participant nodes after ID repair.
    return parseRitualSemanticV2Json(JSON.stringify(candidate));
  } catch {
    return null;
  }
}
