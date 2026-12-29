import {
  type EnglishParticipantPronouns,
  parseEnglishParticipantPronouns,
  parseEnglishParticipantTitle,
} from "../doc/ritualParticipantComponents";
import { participantPronounForms } from "../doc/ritualParticipants";
import { isUuidV7 } from "../lib/ids";

/** An explicit missing component uses the document fallback; titles never select grammar. */
export interface MemberParticipantSettings {
  readonly title: string | null;
  readonly pronouns: EnglishParticipantPronouns | null;
}

/** Exact enrollment and account-switch preconditions, never a grant supplied by a caller. */
export interface ParticipantSettingsScope {
  readonly version: 1;
  readonly expectedActorId: string;
  readonly templeId: string;
  readonly membershipId: string;
  readonly locale: "en";
}

/** State-setting request: unchanged retries confirm current state, not an audit receipt. */
export interface SaveParticipantSettings
  extends ParticipantSettingsScope,
    MemberParticipantSettings {
  readonly expectedRevision: number;
}

export const PARTICIPANT_SETTINGS_MAX_REVISION = 2_147_483_647;
const scopeKeys = [
  "version",
  "expectedActorId",
  "templeId",
  "membershipId",
  "locale",
];
const saveKeys = [...scopeKeys, "expectedRevision", "title", "pronouns"];

function exactRecord(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (
    (proto === null || proto === Object.prototype) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true && Object.hasOwn(descriptor, "value")
      );
    })
  );
}

/** Canonical UUIDv7 only: aliases and case normalization cannot change a settings target. */
export function isParticipantSettingsId(value: unknown): value is string {
  return isUuidV7(value) && value === value.toLowerCase();
}

function scope(
  value: Record<string, unknown>,
): ParticipantSettingsScope | null {
  if (
    value.version !== 1 ||
    value.locale !== "en" ||
    !isParticipantSettingsId(value.expectedActorId) ||
    !isParticipantSettingsId(value.templeId) ||
    !isParticipantSettingsId(value.membershipId)
  )
    return null;
  return Object.freeze({
    version: 1,
    expectedActorId: value.expectedActorId,
    templeId: value.templeId,
    membershipId: value.membershipId,
    locale: "en",
  });
}

/** Validate the self-read boundary without accepting state or unrelated account fields. */
export function parseParticipantSettingsScope(
  value: unknown,
): ParticipantSettingsScope | null {
  return exactRecord(value, scopeKeys) ? scope(value) : null;
}

/** Own and validate independent optional components, including exact complete grammar. */
export function parseMemberParticipantSettings(
  value: unknown,
): MemberParticipantSettings | null {
  if (!exactRecord(value, ["title", "pronouns"])) return null;
  const title =
    value.title === null ? null : parseEnglishParticipantTitle(value.title);
  const pronouns =
    value.pronouns === null
      ? null
      : parseEnglishParticipantPronouns(value.pronouns);
  if (
    (value.title !== null && title === null) ||
    (value.pronouns !== null && pronouns === null)
  )
    return null;
  return Object.freeze({ title, pronouns });
}

/** Strict bounded state-setting syntax; no missing fields, getters or partial pronoun merges. */
export function parseSaveParticipantSettings(
  value: unknown,
): SaveParticipantSettings | null {
  if (!exactRecord(value, saveKeys)) return null;
  const target = scope(value);
  if (
    !target ||
    !Number.isInteger(value.expectedRevision) ||
    typeof value.expectedRevision !== "number" ||
    value.expectedRevision < 0 ||
    value.expectedRevision > PARTICIPANT_SETTINGS_MAX_REVISION
  )
    return null;
  const settings = parseMemberParticipantSettings({
    title: value.title,
    pronouns: value.pronouns,
  });
  return settings
    ? Object.freeze({
        ...target,
        expectedRevision: value.expectedRevision,
        ...settings,
      })
    : null;
}

/** Present SQL-row payload only; absence is handled explicitly by the authorized reader. */
export interface StoredParticipantSettings extends MemberParticipantSettings {
  readonly revision: number;
}

/** Pure stored-row validation shared by locked self-service and plain shared-context reads. */
export function parseStoredParticipantSettings(
  value: unknown,
): StoredParticipantSettings | null {
  if (
    !exactRecord(value, ["schemaVersion", "revision", "title", "pronouns"]) ||
    value.schemaVersion !== 1 ||
    typeof value.revision !== "number" ||
    !Number.isInteger(value.revision) ||
    value.revision < 1 ||
    value.revision > PARTICIPANT_SETTINGS_MAX_REVISION
  )
    return null;
  const settings = parseMemberParticipantSettings({
    title: value.title,
    pronouns: value.pronouns,
  });
  return settings
    ? Object.freeze({ ...settings, revision: value.revision })
    : null;
}

/** Parsed component comparison is independent of JSON key order or storage serialization. */
export function equalMemberParticipantSettings(
  a: MemberParticipantSettings,
  b: MemberParticipantSettings,
): boolean {
  return (
    a.title === b.title &&
    (a.pronouns === null || b.pronouns === null
      ? a.pronouns === b.pronouns
      : a.pronouns.verbAgreement === b.pronouns.verbAgreement &&
        participantPronounForms.every(
          (form) => a.pronouns?.[form] === b.pronouns?.[form],
        ))
  );
}
