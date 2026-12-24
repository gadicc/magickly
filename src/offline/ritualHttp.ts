import "server-only";

import { isUuidV7 } from "../lib/ids";
import type {
  RitualPermissionRequestV1,
  RitualPermissionResponseV1,
  RitualRenderDescriptorV1,
} from "./permissionContract";
import { parseRitualPermissionRequest } from "./permissionContract";
import type { AuthorizedRitualBundleAsset } from "./readRitualBundleAsset";
import type { RitualBundleManifestAnyV } from "./ritualBundleManifest";
import {
  canDeliverRitualOutputV1,
  parseRitualCapabilitiesHeader,
  RITUAL_CAPABILITIES_HEADER,
  type RitualCapabilitiesV1,
} from "./ritualCapabilities";
import {
  parseRitualPermissionCheckRequest,
  type RitualPermissionCheckResponseV2,
} from "./ritualCheckContract";
import type { RitualDeliveryResponseV1 } from "./ritualDeliveryContract";
import type {
  RitualDeliveryResponseV3,
  RitualPermissionCheckResponseV4,
} from "./ritualDeliveryV3Contract";
import {
  canDeliverRitualReadOutput,
  parseRitualDeliveryRequestV3,
  parseRitualPermissionCheckRequestV4,
  parseRitualRenderDescriptorAnyV,
  type RitualDeliveryRequestV3,
  type RitualPermissionCheckRequestV4,
  type RitualReadPermissionResponseV2,
  type RitualReadRequest,
  type RitualRenderDescriptorV2,
} from "./ritualReadContractV2";
import type {
  RitualBundleAssetReadRequest,
  RitualBundleReadRequest,
  SqlRitualBundleManifest,
} from "./sqlRitualBundleReads";

const MAX_PERMISSION_REQUEST_BYTES = 4096;
const privateHeaders = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
});

export interface RitualHttpServices {
  resolveRouteAlias(alias: string): Promise<string | null>;
  checkPermission(input: unknown): Promise<RitualPermissionResponseV1 | null>;
  getManifest(
    input: RitualBundleReadRequest,
  ): Promise<SqlRitualBundleManifest | null>;
  readAsset(
    input: RitualBundleAssetReadRequest,
    signal: AbortSignal,
  ): Promise<AuthorizedRitualBundleAsset | null>;
}

async function boundedJson(request: Request): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (
    length !== null &&
    (!/^\d+$/.test(length) || Number(length) > MAX_PERMISSION_REQUEST_BYTES)
  )
    throw new Error("invalid");
  if (!request.body) throw new Error("invalid");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > MAX_PERMISSION_REQUEST_BYTES) throw new Error("invalid");
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: privateHeaders });
}

/** Strict authorized publication: raw bytes/hash and parsed manifest must match. */
export interface RitualReadHttpManifest {
  manifestJson: string;
  manifestSha256: string;
  manifest: RitualBundleManifestAnyV;
}
/** Explicit new-protocol port, composed by the SQL runtime independently of V1. */
export interface RitualReadHttpServicesV2 {
  checkPermission(
    input: RitualReadRequest,
  ): Promise<RitualReadPermissionResponseV2 | null>;
  getManifest(
    input: RitualBundleReadRequest,
  ): Promise<RitualReadHttpManifest | null>;
}
/** Opt-in is separate from the existing V1 service interface. */
export interface RitualHttpReadOptions {
  read?: RitualReadHttpServicesV2;
}

type Permission = RitualPermissionResponseV1 | RitualReadPermissionResponseV2;
type Publication = {
  bundleId: string;
  ritualId: string;
  manifestJson: string;
  manifestSha256: string;
} & (
  | { version: 1; descriptor: RitualRenderDescriptorV1 }
  | { version: 2; descriptor: RitualRenderDescriptorV2 }
);
interface PermissionAnswer<P> {
  routeAlias: string | null;
  permission: P;
  manifest: Publication | null;
}
const canonicalId = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();

/** Copy publication scalars before the asynchronous final permission check. */
function publicationSnapshot(
  value: RitualReadHttpManifest | null,
): Publication | null {
  if (!value) return null;
  const { manifestJson, manifestSha256, manifest } = value;
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    return null;
  const { bundleId, ritualId, version, descriptor } = manifest;
  const owned = parseRitualRenderDescriptorAnyV(descriptor);
  if (
    typeof manifestJson !== "string" ||
    typeof manifestSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(manifestSha256) ||
    !canonicalId(bundleId) ||
    !canonicalId(ritualId) ||
    !owned
  )
    return null;
  const base = { bundleId, ritualId, manifestJson, manifestSha256 };
  if (version === 1 && owned.outputFormatVersion === "1")
    return { ...base, version: 1, descriptor: owned };
  if (version === 2 && owned.outputFormatVersion === "2")
    return { ...base, version: 2, descriptor: owned };
  return null;
}
function sameDescriptor(
  permission: Permission,
  manifest: Publication,
  ritualId: string,
) {
  if (
    permission.kind !== "granted" ||
    permission.rendered.kind !== "available" ||
    manifest.ritualId !== ritualId
  )
    return false;
  const left = permission.rendered.descriptor,
    right = manifest.descriptor;
  return (
    left.descriptorSha256 === right.descriptorSha256 &&
    left.contentSha256 === right.contentSha256 &&
    left.outputFormat === right.outputFormat &&
    left.outputFormatVersion === right.outputFormatVersion
  );
}
/** Dispatch uses only the body's own data-property version. Parsers still own validation. */
function requestVersion(body: unknown): unknown {
  return body && typeof body === "object"
    ? Object.getOwnPropertyDescriptor(body, "version")?.value
    : undefined;
}

