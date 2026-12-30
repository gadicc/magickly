import { parseUniqueRitualJson } from "../doc/ritualJson";
import {
  type RitualParticipantBindingRequirement,
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "../doc/ritualParticipantBindings";
import {
  type EnglishParticipantPronouns,
  parseEnglishParticipantPronouns,
  parseEnglishParticipantTitle,
} from "../doc/ritualParticipantComponents";
import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { isOfficerTimeZone, isOfficerTimeZoneSyntax } from "./officerCommands";
import { isParticipantSettingsId } from "./participantSettings";

/** Exact private reading identity, never a content or ceremony access grant. */
export interface CeremonyPin {
  readonly templeId: string;
  readonly ceremonyId: string;
  readonly revision: number;
  readonly ritualId: string;
  readonly contentSha256: string;
  readonly locale: "en";
}
/** A single selected source; missing components use the document, not another source. */
export type CeremonyBinding =
  | { readonly kind: "fallback" }
  | {
      readonly kind: "value";
      readonly title?: string | null;
      readonly pronouns?: EnglishParticipantPronouns | null;
    };
export interface CeremonyRole {
  readonly role: string;
  readonly needs: { readonly title: boolean; readonly grammar: boolean };
  readonly binding: CeremonyBinding;
}
/** Canonical immutable values only; member/guest identity and redaction lineage stay server-only. */
export interface CeremonyPayload {
  readonly version: 1;
  readonly pin: CeremonyPin;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
  /** Generated once by the publisher; deletion must remove it with the value payload. */
  readonly nonce: string;
  readonly roles: readonly CeremonyRole[];
}
/** Minimal withdrawn-copy identity, containing neither forms nor their deleted nonce. */
export interface CeremonyTombstone {
  readonly version: 1;
  readonly kind: "withdrawn";
  readonly pin: CeremonyPin;
  readonly payloadSha256: string;
}
export const CEREMONY_MIN_INSTANT_MS = -62_135_596_800_000;
export const CEREMONY_MAX_INSTANT_MS = 253_402_300_799_999;
const maxRevision = 2_147_483_647;
const utf8 = new TextEncoder();
const payloads = new WeakSet<object>();
const tombstones = new WeakSet<object>();
const pinKeys = [
  "templeId",
  "ceremonyId",
  "revision",
  "ritualId",
  "contentSha256",
  "locale",
];
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** Own canonical scope fields without aliases, extra identifiers or caller key order. */
export function parseCeremonyPin(value: unknown): CeremonyPin | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, pinKeys) ||
    !isParticipantSettingsId(row.templeId) ||
    !isParticipantSettingsId(row.ceremonyId) ||
    !isParticipantSettingsId(row.ritualId) ||
    !Number.isSafeInteger(row.revision) ||
    (row.revision as number) < 1 ||
    (row.revision as number) > maxRevision ||
    !hash(row.contentSha256) ||
    row.locale !== "en"
  )
    return null;
  return Object.freeze({
    templeId: row.templeId,
    ceremonyId: row.ceremonyId,
    revision: row.revision as number,
    ritualId: row.ritualId,
    contentSha256: row.contentSha256,
    locale: "en",
  });
}
const samePin = (a: CeremonyPin, b: CeremonyPin) =>
  pinKeys.every(
    (key) => a[key as keyof CeremonyPin] === b[key as keyof CeremonyPin],
  );

