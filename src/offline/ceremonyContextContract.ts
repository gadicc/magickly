import type { RitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { isWellFormedRitualText } from "../doc/ritualUnicode";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  type CeremonyPin,
  ceremonyPayloadMaxBytes,
  parseCeremonyPin,
  readCeremonyTombstoneJson,
} from "../temples/ceremonyPayload";
import { isParticipantSettingsId } from "../temples/participantSettings";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "./lease";
import { readRitualWireRecord, ritualWireKeys } from "./ritualReadContractV2";

/** Select one immutable publication. The account epoch stays in local pending memory. */
export interface CeremonyContextRequest {
  readonly version: 1;
  readonly requestId: string;
  readonly expectedActorId: string;
  readonly pin: CeremonyPin;
  readonly expectedPayloadSha256: string;
}
/** Scope is an echo of an owned request, never proof of authority by itself. */
export interface CeremonyContextResponseScope {
  readonly version: 1;
  readonly requestId: string;
  readonly ownerId: string;
  readonly pin: CeremonyPin;
  readonly payloadSha256: string;
}
/** Independent authority for these values only; it grants no content, assets or editing. */
export interface CeremonyContextAuthorization {
  readonly version: 1;
  readonly leaseId: string;
  readonly ownerId: string;
  readonly pin: CeremonyPin;
  readonly payloadSha256: string;
  readonly checkedAtMs: number;
  readonly expiresAtMs: number;
  readonly respondedAtMs: number;
}
export type CeremonyContextResponse = CeremonyContextResponseScope &
  (
    | {
        readonly kind: "available";
        readonly source: string;
        readonly authorization: CeremonyContextAuthorization;
      }
    | { readonly kind: "withdrawn"; readonly tombstoneJson: string }
    | {
        readonly kind:
          | "denied"
          | "authentication-required"
          | "temporarily-unavailable";
      }
  );
/** The verified-bundle consumer establishes schema provenance; transport checks this explicit identity. */
export interface CeremonyContextContentBinding {
  readonly contentSha256: string;
  readonly schema: RitualParticipantBindingSchema;
}
/** Matches the retained-payload SQL cap; this is not a per-role limit. */
export const CEREMONY_CONTEXT_SOURCE_MAX_BYTES =
  2 * RITUAL_V2_LIMITS.sourceBytes;
export const CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES = 4096;
/** Canonical JSON is embedded as a string, whose escaping can double its bytes. */
export const CEREMONY_CONTEXT_RESPONSE_MAX_BYTES =
  2 * CEREMONY_CONTEXT_SOURCE_MAX_BYTES + CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES;
const utf8 = new TextEncoder();
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const instant = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0);
const samePin = (a: CeremonyPin, b: CeremonyPin) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Own exact scalar identities and a canonical pin without invoking property getters. */
export function parseCeremonyContextRequest(
  value: unknown,
): CeremonyContextRequest | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "requestId",
        "expectedActorId",
        "pin",
        "expectedPayloadSha256",
      ]) ||
      row.version !== 1 ||
      !isParticipantSettingsId(row.requestId) ||
      !isParticipantSettingsId(row.expectedActorId) ||
      !hash(row.expectedPayloadSha256)
    )
      return null;
    const pin = parseCeremonyPin(row.pin);
    return pin
      ? Object.freeze({
          version: 1,
          requestId: row.requestId,
          expectedActorId: row.expectedActorId,
          pin,
          expectedPayloadSha256: row.expectedPayloadSha256,
        })
      : null;
  } catch {
    return null;
  }
}

/** Minimal request scope; callers still obtain fresh SQL authority before issuing any kind. */
export function ceremonyContextResponseScope(
  request: CeremonyContextRequest,
): CeremonyContextResponseScope {
  return Object.freeze({
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    pin: request.pin,
    payloadSha256: request.expectedPayloadSha256,
  });
}