/**
 * One alias/check/lookup/recheck sequence for all versions. Callbacks preserve
 * each protocol's exact permission type; only they perform capability narrowing.
 */
async function answerPermission<P extends Permission>(
  services: Pick<RitualHttpServices, "resolveRouteAlias">,
  request: Request,
  input: Pick<
    RitualPermissionRequestV1,
    "requestId" | "expectedActorId" | "ritualId"
  >,
  ports: {
    checkPermission(): Promise<P | null>;
    getManifest(
      input: RitualBundleReadRequest,
    ): Promise<RitualReadHttpManifest | null>;
    compatible(permission: P): P;
  },
): Promise<PermissionAnswer<P> | Response> {
  const { expectedActorId, ritualId } = input;
  const requestedAlias = request.headers.get("x-magickli-ritual-alias");
  let routeAlias: string | null = null;
  if (requestedAlias !== null) {
    if (!/^[0-9a-f]{24}$/.test(requestedAlias))
      return json({ error: "invalid-request" }, 400);
    const resolved = await services.resolveRouteAlias(requestedAlias);
    if (resolved !== ritualId) return json({ error: "invalid-request" }, 400);
    routeAlias = requestedAlias;
  }
  let permission = await ports.checkPermission();
  if (!permission) return json({ error: "invalid-request" }, 400);
  permission = ports.compatible(permission);
  let manifest: Publication | null = null;
  const view: Permission = permission;
  if (view.kind === "granted" && view.rendered.kind === "available") {
    const found = publicationSnapshot(
      await ports.getManifest({ expectedActorId, ritualId }),
    );
    // Always recheck after lookup, even for an absent/withheld publication.
    // Earlier grants cannot renew source access after a revocation during I/O.
    const currentPermission = await ports.checkPermission();
    if (!currentPermission)
      return json({ error: "temporarily-unavailable" }, 503);
    permission = ports.compatible(currentPermission);
    if (found && sameDescriptor(permission, found, ritualId)) manifest = found;
  }
  return { routeAlias, permission, manifest };
}

/** Withhold unsupported output without changing authentication, grants or source recovery. */
function compatiblePermission(
  permission: RitualPermissionResponseV1,
  capabilities: RitualCapabilitiesV1,
): RitualPermissionResponseV1 {
  if (
    permission.kind === "granted" &&
    permission.rendered.kind === "available" &&
    !canDeliverRitualOutputV1(capabilities, permission.rendered.descriptor)
  )
    return { ...permission, rendered: { kind: "temporarily-unavailable" } };
  return permission;
}

function deliveryReply(
  input: RitualPermissionRequestV1,
  {
    routeAlias,
    permission,
    manifest,
  }: PermissionAnswer<RitualPermissionResponseV1>,
): RitualDeliveryResponseV1 {
  return {
    version: 1,
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    routeAlias,
    permission,
    bundle: manifest && {
      bundleId: manifest.bundleId,
      manifestJson: manifest.manifestJson,
      manifestSha256: manifest.manifestSha256,
    },
  };
}

function checkReply(
  input: RitualPermissionRequestV1,
  {
    routeAlias,
    permission,
    manifest,
  }: PermissionAnswer<RitualPermissionResponseV1>,
): RitualPermissionCheckResponseV2 {
  return {
    version: 2,
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    routeAlias,
    permission,
    bundle: manifest && {
      bundleId: manifest.bundleId,
      manifestSha256: manifest.manifestSha256,
    },
  };
}

function compatibleReadPermission(
  permission: RitualReadPermissionResponseV2,
  capabilities: RitualCapabilitiesV1,
  version: 3 | 4,
): RitualReadPermissionResponseV2 {
  if (
    permission.kind === "granted" &&
    permission.rendered.kind === "available" &&
    !canDeliverRitualReadOutput(
      capabilities,
      permission.rendered.descriptor,
      version,
    )
  )
    return { ...permission, rendered: { kind: "temporarily-unavailable" } };
  return permission;
}
function readDeliveryReply(
  input: RitualDeliveryRequestV3,
  {
    routeAlias,
    permission,
    manifest,
  }: PermissionAnswer<RitualReadPermissionResponseV2>,
): RitualDeliveryResponseV3 {
  return {
    version: 3,
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    routeAlias,
    permission,
    bundle: manifest && {
      bundleId: manifest.bundleId,
      manifestJson: manifest.manifestJson,
      manifestSha256: manifest.manifestSha256,
    },
  };
}
function readCheckReply(
  input: RitualPermissionCheckRequestV4,
  {
    routeAlias,
    permission,
    manifest,
  }: PermissionAnswer<RitualReadPermissionResponseV2>,
): RitualPermissionCheckResponseV4 {
  return {
    version: 4,
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    routeAlias,
    permission,
    bundle: manifest && {
      bundleId: manifest.bundleId,
      manifestSha256: manifest.manifestSha256,
    },
  };
}

