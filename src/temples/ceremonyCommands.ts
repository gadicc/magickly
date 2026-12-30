import { canonicalRole } from "../doc/ritualRoles";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import {
  CEREMONY_MAX_REVISION,
  type CeremonyEnteredForms,
  parseCeremonyEnteredForms,
} from "./ceremonyEnteredForms";
import { isCeremonyLabel } from "./ceremonyLabels";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
  type CeremonyPin,
  parseCeremonyPin,
} from "./ceremonyPayload";
import { isOfficerTimeZone } from "./officerCommands";
import { isParticipantSettingsId } from "./participantSettings";
import {
  isBindableRitualMappingRole,
  isRitualMappingOffice,
} from "./ritualOfficeMapping";

export { CEREMONY_MAX_REVISION };
export const CEREMONY_CONSENT_NOTICE_VERSION = 1;
/** Account precondition, never an authentication assertion supplied by a client. */
interface Account {
  readonly version: 1;
  readonly expectedActorId: string;
}
export interface CeremonyConsentScope extends Account {
  readonly templeId: string;
  readonly membershipId: string;
}
/** Complete-state self consent. False keeps its revision; departure ends eligibility. */
export interface SetCeremonyConsent extends CeremonyConsentScope {
  readonly expectedRevision: number;
  readonly allowed: boolean;
  readonly noticeVersion: 1 | null;
}
/** Draft pointers contain no wording; entered forms live in their separate owned map. */
export type CeremonyDraftBinding =
  | { readonly role: string; readonly kind: "fallback" }
  | {
      readonly role: string;
      readonly kind: "member";
      readonly membershipId: string;
    }
  | {
      readonly role: string;
      readonly kind: "office";
      readonly office: string;
    }
  | {
      readonly role: string;
      readonly kind: "entered";
      readonly entryId: string;
    };
/** Current authorized content identity only; preparation grants no right to create later. */
export interface PrepareCeremonyCreate extends Account {
  readonly templeId: string;
  readonly ritualId: string;
}
export interface CreateCeremony extends Account {
  readonly ceremonyId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly expectedContentSha256: string;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
}
export interface SaveCeremonyDraft extends Account {
  readonly ceremonyId: string;
  readonly expectedHeadVersion: number;
  readonly expectedContentSha256: string;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
  readonly bindings: readonly CeremonyDraftBinding[];
  readonly enteredForms: CeremonyEnteredForms;
  /** Temple-owned event metadata, independently clearable without ritual access. */
  readonly label: string | null;
}
/** The only publication receipt preimage: scope and versions, never personal forms. */
export interface PublishCeremony extends Account {
  readonly ceremonyId: string;
  readonly expectedHeadVersion: number;
  readonly expectedContentSha256: string;
  readonly operationId: string;
}
/** Admin-only reload and bounded historical metadata cursor; never returns resolved forms. */
export interface OpenCeremonyHead extends Account {
  readonly ceremonyId: string;
  readonly afterRevision: number;
}
/** Full draft requires current admin and ritual policy, unlike privacy metadata. */
export interface OpenCeremonyDraft extends Account {
  readonly ceremonyId: string;
}
/** Privacy scope has no stale head CAS or human-input receipt. */
export type ClearCeremonyLabel = OpenCeremonyDraft;
/** Exclusive descending date/identity boundary; never an access grant. */
export interface CeremonyListCursor {
  readonly performanceInstantMs: number;
  readonly ceremonyId: string;
}
/** Current-state temple discovery, not a frozen historical export. */
export interface ListCeremonies extends Account {
  readonly templeId: string;
  readonly before: CeremonyListCursor | null;
}
/** State-idempotent privacy action; a stale editor version cannot block erasure. */
export interface RedactEnteredParticipant extends OpenCeremonyDraft {
  readonly entryId: string;
}
export interface ReadCeremony extends Account {
  readonly pin: CeremonyPin;
}
export interface WithdrawCeremony extends ReadCeremony {
  readonly payloadSha256: string;
}
const accountKeys = ["version", "expectedActorId"];
const scopeKeys = [...accountKeys, "templeId", "membershipId"];
const saveKeys = [
  ...accountKeys,
  "ceremonyId",
  "expectedHeadVersion",
  "expectedContentSha256",
];
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const revision = (value: unknown, minimum = 0): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= minimum &&
  value <= CEREMONY_MAX_REVISION;
