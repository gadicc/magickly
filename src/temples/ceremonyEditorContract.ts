import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  type CeremonyCreatedMetadata,
  ceremonySnapshotMetadata,
} from "./ceremonyAdminMetadata";
import type { CeremonyDraftBinding } from "./ceremonyCommands";
import {
  CEREMONY_BINDINGS_MAX_BYTES,
  CEREMONY_ENTERED_FORMS_MAX_BYTES,
  type CeremonyEnteredForms,
} from "./ceremonyEnteredForms";
import type { CeremonyPin } from "./ceremonyPayload";
import type {
  CeremonyEditingContext,
  CeremonyFailure,
  CeremonyResult,
} from "./ceremonySql";

export const CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES = 16 * 1024;
export const CEREMONY_EDITOR_METADATA_MAX_BYTES = 64 * 1024;
/** Canonical browser JSON: aggregate ASCII keys, complete bounded forms and envelope, never a per-role cap. */
export const CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES =
  RITUAL_V2_LIMITS.sourceBytes +
  CEREMONY_ENTERED_FORMS_MAX_BYTES +
  CEREMONY_EDITOR_METADATA_MAX_BYTES;
/** Old stored bindings, current keys, private entered forms and bounded metadata. */
export const CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES =
  CEREMONY_BINDINGS_MAX_BYTES +
  RITUAL_V2_LIMITS.sourceBytes +
  CEREMONY_ENTERED_FORMS_MAX_BYTES +
  CEREMONY_EDITOR_METADATA_MAX_BYTES;
export const CEREMONY_EDITOR_ACK_MAX_BYTES = 16 * 1024;

/** These refusals happen before the kernel; they never certify an earlier request's outcome. */
export type CeremonyEditorTransportFailure =
  | "INVALID_ORIGIN"
  | "INVALID_MEDIA_TYPE"
  | "BODY_TOO_LARGE";
export type CeremonyEditorFailure =
  | CeremonyFailure
  | CeremonyEditorTransportFailure;
export type CeremonyEditorResult<T> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly code: CeremonyEditorFailure };
export type CeremonyEditorOperation = "draft" | "save" | "publish";

/** Full protected draft only; never reuse this shape for list/privacy/reader delivery. */
export interface CeremonyProtectedSnapshot
  extends Omit<CeremonyCreatedMetadata, "draft"> {
  readonly draft: CeremonyCreatedMetadata["draft"] & {
    readonly bindings: readonly CeremonyDraftBinding[];
  };
}
export type CeremonyDraftDelivery = CeremonyResult<{
  readonly snapshot: CeremonyProtectedSnapshot;
  readonly enteredForms: CeremonyEnteredForms;
  readonly current: CeremonyEditingContext;
}>;
/** Complete-state acknowledgement; the client retains its own canonical values as the baseline. */
export type CeremonySaveAcknowledgement = CeremonyResult<{
  readonly unchanged: boolean;
  readonly snapshot: CeremonyCreatedMetadata;
}>;
/** Immutable receipt metadata contains neither copied wording nor a current-head assertion. */
export type CeremonyPublishAcknowledgement = CeremonyResult<{
  readonly pin: CeremonyPin;
  readonly payloadSha256: string;
  readonly withdrawn: boolean;
  readonly replayed: boolean;
}>;

/** Explicit shared projection prevents Save from reflecting its full kernel draft. */
export function ceremonySavedMetadata(
  value: CeremonySaveAcknowledgement,
): CeremonySaveAcknowledgement {
  return value.ok
    ? Object.freeze({
        ok: true,
        unchanged: value.unchanged,
        snapshot: ceremonySnapshotMetadata(value.snapshot),
      })
    : Object.freeze({ ok: false, code: value.code });
}

/** Keep status/code pairing fixed on every handler, without forwarding driver details. */
export const CEREMONY_EDITOR_FAILURE_STATUS: Readonly<
  Record<CeremonyEditorFailure, number>
> = Object.freeze({
  INVALID_ORIGIN: 403,
  INVALID_MEDIA_TYPE: 415,
  BODY_TOO_LARGE: 413,
  INVALID_REQUEST: 400,
  NOT_AUTHENTICATED: 401,
  ACCOUNT_CHANGED: 409,
  NOT_FOUND: 404,
  CONTENT_CHANGED: 409,
  UNSUPPORTED_CONTENT: 422,
  INVALID_CONTENT: 422,
  STALE_BINDING: 409,
  REVISION_CHANGED: 409,
  REVISION_EXHAUSTED: 409,
  OPERATION_CONFLICT: 409,
  UNAVAILABLE: 503,
});

/** Save has no receipt collision path. A surprising code stays a protocol uncertainty. */
export function isCeremonyEditorFailureForOperation(
  operation: CeremonyEditorOperation,
  code: CeremonyEditorFailure,
): boolean {
  if (operation === "publish") return true;
  if (code === "OPERATION_CONFLICT") return false;
  if (operation === "save") return true;
  return (
    code !== "STALE_BINDING" &&
    code !== "REVISION_CHANGED" &&
    code !== "REVISION_EXHAUSTED"
  );
}

export type CeremonyMutationOutcome =
  | "acknowledged"
  | "refused"
  | "access-lost"
  | "uncertain"
  | "publication-not-committed";
/** Receipt-first publication plus a monotonic head makes only REVISION_CHANGED settle a formerly unknown publication. */
export function ceremonyMutationOutcome(
  operation: "save" | "publish",
  result: CeremonyEditorResult<unknown> | null,
  earlierUnknown: boolean,
): CeremonyMutationOutcome {
  if (!result) return "uncertain";
  if (result.ok) return "acknowledged";
  if (
    !isCeremonyEditorFailureForOperation(operation, result.code) ||
    result.code === "UNAVAILABLE"
  )
    return "uncertain";
  if (
    ["NOT_AUTHENTICATED", "ACCOUNT_CHANGED", "NOT_FOUND"].includes(result.code)
  )
    return "access-lost";
  if (!earlierUnknown) return "refused";
  return operation === "publish" && result.code === "REVISION_CHANGED"
    ? "publication-not-committed"
    : "uncertain";
}
