import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  equalMemberParticipantSettings,
  isParticipantSettingsId,
  type MemberParticipantSettings,
  parseMemberParticipantSettings,
} from "./participantSettings";

export const CEREMONY_MAX_REVISION = 2_147_483_647;
export const CEREMONY_BINDINGS_MAX_BYTES = 8 * 1024 * 1024;
export const CEREMONY_ENTERED_FORMS_MAX_BYTES = 1024 * 1024;

/** Occasion-specific wording keyed by opaque entry IDs, with no member/profile link. */
export type CeremonyEnteredForms = Readonly<
  Record<string, MemberParticipantSettings>
>;

/**
 * Own a bounded map matching exactly the distinct IDs in validated draft pointers.
 * This map permits 64 keys; the frozen small-DTO wire reader deliberately caps 16.
 * Never widen that reader or invoke a submitted accessor to parse this map.
 */
export function parseCeremonyEnteredForms(
  value: unknown,
  expectedEntryIds: ReadonlySet<string>,
): CeremonyEnteredForms | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Reflect.ownKeys(value);
  if (
    keys.length > RITUAL_V2_LIMITS.participants ||
    keys.length !== expectedEntryIds.size
  )
    return null;
  const entries: [string, MemberParticipantSettings][] = [];
  for (const key of keys) {
    if (!isParticipantSettingsId(key) || !expectedEntryIds.has(key))
      return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value"))
      return null;
    const settings = parseMemberParticipantSettings(descriptor.value);
    if (!settings) return null;
    entries.push([key, settings]);
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(Object.fromEntries(entries));
}

/** Compare only owned forms, independent of jsonb/map/pronoun property ordering. */
export function equalCeremonyEnteredForms(
  a: CeremonyEnteredForms,
  b: CeremonyEnteredForms,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) && equalMemberParticipantSettings(a[key], b[key]),
    )
  );
}

/** Every remaining stored entry reserves one head increment for privacy erasure. */
export function canAdvanceCeremonyHead(
  headVersion: number,
  nextEntryCount: number,
  hasLabel: boolean,
): boolean {
  return (
    Number.isInteger(headVersion) &&
    headVersion >= 1 &&
    Number.isInteger(nextEntryCount) &&
    nextEntryCount >= 0 &&
    nextEntryCount <= RITUAL_V2_LIMITS.participants &&
    typeof hasLabel === "boolean" &&
    headVersion + 1 + nextEntryCount + (hasLabel ? 1 : 0) <=
      CEREMONY_MAX_REVISION
  );
}
