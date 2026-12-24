import { isWellFormedRitualText } from "./ritualUnicode";

export const SEMANTIC_DRAFT_V2_NAMESPACE = "magickli-semantic-editor-v2";
/** Keep V2 stores and their writer namespace outside every legacy database. */
export function isSemanticDraftV2Namespace(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 128 &&
    !value.includes("\0") &&
    isWellFormedRitualText(value) &&
    (value === SEMANTIC_DRAFT_V2_NAMESPACE ||
      (value.startsWith(SEMANTIC_DRAFT_V2_NAMESPACE + ":") &&
        value.length > SEMANTIC_DRAFT_V2_NAMESPACE.length + 1))
  );
}