function record(value: unknown, keys: readonly string[]) {
  const row = readRitualWireRecord(value);
  return ritualWireKeys(row, keys) &&
    row.version === 1 &&
    isParticipantSettingsId(row.expectedActorId)
    ? row
    : null;
}
function account(row: Record<string, unknown>): Account {
  return { version: 1, expectedActorId: row.expectedActorId as string };
}
function date(row: Record<string, unknown>) {
  return typeof row.performanceInstantMs === "number" &&
    Number.isInteger(row.performanceInstantMs) &&
    row.performanceInstantMs >= CEREMONY_MIN_INSTANT_MS &&
    row.performanceInstantMs <= CEREMONY_MAX_INSTANT_MS &&
    isOfficerTimeZone(row.timeZone)
    ? {
        performanceInstantMs:
          row.performanceInstantMs === 0 ? 0 : row.performanceInstantMs,
        timeZone: row.timeZone as string,
      }
    : null;
}
/** Own sorted bounded choices; the SQL consumer additionally matches the exact content schema. */
export function parseCeremonyDraftBindings(
  value: unknown,
): readonly CeremonyDraftBinding[] | null {
  if (!Array.isArray(value) || value.length > RITUAL_V2_LIMITS.participants)
    return null;
  const items = readRitualWireArray(value, value.length);
  if (!items) return null;
  const seen = new Set<string>();
  const result: CeremonyDraftBinding[] = [];
  let roleBytes = 0;
  for (const item of items) {
    const row = readRitualWireRecord(item);
    if (
      !row ||
      typeof row.role !== "string" ||
      !/^[A-Za-z][A-Za-z0-9]*$/.test(row.role) ||
      canonicalRole(row.role) !== row.role ||
      seen.has(row.role)
    )
      return null;
    // ASCII keys already fit the original owned reader's aggregate byte budget.
    roleBytes += row.role.length;
    if (roleBytes > RITUAL_V2_LIMITS.sourceBytes) return null;
    seen.add(row.role);
    if (ritualWireKeys(row, ["role", "kind"]) && row.kind === "fallback")
      result.push(Object.freeze({ role: row.role, kind: "fallback" }));
    else if (
      ritualWireKeys(row, ["role", "kind", "membershipId"]) &&
      row.kind === "member" &&
      isParticipantSettingsId(row.membershipId)
    )
      result.push(
        Object.freeze({
          role: row.role,
          kind: "member",
          membershipId: row.membershipId,
        }),
      );
    else if (
      ritualWireKeys(row, ["role", "kind", "office"]) &&
      row.kind === "office" &&
      isBindableRitualMappingRole(row.role) &&
      isRitualMappingOffice(row.office)
    )
      result.push(
        Object.freeze({ role: row.role, kind: "office", office: row.office }),
      );
    else if (
      ritualWireKeys(row, ["role", "kind", "entryId"]) &&
      row.kind === "entered" &&
      isParticipantSettingsId(row.entryId)
    )
      result.push(
        Object.freeze({
          role: row.role,
          kind: "entered",
          entryId: row.entryId,
        }),
      );
    else return null;
  }
  return Object.freeze(
    result.sort((a, b) => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0)),
  );
}
/** Parse only self scope; consent state is not accepted on this read boundary. */
export function parseCeremonyConsentScope(
  value: unknown,
): CeremonyConsentScope | null {
  const row = record(value, scopeKeys);
  return row &&
    isParticipantSettingsId(row.templeId) &&
    isParticipantSettingsId(row.membershipId)
    ? Object.freeze({
        ...account(row),
        templeId: row.templeId,
        membershipId: row.membershipId,
      })
    : null;
}
export function parseSetCeremonyConsent(
  value: unknown,
): SetCeremonyConsent | null {
  const row = record(value, [
    ...scopeKeys,
    "expectedRevision",
    "allowed",
    "noticeVersion",
  ]);
  if (!row) return null;
  const scope = parseCeremonyConsentScope({
    ...account(row),
    templeId: row.templeId,
    membershipId: row.membershipId,
  });
  return scope &&
    revision(row.expectedRevision) &&
    typeof row.allowed === "boolean" &&
    (row.allowed
      ? row.noticeVersion === CEREMONY_CONSENT_NOTICE_VERSION
      : row.noticeVersion === null)
    ? Object.freeze({
        ...scope,
        expectedRevision: row.expectedRevision,
        allowed: row.allowed,
        noticeVersion: row.noticeVersion as 1 | null,
      })
    : null;
}
/** Own only the selected scope; English current content is resolved by the authorized server. */
export function parsePrepareCeremonyCreate(
  value: unknown,
): PrepareCeremonyCreate | null {
  try {
    const row = record(value, [...accountKeys, "templeId", "ritualId"]);
    return row &&
      isParticipantSettingsId(row.templeId) &&
      isParticipantSettingsId(row.ritualId)
      ? Object.freeze({
          ...account(row),
          templeId: row.templeId,
          ritualId: row.ritualId,
        })
      : null;
  } catch {
    return null;
  }
}
export function parseCreateCeremony(value: unknown): CreateCeremony | null {
  const row = record(value, [
    ...accountKeys,
    "ceremonyId",
    "templeId",
    "ritualId",
    "expectedContentSha256",
    "performanceInstantMs",
    "timeZone",
  ]);
  const scheduled = row && date(row);
  return row &&
    scheduled &&
    isParticipantSettingsId(row.ceremonyId) &&
    isParticipantSettingsId(row.templeId) &&
    isParticipantSettingsId(row.ritualId) &&
    hash(row.expectedContentSha256)
    ? Object.freeze({
        ...account(row),
        ceremonyId: row.ceremonyId,
        templeId: row.templeId,
        ritualId: row.ritualId,
        expectedContentSha256: row.expectedContentSha256,
        ...scheduled,
      })
    : null;
}
export function parseSaveCeremonyDraft(
  value: unknown,
): SaveCeremonyDraft | null {
  const keys = [
    ...saveKeys,
    "performanceInstantMs",
    "timeZone",
    "bindings",
    "label",
  ];
  const row = record(value, [...keys, "enteredForms"]) ?? record(value, keys);
  const scheduled = row && date(row),
    bindings = row && parseCeremonyDraftBindings(row.bindings),
    entryIds =
      bindings &&
      new Set(
        bindings.flatMap((binding) =>
          binding.kind === "entered" ? [binding.entryId] : [],
        ),
      ),
    enteredForms =
      row &&
      entryIds &&
      parseCeremonyEnteredForms(
        Object.hasOwn(row, "enteredForms") ? row.enteredForms : {},
        entryIds,
      );
  return row &&
    scheduled &&
    bindings &&
    enteredForms &&
    isCeremonyLabel(row.label) &&
    isParticipantSettingsId(row.ceremonyId) &&
    revision(row.expectedHeadVersion, 1) &&
    hash(row.expectedContentSha256)
    ? Object.freeze({
        ...account(row),
        ceremonyId: row.ceremonyId,
        expectedHeadVersion: row.expectedHeadVersion,
        expectedContentSha256: row.expectedContentSha256,
        ...scheduled,
        bindings,
        enteredForms,
        label: row.label,
      })
    : null;
}
export function parsePublishCeremony(value: unknown): PublishCeremony | null {
  const row = record(value, [...saveKeys, "operationId"]);
  return row &&
    isParticipantSettingsId(row.ceremonyId) &&
    revision(row.expectedHeadVersion, 1) &&
    hash(row.expectedContentSha256) &&
    isParticipantSettingsId(row.operationId)
    ? Object.freeze({
        ...account(row),
        ceremonyId: row.ceremonyId,
        expectedHeadVersion: row.expectedHeadVersion,
        expectedContentSha256: row.expectedContentSha256,
        operationId: row.operationId,
      })
    : null;
}
export function parseReadCeremony(value: unknown): ReadCeremony | null {
  const row = record(value, [...accountKeys, "pin"]),
    pin = row && parseCeremonyPin(row.pin);
  return row && pin ? Object.freeze({ ...account(row), pin }) : null;
}
export function parseWithdrawCeremony(value: unknown): WithdrawCeremony | null {
  const row = record(value, [...accountKeys, "pin", "payloadSha256"]),
    pin = row && parseCeremonyPin(row.pin);
  return row && pin && hash(row.payloadSha256)
    ? Object.freeze({ ...account(row), pin, payloadSha256: row.payloadSha256 })
    : null;
}

