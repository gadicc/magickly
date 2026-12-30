import { CEREMONY_MAX_REVISION } from "../temples/ceremonyEnteredForms";
import {
  CEREMONY_LABEL_MAX_LENGTH,
  isCeremonyLabel,
} from "../temples/ceremonyLabels";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
  type CeremonyPin,
  parseCeremonyPin,
} from "../temples/ceremonyPayload";
import { isOfficerTimeZoneSyntax } from "../temples/officerCommands";
import { isParticipantSettingsId } from "../temples/participantSettings";
import {
  readRitualWireArrayUpTo,
  readRitualWireRecord,
  ritualWireKeys,
} from "./ritualReadContractV2";

export const CEREMONY_DISCOVERY_PAGE_SIZE = 50;
/** Published-revision date cursor; distinct from the admin list's mutable head date. */
export interface CeremonyDiscoveryCursor {
  readonly performanceInstantMs: number;
  readonly ceremonyId: string;
}
/** A verified artifact's selection scope. None of these client values grants access. */
export interface CeremonyDiscoveryRequest {
  readonly version: 1;
  readonly requestId: string;
  readonly expectedActorId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly expectedContentSha256: string;
  readonly locale: "en";
  readonly before: CeremonyDiscoveryCursor | null;
}
/** Current discovery presentation only; never persist the mutable human label. */
export interface CeremonyDiscoveryEntry extends CeremonyDiscoveryCursor {
  readonly revision: number;
  readonly payloadSha256: string;
  readonly timeZone: string;
  readonly label: string | null;
}
/** Exact echo of request scope, with no wording grant, lease or access deadline. */
export interface CeremonyDiscoveryScope {
  readonly version: 1;
  readonly requestId: string;
  readonly ownerId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly contentSha256: string;
  readonly locale: "en";
}
export type CeremonyDiscoveryResponse = CeremonyDiscoveryScope &
  (
    | {
        readonly kind: "available";
        readonly ceremonies: readonly CeremonyDiscoveryEntry[];
        readonly nextCursor: CeremonyDiscoveryCursor | null;
      }
    | {
        readonly kind:
          | "denied"
          | "authentication-required"
          | "temporarily-unavailable";
      }
  );
const scopeKeys = [
  "version",
  "requestId",
  "ownerId",
  "templeId",
  "ritualId",
  "contentSha256",
  "locale",
];
const hash = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const instant = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isSafeInteger(v) &&
  !Object.is(v, -0) &&
  v >= CEREMONY_MIN_INSTANT_MS &&
  v <= CEREMONY_MAX_INSTANT_MS;
function cursor(value: unknown): CeremonyDiscoveryCursor | null {
  const r = readRitualWireRecord(value);
  return ritualWireKeys(r, ["performanceInstantMs", "ceremonyId"]) &&
    instant(r.performanceInstantMs) &&
    isParticipantSettingsId(r.ceremonyId)
    ? Object.freeze({
        performanceInstantMs: r.performanceInstantMs,
        ceremonyId: r.ceremonyId,
      })
    : null;
}
const precedes = (a: CeremonyDiscoveryCursor, b: CeremonyDiscoveryCursor) =>
  a.performanceInstantMs < b.performanceInstantMs ||
  (a.performanceInstantMs === b.performanceInstantMs &&
    a.ceremonyId < b.ceremonyId);