function binding(
  value: unknown,
  needs: RitualParticipantBindingRequirement,
  normalize: boolean,
): CeremonyBinding | null {
  const row = readRitualWireRecord(value);
  if (ritualWireKeys(row, ["kind"]) && row.kind === "fallback")
    return Object.freeze({ kind: "fallback" });
  if (
    !ritualWireKeys(row, [
      "kind",
      ...(needs.title ? ["title"] : []),
      ...(needs.grammar ? ["pronouns"] : []),
    ]) ||
    row.kind !== "value"
  )
    return null;
  const title =
    needs.title && row.title !== null
      ? parseEnglishParticipantTitle(row.title)
      : null;
  const pronouns =
    needs.grammar && row.pronouns !== null
      ? parseEnglishParticipantPronouns(row.pronouns)
      : null;
  if (
    (needs.title && row.title !== null && title === null) ||
    (needs.grammar && row.pronouns !== null && pronouns === null)
  )
    return null;
  if (title === null && pronouns === null)
    return normalize ? Object.freeze({ kind: "fallback" }) : null;
  return Object.freeze({
    kind: "value",
    ...(needs.title ? { title } : {}),
    ...(needs.grammar ? { pronouns } : {}),
  });
}
function roles(
  value: unknown,
  schema: RitualParticipantBindingSchema,
  normalize: boolean,
): readonly CeremonyRole[] | null {
  const input = readRitualWireArray(value, schema.roles.length);
  if (!input) return null;
  const result: CeremonyRole[] = [];
  for (let i = 0; i < input.length; i++) {
    const required = schema.roles[i],
      row = readRitualWireRecord(input[i]);
    if (
      !ritualWireKeys(row, ["role", "needs", "binding"]) ||
      row.role !== required.role
    )
      return null;
    const declared = readRitualWireRecord(row.needs);
    if (
      !ritualWireKeys(declared, ["title", "grammar"]) ||
      declared.title !== required.title ||
      declared.grammar !== required.grammar
    )
      return null;
    const selected = binding(row.binding, required, normalize);
    if (!selected) return null;
    result.push(
      Object.freeze({
        role: required.role,
        needs: Object.freeze({
          title: required.title,
          grammar: required.grammar,
        }),
        binding: selected,
      }),
    );
  }
  return Object.freeze(result);
}
const maximumPin = {
  templeId: "ffffffff-ffff-7fff-bfff-ffffffffffff",
  ceremonyId: "ffffffff-ffff-7fff-bfff-ffffffffffff",
  revision: maxRevision,
  ritualId: "ffffffff-ffff-7fff-bfff-ffffffffffff",
  contentSha256: "f".repeat(64),
  locale: "en",
};
/** Bound exact canonical UTF8 bytes using actual owned roles and the existing visible-form limits. */
export function ceremonyPayloadMaxBytes(
  schema: RitualParticipantBindingSchema,
): number {
  serializeRitualParticipantBindingSchema(schema);
  let units = 0;
  const maximumRoles = schema.roles.map(({ role, title, grammar }) => {
    units += (title ? 256 : 0) + (grammar ? 5 * 256 : 0);
    return {
      role,
      needs: { title, grammar },
      binding: {
        kind: "value",
        ...(title ? { title: "" } : {}),
        ...(grammar
          ? {
              pronouns: {
                subject: "",
                object: "",
                possessiveDeterminer: "",
                possessivePronoun: "",
                reflexive: "",
                verbAgreement: "singular-verb",
              },
            }
          : {}),
      },
    };
  });
  return (
    utf8.encode(
      JSON.stringify({
        version: 1,
        pin: maximumPin,
        performanceInstantMs: CEREMONY_MIN_INSTANT_MS,
        timeZone: "A".repeat(64),
        nonce: "f".repeat(64),
        roles: maximumRoles,
      }),
    ).byteLength +
    units * 3
  );
}
function candidate(
  value: unknown,
  schema: RitualParticipantBindingSchema,
  normalize: boolean,
): CeremonyPayload | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, [
      "version",
      "pin",
      "performanceInstantMs",
      "timeZone",
      "nonce",
      "roles",
    ]) ||
    row.version !== 1
  )
    return null;
  const pin = parseCeremonyPin(row.pin),
    instant = row.performanceInstantMs;
  if (
    !pin ||
    typeof instant !== "number" ||
    !Number.isSafeInteger(instant) ||
    instant < CEREMONY_MIN_INSTANT_MS ||
    instant > CEREMONY_MAX_INSTANT_MS ||
    !(normalize
      ? isOfficerTimeZone(row.timeZone)
      : isOfficerTimeZoneSyntax(row.timeZone)) ||
    !hash(row.nonce)
  )
    return null;
  const selected = roles(row.roles, schema, normalize);
  if (!selected) return null;
  return Object.freeze({
    version: 1,
    pin,
    performanceInstantMs: instant === 0 ? 0 : instant,
    timeZone: row.timeZone as string,
    nonce: row.nonce,
    roles: selected,
  });
}
/** Normalize builder input, checking the server's full named-zone policy and every required component. */
export function createCeremonyPayload(
  value: unknown,
  schema: RitualParticipantBindingSchema,
): CeremonyPayload | null {
  try {
    const limit = ceremonyPayloadMaxBytes(schema),
      parsed = candidate(value, schema, true);
    if (!parsed || utf8.encode(JSON.stringify(parsed)).byteLength > limit)
      return null;
    payloads.add(parsed);
    return parsed;
  } catch {
    return null;
  }
}
/**
 * Accept exact canonical bytes for the expected pin. Caller derives schema from
 * the same verified artifact; this parser does not authorize that artifact.
 * Zone syntax deliberately does not consult the reader's time-zone database.
 */
