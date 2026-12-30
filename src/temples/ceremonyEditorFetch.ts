import {
  parseOpenCeremonyDraft,
  parsePublishCeremony,
  parseSaveCeremonyDraft,
} from "./ceremonyCommands";
import {
  CEREMONY_EDITOR_ACK_MAX_BYTES,
  CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES,
  CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES,
  CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES,
  type CeremonyEditorOperation,
} from "./ceremonyEditorContract";
import {
  fetchPrivateCeremonyJsonReply,
  type PrivateCeremonyJsonFetchOptions,
} from "./ceremonyJsonFetch";
/** Browser-only HTTP port; no values or pending requests are persisted. */
export interface CeremonyEditorFetchOptions
  extends PrivateCeremonyJsonFetchOptions {}
/** Preserve the editor's three closed operation contracts over the shared bounded transport. */
export function fetchCeremonyEditorReply(
  operation: CeremonyEditorOperation,
  input: unknown,
  options: CeremonyEditorFetchOptions,
) {
  return fetchPrivateCeremonyJsonReply(
    {
      path: operation,
      parse:
        operation === "draft"
          ? parseOpenCeremonyDraft
          : operation === "save"
            ? parseSaveCeremonyDraft
            : parsePublishCeremony,
      requestMax:
        operation === "save"
          ? CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES
          : CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES,
      okReplyMax:
        operation === "draft"
          ? CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES
          : CEREMONY_EDITOR_ACK_MAX_BYTES,
    },
    input,
    options,
  );
}