/** Own one exact request without invoking data-property getters. */
export function parseCeremonyDiscoveryRequest(
  value: unknown,
): CeremonyDiscoveryRequest | null {
  try {
    const r = readRitualWireRecord(value);
    if (
      !ritualWireKeys(r, [
        "version",
        "requestId",
        "expectedActorId",
        "templeId",
        "ritualId",
        "expectedContentSha256",
        "locale",
        "before",
      ]) ||
      r.version !== 1 ||
      !isParticipantSettingsId(r.requestId) ||
      !isParticipantSettingsId(r.expectedActorId) ||
      !isParticipantSettingsId(r.templeId) ||
      !isParticipantSettingsId(r.ritualId) ||
      !hash(r.expectedContentSha256) ||
      r.locale !== "en"
    )
      return null;
    const before = r.before === null ? null : cursor(r.before);
    if (r.before !== null && !before) return null;
    return Object.freeze({
      version: 1,
      requestId: r.requestId,
      expectedActorId: r.expectedActorId,
      templeId: r.templeId,
      ritualId: r.ritualId,
      expectedContentSha256: r.expectedContentSha256,
      locale: "en",
      before,
    });
  } catch {
    return null;
  }
}
/** Validate SQL projections too: database label constraints are weaker than this contract. */
export function parseCeremonyDiscoveryEntry(
  value: unknown,
): CeremonyDiscoveryEntry | null {
  try {
    const r = readRitualWireRecord(value);
    if (
      !ritualWireKeys(r, [
        "ceremonyId",
        "revision",
        "payloadSha256",
        "performanceInstantMs",
        "timeZone",
        "label",
      ]) ||
      !isParticipantSettingsId(r.ceremonyId) ||
      typeof r.revision !== "number" ||
      !Number.isSafeInteger(r.revision) ||
      r.revision < 1 ||
      r.revision > CEREMONY_MAX_REVISION ||
      !hash(r.payloadSha256) ||
      !instant(r.performanceInstantMs) ||
      !isOfficerTimeZoneSyntax(r.timeZone) ||
      !isCeremonyLabel(r.label)
    )
      return null;
    return Object.freeze({
      ceremonyId: r.ceremonyId,
      revision: r.revision,
      payloadSha256: r.payloadSha256,
      performanceInstantMs: r.performanceInstantMs,
      timeZone: r.timeZone,
      label: r.label,
    });
  } catch {
    return null;
  }
}
/** Build an echo, never authorization. Only a fresh server service may issue a response. */
export function ceremonyDiscoveryScope(
  r: CeremonyDiscoveryRequest,
): CeremonyDiscoveryScope {
  return Object.freeze({
    version: 1,
    requestId: r.requestId,
    ownerId: r.expectedActorId,
    templeId: r.templeId,
    ritualId: r.ritualId,
    contentSha256: r.expectedContentSha256,
    locale: r.locale,
  });
}
/** Own a whole page atomically; malformed rows never become partial results. */
export function readCeremonyDiscoveryResponse(
  value: unknown,
  expected: CeremonyDiscoveryRequest,
): CeremonyDiscoveryResponse | null {
  try {
    const request = parseCeremonyDiscoveryRequest(expected),
      r = readRitualWireRecord(value);
    if (!request || !r) return null;
    const scope = ceremonyDiscoveryScope(request);
    if (
      !scopeKeys.every((k) => r[k] === scope[k as keyof CeremonyDiscoveryScope])
    )
      return null;
    if (
      ["denied", "authentication-required", "temporarily-unavailable"].includes(
        r.kind as string,
      )
    )
      return ritualWireKeys(r, [...scopeKeys, "kind"])
        ? Object.freeze({
            ...scope,
            kind: r.kind as
              | "denied"
              | "authentication-required"
              | "temporarily-unavailable",
          })
        : null;
    if (
      r.kind !== "available" ||
      !ritualWireKeys(r, [...scopeKeys, "kind", "ceremonies", "nextCursor"])
    )
      return null;
    const rows = readRitualWireArrayUpTo(
      r.ceremonies,
      CEREMONY_DISCOVERY_PAGE_SIZE,
    );
    if (!rows) return null;
    const ceremonies: CeremonyDiscoveryEntry[] = [],
      ids = new Set<string>();
    let previous = request.before;
    for (const value of rows) {
      const entry = parseCeremonyDiscoveryEntry(value);
      if (
        !entry ||
        ids.has(entry.ceremonyId) ||
        (previous && !precedes(entry, previous))
      )
        return null;
      ids.add(entry.ceremonyId);
      ceremonies.push(entry);
      previous = entry;
    }
    const nextCursor = r.nextCursor === null ? null : cursor(r.nextCursor),
      last = ceremonies.at(-1);
    if (
      r.nextCursor !== null &&
      (!nextCursor ||
        !last ||
        nextCursor.ceremonyId !== last.ceremonyId ||
        nextCursor.performanceInstantMs !== last.performanceInstantMs)
    )
      return null;
    return Object.freeze({
      ...scope,
      kind: "available",
      ceremonies: Object.freeze(ceremonies),
      nextCursor,
    });
  } catch {
    return null;
  }
}
/** Derive only a canonical pin from the owned scope/entry; selecting it still grants no access. */
export function ceremonyDiscoveryPin(
  scope: CeremonyDiscoveryScope,
  entry: CeremonyDiscoveryEntry,
): CeremonyPin | null {
  return parseCeremonyPin({
    templeId: scope.templeId,
    ritualId: scope.ritualId,
    contentSha256: scope.contentSha256,
    locale: scope.locale,
    ceremonyId: entry.ceremonyId,
    revision: entry.revision,
  });
}

// Three UTF-8 bytes per UTF-16 label unit bounds valid BMP text, escaping and
// astral pairs. Zone syntax is ASCII <=64; all remaining identities are fixed.
const utf8 = new TextEncoder();
const maximalEntry = {
  ceremonyId: "f".repeat(36),
  revision: CEREMONY_MAX_REVISION,
  payloadSha256: "f".repeat(64),
  performanceInstantMs: CEREMONY_MIN_INSTANT_MS,
  timeZone: "a".repeat(64),
  label: "界".repeat(CEREMONY_LABEL_MAX_LENGTH),
};
const maximumEntryBytes = Math.max(
  ...[CEREMONY_MIN_INSTANT_MS, CEREMONY_MAX_INSTANT_MS].map(
    (performanceInstantMs) =>
      utf8.encode(JSON.stringify({ ...maximalEntry, performanceInstantMs }))
        .byteLength,
  ),
);
const envelope = {
  version: 1,
  requestId: "f".repeat(36),
  ownerId: "f".repeat(36),
  templeId: "f".repeat(36),
  ritualId: "f".repeat(36),
  contentSha256: "f".repeat(64),
  locale: "en",
  kind: "available",
  ceremonies: [],
  nextCursor: {
    ceremonyId: "f".repeat(36),
    performanceInstantMs: CEREMONY_MIN_INSTANT_MS,
  },
};
export const CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES =
  utf8.encode(JSON.stringify(envelope)).byteLength +
  CEREMONY_DISCOVERY_PAGE_SIZE * maximumEntryBytes +
  CEREMONY_DISCOVERY_PAGE_SIZE -
  1;