/** Bound the wire envelope separately from canonical payload bytes. Requires a module-owned schema. */
export function ceremonyContextResponseMaxBytes(
  schema: RitualParticipantBindingSchema,
): number {
  return Math.min(
    CEREMONY_CONTEXT_RESPONSE_MAX_BYTES,
    Math.max(
      CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES,
      2 * ceremonyPayloadMaxBytes(schema) + CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES,
    ),
  );
}
/** Own structural grant data only; no transport or current-access acceptance is minted. */
export function readCeremonyContextAuthorization(
  value: unknown,
  expected: Pick<
    CeremonyContextResponseScope,
    "ownerId" | "pin" | "payloadSha256"
  >,
): CeremonyContextAuthorization | null {
  try {
    const scope = readRitualWireRecord(expected);
    if (
      !ritualWireKeys(scope, ["ownerId", "pin", "payloadSha256"]) ||
      !isParticipantSettingsId(scope.ownerId) ||
      !hash(scope.payloadSha256)
    )
      return null;
    const expectedPin = parseCeremonyPin(scope.pin);
    if (!expectedPin) return null;
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "leaseId",
        "ownerId",
        "pin",
        "payloadSha256",
        "checkedAtMs",
        "expiresAtMs",
        "respondedAtMs",
      ]) ||
      row.version !== 1 ||
      !isParticipantSettingsId(row.leaseId) ||
      row.ownerId !== scope.ownerId ||
      row.payloadSha256 !== scope.payloadSha256 ||
      !instant(row.checkedAtMs) ||
      !instant(row.expiresAtMs) ||
      !instant(row.respondedAtMs) ||
      row.respondedAtMs < row.checkedAtMs ||
      row.respondedAtMs >= row.expiresAtMs ||
      row.expiresAtMs - row.checkedAtMs !== OFFLINE_AUTHORIZATION_WINDOW_MS
    )
      return null;
    const pin = parseCeremonyPin(row.pin);
    return pin && samePin(pin, expectedPin)
      ? Object.freeze({
          version: 1,
          leaseId: row.leaseId,
          ownerId: scope.ownerId,
          pin,
          payloadSha256: scope.payloadSha256,
          checkedAtMs: row.checkedAtMs,
          expiresAtMs: row.expiresAtMs,
          respondedAtMs: row.respondedAtMs,
        })
      : null;
  } catch {
    return null;
  }
}

/** Closed structural envelope only. Available values still require exact hash/schema/content transport validation. */
export function readCeremonyContextEnvelope(
  value: unknown,
  input: CeremonyContextRequest,
): CeremonyContextResponse | null {
  try {
    const request = parseCeremonyContextRequest(input),
      row = readRitualWireRecord(value);
    if (!request || !row) return null;
    const scope = ceremonyContextResponseScope(request),
      pin = parseCeremonyPin(row.pin);
    if (
      row.version !== 1 ||
      row.requestId !== scope.requestId ||
      row.ownerId !== scope.ownerId ||
      row.payloadSha256 !== scope.payloadSha256 ||
      !pin ||
      !samePin(pin, scope.pin)
    )
      return null;
    const base = ["version", "requestId", "ownerId", "pin", "payloadSha256"];
    if (row.kind === "available") {
      if (
        !ritualWireKeys(row, [...base, "kind", "source", "authorization"]) ||
        typeof row.source !== "string" ||
        row.source.length > CEREMONY_CONTEXT_SOURCE_MAX_BYTES ||
        !isWellFormedRitualText(row.source) ||
        utf8.encode(row.source).byteLength > CEREMONY_CONTEXT_SOURCE_MAX_BYTES
      )
        return null;
      const grant = readCeremonyContextAuthorization(row.authorization, {
        ownerId: scope.ownerId,
        pin: scope.pin,
        payloadSha256: scope.payloadSha256,
      });
      return grant
        ? Object.freeze({
            ...scope,
            kind: "available",
            source: row.source,
            authorization: grant,
          })
        : null;
    }
    if (row.kind === "withdrawn") {
      if (!ritualWireKeys(row, [...base, "kind", "tombstoneJson"])) return null;
      const tombstone = readCeremonyTombstoneJson(row.tombstoneJson, scope.pin);
      return tombstone?.payloadSha256 === scope.payloadSha256
        ? Object.freeze({
            ...scope,
            kind: "withdrawn",
            tombstoneJson: row.tombstoneJson as string,
          })
        : null;
    }
    if (
      row.kind === "denied" ||
      row.kind === "authentication-required" ||
      row.kind === "temporarily-unavailable"
    ) {
      return ritualWireKeys(row, [...base, "kind"])
        ? Object.freeze({ ...scope, kind: row.kind })
        : null;
    }
    return null;
  } catch {
    return null;
  }
}
