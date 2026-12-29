import type { OfficerWriteResult } from "./officerWrite";

/** A later authorization refusal cannot disprove a previously committed attempt. */
export function officerSaveDisposition(
  result: OfficerWriteResult,
): "saved" | "unknown" | "conflict" | "refused" {
  if (result.ok) return "saved";
  switch (result.code) {
    case "UNAVAILABLE":
    case "NOT_AUTHENTICATED":
    case "ACCOUNT_CHANGED":
    case "NOT_FOUND":
      return "unknown";
    case "OPERATION_CONFLICT":
    case "INVALID_HISTORY":
      return "conflict";
    case "INVALID_REQUEST":
    case "REVISION_CHANGED":
    case "REVISION_EXHAUSTED":
    case "INVALID_CHANGE":
    case "TARGET_NOT_FOUND":
    case "TARGET_EXISTS":
    case "CONFLICTING_OPERATIONS":
      return "refused";
    default: {
      const unhandled: never = result.code;
      return unhandled;
    }
  }
}