export function parseOpenCeremonyHead(value: unknown): OpenCeremonyHead | null {
  const row = record(value, [...accountKeys, "ceremonyId", "afterRevision"]);
  return row &&
    isParticipantSettingsId(row.ceremonyId) &&
    revision(row.afterRevision)
    ? Object.freeze({
        ...account(row),
        ceremonyId: row.ceremonyId,
        afterRevision: row.afterRevision,
      })
    : null;
}

/** Exact authorized-draft scope, with no caller-supplied page or profile fields. */
export function parseOpenCeremonyDraft(
  value: unknown,
): OpenCeremonyDraft | null {
  const row = record(value, [...accountKeys, "ceremonyId"]);
  return row && isParticipantSettingsId(row.ceremonyId)
    ? Object.freeze({ ...account(row), ceremonyId: row.ceremonyId })
    : null;
}
/** Same owned identity shape; its service uses independent privacy authority. */
export function parseClearCeremonyLabel(
  value: unknown,
): ClearCeremonyLabel | null {
  return parseOpenCeremonyDraft(value);
}
/** Own every cursor primitive without invoking accessors or repairing identifiers. */
export function parseCeremonyListCursor(
  value: unknown,
): CeremonyListCursor | null {
  const row = readRitualWireRecord(value);
  return ritualWireKeys(row, ["performanceInstantMs", "ceremonyId"]) &&
    typeof row.performanceInstantMs === "number" &&
    Number.isInteger(row.performanceInstantMs) &&
    row.performanceInstantMs >= CEREMONY_MIN_INSTANT_MS &&
    row.performanceInstantMs <= CEREMONY_MAX_INSTANT_MS &&
    isParticipantSettingsId(row.ceremonyId)
    ? Object.freeze({
        performanceInstantMs:
          row.performanceInstantMs === 0 ? 0 : row.performanceInstantMs,
        ceremonyId: row.ceremonyId,
      })
    : null;
}
/** A fixed-size list always requires an explicit owned cursor or NULL. */
export function parseListCeremonies(value: unknown): ListCeremonies | null {
  const row = record(value, [...accountKeys, "templeId", "before"]);
  if (!row || !isParticipantSettingsId(row.templeId)) return null;
  const before =
    row.before === null ? null : parseCeremonyListCursor(row.before);
  return row.before !== null && before === null
    ? null
    : Object.freeze({ ...account(row), templeId: row.templeId, before });
}
/** No head CAS, operation receipt or private-input fingerprint on this privacy boundary. */
export function parseRedactEnteredParticipant(
  value: unknown,
): RedactEnteredParticipant | null {
  const row = record(value, [...accountKeys, "ceremonyId", "entryId"]);
  return row &&
    isParticipantSettingsId(row.ceremonyId) &&
    isParticipantSettingsId(row.entryId)
    ? Object.freeze({
        ...account(row),
        ceremonyId: row.ceremonyId,
        entryId: row.entryId,
      })
    : null;
}
