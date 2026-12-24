import { isUuidV7 } from "../lib/ids";
import type { PermissionTransportAcceptance } from "./permissionContract";
import {
  parseRitualBundleManifest,
  type RitualBundleManifestAnyV,
} from "./ritualBundleManifest";
import { parseRitualBundleManifestV2 } from "./ritualBundleManifestV2";
import type { RitualBundleIdentity } from "./ritualCheckContract";
import {
  parseRitualDeliveryRequestV3,
  parseRitualPermissionCheckRequestV4,
  parseRitualReadPermissionResponseV2,
  type RitualDeliveryRequestV3,
  type RitualPermissionCheckRequestV4,
  type RitualReadPermissionResponseV2,
  readRitualWireRecord,
  ritualReadTemporary,
  ritualWireKeys,
} from "./ritualReadContractV2";

/** New delivery envelope; no existing V1 decoder is widened to accept this. */
export interface RitualDeliveryResponseV3 {
  version: 3;
  requestId: string;
  ownerId: string;
  ritualId: string;
  routeAlias: string | null;
  permission: RitualReadPermissionResponseV2;
  bundle: null | {
    bundleId: string;
    manifestJson: string;
    manifestSha256: string;
  };
}
/** Check-only identity, never manifest proof or download readiness. */
export interface RitualPermissionCheckResponseV4
  extends Omit<RitualDeliveryResponseV3, "version" | "bundle"> {
  version: 4;
  bundle: RitualBundleIdentity | null;
}
/** Owned result after permission, descriptor, exact bytes and manifest binding checks. */
export interface AcceptedRitualDeliveryV3 {
  routeAlias: string | null;
  permission: RitualReadPermissionResponseV2;
  bundle: null | {
    bundleId: string;
    manifestJson: string;
    manifestSha256: string;
    manifest: RitualBundleManifestAnyV;
  };
}
/** A valid check does not prove that any manifest bytes were seen. */
export interface AcceptedRitualPermissionCheckV4 {
  routeAlias: string | null;
  permission: RitualReadPermissionResponseV2;
  bundle: RitualBundleIdentity | null;
}
const envelopeKeys = [
  "version",
  "requestId",
  "ownerId",
  "ritualId",
  "routeAlias",
  "permission",
  "bundle",
];
const acceptedTransport = (value: PermissionTransportAcceptance) =>
  value.status === 200 && value.sameOrigin === true && value.uncached === true;

/**
 * Adopt only the exact new protocol. Offered malformed bundles make the WHOLE
 * reply temporary; a valid grant with no bundle remains independent of readiness.
 * Every scalar returned after hashing is copied before the first await.
 */
export async function parseRitualDeliveryResponseV3(
  input: RitualDeliveryRequestV3,
  body: unknown,
  transport: PermissionTransportAcceptance,
  requestedRouteAlias: string | null = null,
): Promise<AcceptedRitualDeliveryV3 | null> {
  const request = parseRitualDeliveryRequestV3(input);
  if (!request) return null;
  const unavailable: AcceptedRitualDeliveryV3 = {
    routeAlias: null,
    permission: ritualReadTemporary(request),
    bundle: null,
  };
  try {
    if (!acceptedTransport(transport)) return unavailable;
    const row = readRitualWireRecord(body);
    if (
      !ritualWireKeys(row, envelopeKeys) ||
      row.version !== 3 ||
      row.requestId !== request.requestId ||
      row.ownerId !== request.expectedActorId ||
      row.ritualId !== request.ritualId ||
      (row.routeAlias !== null && row.routeAlias !== requestedRouteAlias)
    )
      return unavailable;
    const permission = parseRitualReadPermissionResponseV2(
      request,
      row.permission,
      transport,
    );
    if (!permission || permission.kind === "temporarily-unavailable")
      return unavailable;
    const routeAlias =
      typeof row.routeAlias === "string" ? row.routeAlias : null;
    if (row.bundle === null) return { routeAlias, permission, bundle: null };
    if (
      permission.kind !== "granted" ||
      permission.rendered.kind !== "available"
    )
      return unavailable;
    const bundle = readRitualWireRecord(row.bundle);
    if (
      !ritualWireKeys(bundle, ["bundleId", "manifestJson", "manifestSha256"]) ||
      typeof bundle.bundleId !== "string" ||
      typeof bundle.manifestJson !== "string" ||
      typeof bundle.manifestSha256 !== "string"
    )
      return unavailable;
    const { bundleId, manifestJson, manifestSha256 } = bundle;
    const descriptor = permission.rendered.descriptor;
    const expected = { bundleId, ritualId: request.ritualId, manifestSha256 };
    const manifest =
      descriptor.outputFormatVersion === "1"
        ? await parseRitualBundleManifest(manifestJson, {
            ...expected,
            descriptor,
          })
        : await parseRitualBundleManifestV2(manifestJson, {
            ...expected,
            descriptor,
          });
    return manifest
      ? {
          routeAlias,
          permission,
          bundle: {
            bundleId: manifest.bundleId,
            manifestJson,
            manifestSha256,
            manifest,
          },
        }
      : unavailable;
  } catch {
    return unavailable;
  }
}

/** Strict identity-only check; a version/profile mismatch cannot renew or revoke. */
export function parseRitualPermissionCheckResponseV4(
  input: RitualPermissionCheckRequestV4,
  body: unknown,
  transport: PermissionTransportAcceptance,
  requestedRouteAlias: string | null = null,
): AcceptedRitualPermissionCheckV4 | null {
  const request = parseRitualPermissionCheckRequestV4(input);
  if (!request) return null;
  const unavailable: AcceptedRitualPermissionCheckV4 = {
    routeAlias: null,
    permission: ritualReadTemporary(request),
    bundle: null,
  };
  try {
    if (!acceptedTransport(transport)) return unavailable;
    const row = readRitualWireRecord(body);
    if (
      !ritualWireKeys(row, envelopeKeys) ||
      row.version !== 4 ||
      row.requestId !== request.requestId ||
      row.ownerId !== request.expectedActorId ||
      row.ritualId !== request.ritualId ||
      (row.routeAlias !== null && row.routeAlias !== requestedRouteAlias)
    )
      return unavailable;
    const permission = parseRitualReadPermissionResponseV2(
      request,
      row.permission,
      transport,
    );
    if (!permission || permission.kind === "temporarily-unavailable")
      return unavailable;
    const routeAlias =
      typeof row.routeAlias === "string" ? row.routeAlias : null;
    if (row.bundle === null) return { routeAlias, permission, bundle: null };
    if (
      permission.kind !== "granted" ||
      permission.rendered.kind !== "available"
    )
      return unavailable;
    const bundle = readRitualWireRecord(row.bundle);
    if (
      !ritualWireKeys(bundle, ["bundleId", "manifestSha256"]) ||
      !isUuidV7(bundle.bundleId) ||
      bundle.bundleId !== bundle.bundleId.toLowerCase() ||
      typeof bundle.manifestSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(bundle.manifestSha256)
    )
      return unavailable;
    return {
      routeAlias,
      permission,
      bundle: {
        bundleId: bundle.bundleId,
        manifestSha256: bundle.manifestSha256,
      },
    };
  } catch {
    return unavailable;
  }
}