export function readCeremonyPayloadJson(
  source: unknown,
  schema: RitualParticipantBindingSchema,
  expectedPin: CeremonyPin,
): CeremonyPayload | null {
  try {
    const limit = ceremonyPayloadMaxBytes(schema),
      expected = parseCeremonyPin(expectedPin);
    if (
      !expected ||
      typeof source !== "string" ||
      source.length > limit ||
      utf8.encode(source).byteLength > limit
    )
      return null;
    const parsed = candidate(parseUniqueRitualJson(source), schema, false);
    if (
      !parsed ||
      !samePin(parsed.pin, expected) ||
      JSON.stringify(parsed) !== source
    )
      return null;
    payloads.add(parsed);
    return parsed;
  } catch {
    return null;
  }
}
/** True for this module's validated payload objects, not a hash or access grant. */
export function isOwnedCeremonyPayload(
  value: unknown,
): value is CeremonyPayload {
  return value !== null && typeof value === "object" && payloads.has(value);
}

/** Exact UTF8 hash input; only this module's frozen validated values can be serialized. */
export function serializeCeremonyPayload(payload: CeremonyPayload): string {
  if (!payloads.has(payload))
    throw new TypeError("Unvalidated ceremony payload");
  return JSON.stringify(payload);
}
function tombstone(value: unknown): CeremonyTombstone | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, ["version", "kind", "pin", "payloadSha256"]) ||
    row.version !== 1 ||
    row.kind !== "withdrawn" ||
    !hash(row.payloadSha256)
  )
    return null;
  const pin = parseCeremonyPin(row.pin);
  return pin
    ? Object.freeze({
        version: 1,
        kind: "withdrawn",
        pin,
        payloadSha256: row.payloadSha256,
      })
    : null;
}
/** Own minimal withdrawn-copy metadata without retaining any deleted value or nonce. */
export function createCeremonyTombstone(
  value: unknown,
): CeremonyTombstone | null {
  try {
    const parsed = tombstone(value);
    if (parsed) tombstones.add(parsed);
    return parsed;
  } catch {
    return null;
  }
}
/** Read canonical tombstone metadata for an exact already-selected ceremony scope. */
export function readCeremonyTombstoneJson(
  source: unknown,
  expectedPin: CeremonyPin,
): CeremonyTombstone | null {
  try {
    const limit = utf8.encode(
      JSON.stringify({
        version: 1,
        kind: "withdrawn",
        pin: maximumPin,
        payloadSha256: "f".repeat(64),
      }),
    ).byteLength;
    const expected = parseCeremonyPin(expectedPin);
    if (
      !expected ||
      typeof source !== "string" ||
      source.length > limit ||
      utf8.encode(source).byteLength > limit
    )
      return null;
    const parsed = tombstone(parseUniqueRitualJson(source));
    if (
      !parsed ||
      !samePin(parsed.pin, expected) ||
      JSON.stringify(parsed) !== source
    )
      return null;
    tombstones.add(parsed);
    return parsed;
  } catch {
    return null;
  }
}
/** Canonical tombstone bytes carry no authority to renew the withdrawn payload. */
export function serializeCeremonyTombstone(value: CeremonyTombstone): string {
  if (!tombstones.has(value))
    throw new TypeError("Unvalidated ceremony tombstone");
  return JSON.stringify(value);
}
