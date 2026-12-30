import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { parseCeremonyDraftBindings } from "./ceremonyCommands";
import {
  CEREMONY_EDITOR_METADATA_MAX_BYTES,
  CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES,
  type CeremonyDraftDelivery,
} from "./ceremonyEditorContract";
import { CEREMONY_BINDINGS_MAX_BYTES } from "./ceremonyEnteredForms";
import {
  parseTempleParticipantDefaultRequest,
  type TempleParticipantDefaultRequest,
} from "./participantDefaults";
import { isParticipantSettingsId } from "./participantSettings";

export const CEREMONY_OFFICE_DEFAULTS_REQUEST_MAX_BYTES =
  CEREMONY_EDITOR_SMALL_REQUEST_MAX_BYTES;
export const CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES =
  CEREMONY_BINDINGS_MAX_BYTES + CEREMONY_EDITOR_METADATA_MAX_BYTES;

/** A mapping choice only; null means preserve the ceremony's existing role choice. */
export interface CeremonyOfficeDefault {
  readonly role: string;
  readonly office: string | null;
}
/** Independent read vocabulary; never add these codes to mutation-outcome semantics. */
export const CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS = Object.freeze({
  INVALID_REQUEST: 400,
  NOT_AUTHENTICATED: 401,
  ACCOUNT_CHANGED: 409,
  NOT_FOUND: 404,
  CONTENT_CHANGED: 409,
  UNSUPPORTED_CONTENT: 422,
  INVALID_CONTENT: 422,
  MAPPING_STALE: 409,
  INVALID_MAPPING: 422,
  UNAVAILABLE: 503,
  INVALID_ORIGIN: 403,
  INVALID_MEDIA_TYPE: 415,
  BODY_TOO_LARGE: 413,
});
export type CeremonyOfficeDefaultsFailure =
  keyof typeof CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS;
export type CeremonyOfficeDefaultsReply =
  | {
      readonly ok: true;
      readonly templeId: string;
      readonly ritualId: string;
      readonly contentSha256: string;
      readonly roles: readonly CeremonyOfficeDefault[];
    }
  | { readonly ok: false; readonly code: CeremonyOfficeDefaultsFailure };
export const parseCeremonyOfficeDefaultsRequest =
  parseTempleParticipantDefaultRequest;
const isFailure = (code: unknown): code is CeremonyOfficeDefaultsFailure =>
  typeof code === "string" &&
  Object.hasOwn(CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS, code);

/** Normalize only failures this mapping read can produce; transport failures have a separate source. */
export function ceremonyOfficeDefaultsKernelFailure(code: unknown) {
  const safe =
    isFailure(code) &&
    !["INVALID_ORIGIN", "INVALID_MEDIA_TYPE", "BODY_TOO_LARGE"].includes(code)
      ? code
      : "UNAVAILABLE";
  return Object.freeze({ ok: false as const, code: safe });
}

/** Own a closed reply against the exact current schema, without normalizing role aliases or office keys. */
export function readCeremonyOfficeDefaultsReply(
  input: unknown,
  request: TempleParticipantDefaultRequest,
  current: Extract<CeremonyDraftDelivery, { ok: true }>["current"],
  status = 200,
): CeremonyOfficeDefaultsReply | null {
  try {
    const row = readRitualWireRecord(input);
    if (!row) return null;
    if (row.ok === false) {
      return ritualWireKeys(row, ["ok", "code"]) &&
        isFailure(row.code) &&
        CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS[row.code] === status
        ? Object.freeze({ ok: false, code: row.code })
        : null;
    }
    if (
      status !== 200 ||
      !ritualWireKeys(row, [
        "ok",
        "templeId",
        "ritualId",
        "contentSha256",
        "roles",
      ]) ||
      row.ok !== true ||
      !isParticipantSettingsId(row.templeId) ||
      !isParticipantSettingsId(row.ritualId) ||
      row.templeId !== request.templeId ||
      row.ritualId !== request.ritualId ||
      row.contentSha256 !== request.expectedContentSha256 ||
      current.kind !== "ready" ||
      row.contentSha256 !== current.contentSha256 ||
      !Array.isArray(row.roles) ||
      row.roles.length > RITUAL_V2_LIMITS.participants ||
      row.roles.length !== current.roles.length
    )
      return null;
    const items = readRitualWireArray(row.roles, row.roles.length);
    if (!items) return null;
    const bindings = parseCeremonyDraftBindings(
      items.map((item, index) => {
        const value = readRitualWireRecord(item);
        if (
          !ritualWireKeys(value, ["role", "office"]) ||
          value.role !== current.roles[index]?.role
        )
          throw new TypeError("Invalid office default");
        return value.office === null
          ? { role: value.role, kind: "fallback" }
          : { role: value.role, kind: "office", office: value.office };
      }),
    );
    if (!bindings) return null;
    const roles: CeremonyOfficeDefault[] = [];
    for (let index = 0; index < bindings.length; index++) {
      const binding = bindings[index],
        expected = current.roles[index];
      if (
        !expected ||
        binding.role !== expected.role ||
        (binding.kind !== "fallback" && binding.kind !== "office") ||
        (binding.kind === "office" && !expected.officeBindable)
      )
        return null;
      roles.push(
        Object.freeze({
          role: binding.role,
          office: binding.kind === "office" ? binding.office : null,
        }),
      );
    }
    return Object.freeze({
      ok: true,
      templeId: row.templeId,
      ritualId: row.ritualId,
      contentSha256: request.expectedContentSha256,
      roles: Object.freeze(roles),
    });
  } catch {
    return null;
  }
}