/** Route-handler composition kept separate from live DB/provider construction. */
export function createRitualHttpHandlers(
  services: RitualHttpServices,
  options: RitualHttpReadOptions = {},
) {
  const read = options.read;
  if (
    read !== undefined &&
    (!read ||
      typeof read.checkPermission !== "function" ||
      typeof read.getManifest !== "function")
  )
    throw new TypeError("Invalid ritual read service port");
  return {
    /**
     * A v1 body gets the permission and, for a current grant, the whole
     * manifest. A v2 body gets the same answer with only the bundle identity.
     * Bodies 3/4 use permission2 only with the explicit new read port.
     */
    async permission(request: Request): Promise<Response> {
      try {
        if (
          request.method !== "POST" ||
          request.headers
            .get("content-type")
            ?.split(";", 1)[0]
            .trim()
            .toLowerCase() !== "application/json"
        )
          return json({ error: "invalid-request" }, 400);
        const body = await boundedJson(request);
        const version = requestVersion(body);
        if (read && (version === 3 || version === 4)) {
          const parsed =
            version === 3
              ? parseRitualDeliveryRequestV3(body)
              : parseRitualPermissionCheckRequestV4(body);
          if (!parsed) return json({ error: "invalid-request" }, 400);
          const capabilities = parseRitualCapabilitiesHeader(
            request.headers.get(RITUAL_CAPABILITIES_HEADER),
          );
          if (!capabilities) return json({ error: "invalid-request" }, 400);
          const input = Object.freeze({ ...parsed });
          const answer = await answerPermission(services, request, input, {
            checkPermission: () => read.checkPermission(input),
            getManifest: (binding) => read.getManifest(binding),
            compatible: (permission) =>
              compatibleReadPermission(permission, capabilities, input.version),
          });
          if (answer instanceof Response) return answer;
          return json(
            input.version === 3
              ? readDeliveryReply(input, answer)
              : readCheckReply(input, answer),
          );
        }
        const check = version === 2;
        const parsed = check
          ? parseRitualPermissionCheckRequest(body)
          : parseRitualPermissionRequest(body);
        if (!parsed) return json({ error: "invalid-request" }, 400);
        const input = Object.freeze({ ...parsed });
        const capabilities = parseRitualCapabilitiesHeader(
          request.headers.get(RITUAL_CAPABILITIES_HEADER),
        );
        if (!capabilities) return json({ error: "invalid-request" }, 400);
        const answer = await answerPermission(services, request, input, {
          checkPermission: () => services.checkPermission(input),
          getManifest: (binding) => services.getManifest(binding),
          compatible: (permission) =>
            compatiblePermission(permission, capabilities),
        });
        if (answer instanceof Response) return answer;
        return json(
          check ? checkReply(input, answer) : deliveryReply(input, answer),
        );
      } catch {
        return json({ error: "temporarily-unavailable" }, 503);
      }
    },

    async asset(
      request: Request,
      input: {
        expectedActorId: string | null;
        ritualId: string;
        bundleId: string;
        assetKey: string;
      },
    ): Promise<Response> {
      try {
        const canonical = (value: string | null): value is string =>
          typeof value === "string" &&
          isUuidV7(value) &&
          value === value.toLowerCase();
        if (
          request.method !== "GET" ||
          new URL(request.url).search !== "" ||
          !canonical(input.expectedActorId) ||
          !canonical(input.ritualId) ||
          !canonical(input.bundleId) ||
          !canonical(input.assetKey)
        )
          return json({ error: "invalid-request" }, 400);
        const asset = await services.readAsset(
          {
            expectedActorId: input.expectedActorId,
            ritualId: input.ritualId,
            bundleId: input.bundleId,
            assetKey: input.assetKey,
          },
          request.signal,
        );
        if (!asset) return json({ error: "unavailable" }, 404);
        let body: ArrayBuffer;
        try {
          body = Uint8Array.from(asset.body).buffer;
        } finally {
          asset.body.fill(0);
        }
        return new Response(body, {
          status: 200,
          headers: {
            ...privateHeaders,
            "Content-Type": asset.contentType,
            "Content-Length": String(asset.byteSize),
            "X-Content-SHA256": asset.sha256,
          },
        });
      } catch {
        return json({ error: "temporarily-unavailable" }, 503);
      }
    },
  };
}
