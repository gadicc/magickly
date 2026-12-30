import type { PermissionReply } from "./lease";
import {
  type PermissionTransportAcceptance,
  parseRitualPermissionRequest,
  parseRitualPermissionResponse,
  type RitualPermissionRequestV1,
  type RitualRenderDescriptorV1,
} from "./permissionContract";
import {
  canDeliverRitualOutputV1,
  RITUAL_READER_V2_CONTRACTS,
  type RitualCapabilitiesV1,
} from "./ritualCapabilities";

export { RITUAL_READER_V2_CONTRACTS } from "./ritualCapabilities";

/** Profile 2 only; never substitute this into an existing V1 slot. */
export interface RitualRenderDescriptorV2 {
  descriptorSha256: string;
  contentSha256: string;
  outputFormat: "json-rich-text";
  outputFormatVersion: "2";
}
/** New permission envelopes may select either exact supported output pair. */
export type RitualRenderDescriptorAnyV =
  | RitualRenderDescriptorV1
  | RitualRenderDescriptorV2;

/** Expected-account claims only; actual session authentication remains server-owned. */
export interface RitualDeliveryRequestV3 {
  version: 3;
  requestId: string;
  expectedActorId: string;
  ritualId: string;
}
/** Check-only request; no manifest proof follows from its reply. */
export interface RitualPermissionCheckRequestV4 {
  version: 4;
  requestId: string;
  expectedActorId: string;
  ritualId: string;
}
/** New tagged request versions remain distinct from the old request DTO. */
export type RitualReadRequest =
  | RitualDeliveryRequestV3
  | RitualPermissionCheckRequestV4;

/** Uniformly versioned permission; the authorization grant itself stays V1. */
export type RitualReadPermissionResponseV2 = { version: 2 } & (
  | (Extract<PermissionReply, { kind: "granted" }> & {
      rendered:
        | { kind: "available"; descriptor: RitualRenderDescriptorAnyV }
        | { kind: "temporarily-unavailable" };
      editor: { currentRevisionId: string; parentVersion: number } | null;
    })
  | Exclude<PermissionReply, { kind: "granted" }>
);

/**
 * Own a small DTO's data properties without invoking accessors or reading them
 * twice. Wire-specific callers still enforce their exact keys and value bounds.
 */
export function readRitualWireRecord(
  value: unknown,
): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length > 16) return null;
  const entries: [string, unknown][] = [];
  for (const key of keys) {
    if (typeof key !== "string") return null;
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property?.enumerable || !("value" in property)) return null;
    entries.push([key, property.value]);
  }
  return Object.fromEntries(entries);
}
/** Own an exact dense plain array without invoking accessors. Callers bound the expected length. */
export function readRitualWireArray(
  value: unknown,
  length: number,
): readonly unknown[] | null {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length !== length ||
    Reflect.ownKeys(value).length !== length + 1
  )
    return null;
  const entries: unknown[] = [];
  for (let i = 0; i < length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor?.enumerable || !("value" in descriptor)) return null;
    entries.push(descriptor.value);
  }
  return entries;
}
/** Own a bounded dense plain array; check the length before allocating an own-key list. */
export function readRitualWireArrayUpTo(
  value: unknown,
  max: number,
): readonly unknown[] | null {
  try {
    if (
      !Number.isSafeInteger(max) ||
      max < 0 ||
      Object.is(max, -0) ||
      !Array.isArray(value)
    )
      return null;
    const length = Object.getOwnPropertyDescriptor(value, "length")?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > max)
      return null;
    const entries = readRitualWireArray(value, length);
    return entries ? Object.freeze(entries) : null;
  } catch {
    return null;
  }
}

/** Exact shape check for an already owned, plain record. */
export function ritualWireKeys(
  row: Record<string, unknown> | null,
  keys: readonly string[],
): row is Record<string, unknown> {
  return (
    !!row &&
    Object.keys(row).length === keys.length &&
    keys.every((key) => Object.hasOwn(row, key))
  );
}
const descriptorKeys = [
  "descriptorSha256",
  "contentSha256",
  "outputFormat",
  "outputFormatVersion",
];
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** Own one exact supported descriptor, without assigning permission or readiness. */
export function parseRitualRenderDescriptorAnyV(
  value: unknown,
): RitualRenderDescriptorAnyV | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, descriptorKeys) ||
      !hash(row.descriptorSha256) ||
      !hash(row.contentSha256) ||
      row.outputFormat !== "json-rich-text" ||
      (row.outputFormatVersion !== "1" && row.outputFormatVersion !== "2")
    )
      return null;
    return {
      descriptorSha256: row.descriptorSha256,
      contentSha256: row.contentSha256,
      outputFormat: row.outputFormat,
      outputFormatVersion: row.outputFormatVersion,
    };
  } catch {
    return null;
  }
}

function request<V extends 3 | 4>(
  value: unknown,
  version: V,
): ({ version: V } & Omit<RitualPermissionRequestV1, "version">) | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "requestId",
        "expectedActorId",
        "ritualId",
      ]) ||
      row.version !== version
    )
      return null;
    const bound = parseRitualPermissionRequest({ ...row, version: 1 });
    return bound && { ...bound, version };
  } catch {
    return null;
  }
}
/** Validate a delivery request without erasing its protocol discriminator. */
export function parseRitualDeliveryRequestV3(
  value: unknown,
): RitualDeliveryRequestV3 | null {
  return request(value, 3);
}
/** Validate a check-only request without erasing its protocol discriminator. */
export function parseRitualPermissionCheckRequestV4(
  value: unknown,
): RitualPermissionCheckRequestV4 | null {
  return request(value, 4);
}

/** Explicit projection after new request validation; never infer authentication. */
export function ritualReadRequestBinding(
  value: RitualReadRequest,
): RitualPermissionRequestV1 | null {
  try {
    const row = readRitualWireRecord(value);
    const checked =
      row?.version === 3
        ? request(row, 3)
        : row?.version === 4
          ? request(row, 4)
          : null;
    return checked && { ...checked, version: 1 };
  } catch {
    return null;
  }
}
/** Safe bound temporary result; it neither renews nor revokes a downloaded copy. */
export function ritualReadTemporary(
  request: RitualReadRequest,
): RitualReadPermissionResponseV2 {
  return {
    version: 2,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "temporarily-unavailable",
  };
}

/**
 * Reuse the unchanged V1 grant/editor rules after copying the new wire object.
 * Output compatibility is additional validation, never authorization. A malformed
 * envelope is temporary; only a fully validated explicit denial can revoke.
 */
export function parseRitualReadPermissionResponseV2(
  input: RitualReadRequest,
  body: unknown,
  transport: PermissionTransportAcceptance,
): RitualReadPermissionResponseV2 | null {
  const binding = ritualReadRequestBinding(input);
  if (!binding) return null;
  const base = {
    version: 2 as const,
    requestId: binding.requestId,
    ownerId: binding.expectedActorId,
    ritualId: binding.ritualId,
  };
  const temporary = { ...base, kind: "temporarily-unavailable" as const };
  try {
    const row = readRitualWireRecord(body);
    if (!row) return temporary;
    const granted = row.kind === "granted";
    const keys = ["version", "requestId", "ownerId", "ritualId", "kind"];
    if (
      !ritualWireKeys(
        row,
        granted ? [...keys, "grant", "rendered", "editor"] : keys,
      ) ||
      row.version !== 2
    )
      return temporary;
    const grant = granted ? readRitualWireRecord(row.grant) : undefined;
    const editor =
      granted && row.editor !== null ? readRitualWireRecord(row.editor) : null;
    const rendered = granted ? readRitualWireRecord(row.rendered) : null;
    if (granted && (!grant || (row.editor !== null && !editor) || !rendered))
      return temporary;
    const old = parseRitualPermissionResponse(
      binding,
      {
        ...row,
        version: 1,
        ...(granted
          ? { grant, editor, rendered: { kind: "temporarily-unavailable" } }
          : {}),
      },
      transport,
    );
    if (!old) return temporary;
    switch (old.kind) {
      case "denied":
      case "authentication-required":
      case "temporarily-unavailable":
        return { ...base, kind: old.kind };
      case "granted": {
        if (
          ritualWireKeys(rendered, ["kind"]) &&
          rendered.kind === "temporarily-unavailable"
        )
          return {
            ...base,
            kind: old.kind,
            grant: old.grant,
            editor: old.editor,
            rendered: { kind: "temporarily-unavailable" },
          };
        if (
          !ritualWireKeys(rendered, ["kind", "descriptor"]) ||
          rendered.kind !== "available" ||
          (old.grant.sourceEdit && old.editor === null)
        )
          return temporary;
        const descriptor = parseRitualRenderDescriptorAnyV(rendered.descriptor);
        if (!descriptor) return temporary;
        return {
          ...base,
          kind: old.kind,
          grant: old.grant,
          editor: old.editor,
          rendered: { kind: "available", descriptor },
        };
      }
      default:
        // Any future unhandled kind stays temporary rather than acquiring authority.
        return temporary;
    }
  } catch {
    return temporary;
  }
}

/**
 * Only a compatible route body and an explicit client offer permit profile 2.
 */
export function canDeliverRitualReadOutput(
  capabilities: RitualCapabilitiesV1,
  descriptor: { outputFormat: unknown; outputFormatVersion: unknown },
  bodyVersion: 1 | 2 | 3 | 4,
): boolean {
  const { outputFormat, outputFormatVersion } = descriptor;
  if (![1, 2, 3, 4].includes(bodyVersion)) return false;
  if (outputFormatVersion === "1")
    return canDeliverRitualOutputV1(capabilities, {
      outputFormat,
      outputFormatVersion,
    });
  return (
    (bodyVersion === 3 || bodyVersion === 4) &&
    outputFormat === "json-rich-text" &&
    outputFormatVersion === "2" &&
    RITUAL_READER_V2_CONTRACTS.every((contract) =>
      capabilities.contracts.includes(contract),
    )
  );
}
