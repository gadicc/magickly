import { isUuidV7 } from "../lib/ids";
import {
  type PermissionTransportAcceptance,
  parseRitualPermissionRequest,
  parseRitualPermissionResponse,
  type RitualPermissionRequestV1,
  type RitualPermissionResponseV1,
} from "../offline/permissionContract";
import { isRitualTitleTextV2, usableRitualTitleV2 } from "./ritualTitleV2";
import { isWellFormedRitualText } from "./ritualUnicode";

export const SQL_SEMANTIC_SOURCE_V2_BYTES = 4 * 1024 * 1024;
export const SQL_SEMANTIC_SOURCE_V2_TITLE_BYTES = 2000;
const encoder = new TextEncoder();
/** Raw source can expand sixfold in an outer JSON string; metadata is bounded. */
export const SQL_SEMANTIC_SOURCE_V2_RESPONSE_BYTES =
  6 * SQL_SEMANTIC_SOURCE_V2_BYTES + 16 * 1024;

/** Protocol2 explicitly accepts saved semantic JSON1/2, never legacy Pug. */
export interface SqlSemanticSourceRequestV2
  extends Omit<RitualPermissionRequestV1, "version"> {
  readonly version: 2;
}

/** Exact saved TEXT and format metadata, not a normalized editor projection. */
export interface SqlSemanticSourceV2 {
  /** Null preserves source recovery without inventing a usable saved title.
   * Never substitute a display label or empty string into an editor base. */
  readonly title: string | null;
  readonly revisionId: string;
  readonly parentVersion: number;
  readonly sourceFormat: "magickli-semantic-json";
  readonly sourceFormatVersion: "1" | "2";
  readonly source: string;
}

export interface SqlSemanticSourceDeliveryV2 {
  readonly version: 2;
  readonly requestId: string;
  readonly ownerId: string;
  readonly ritualId: string;
  readonly permission: RitualPermissionResponseV1;
  readonly source: SqlSemanticSourceV2 | null;
}

/**
 * A malformed/unavailable body is temporary, never a manufactured revocation.
 * Null source is unavailable (including format/budget/head bounds), never an
 * empty ritual or permission to fall back to Pug. Wiring must retain this rule.
 */
export interface AcceptedSqlSemanticSourceV2 {
  readonly permission: RitualPermissionResponseV1;
  readonly source: SqlSemanticSourceV2 | null;
}

function shape(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return !!descriptor?.enumerable && Object.hasOwn(descriptor, "value");
    })
  );
}
function text(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    isWellFormedRitualText(value)
  );
}

/** Capture only supported request fields; expected identity is not authentication. */
export function parseSqlSemanticSourceRequestV2(
  value: unknown,
): Readonly<SqlSemanticSourceRequestV2> | null {
  try {
    if (
      !shape(value, ["version", "requestId", "expectedActorId", "ritualId"]) ||
      value.version !== 2
    )
      return null;
    const bound = parseRitualPermissionRequest({ ...value, version: 1 });
    return bound ? Object.freeze({ ...bound, version: 2 }) : null;
  } catch {
    return null;
  }
}

/** Reuse the existing permission service without changing its version-owned wire. */
export function semanticSourcePermissionRequestV2(
  request: SqlSemanticSourceRequestV2,
): RitualPermissionRequestV1 {
  return {
    version: 1,
    requestId: request.requestId,
    expectedActorId: request.expectedActorId,
    ritualId: request.ritualId,
  };
}

/** Preserve bounded raw source even if its semantic structure needs repair. */
export function captureSqlSemanticSourceV2(
  value: unknown,
): Readonly<SqlSemanticSourceV2> | null {
  try {
    if (
      !shape(value, [
        "title",
        "revisionId",
        "parentVersion",
        "sourceFormat",
        "sourceFormatVersion",
        "source",
      ]) ||
      (value.title !== null &&
        (!isRitualTitleTextV2(value.title) ||
          value.title.length > SQL_SEMANTIC_SOURCE_V2_TITLE_BYTES ||
          encoder.encode(value.title).byteLength >
            SQL_SEMANTIC_SOURCE_V2_TITLE_BYTES)) ||
      !isUuidV7(value.revisionId) ||
      value.revisionId !== value.revisionId.toLowerCase() ||
      typeof value.parentVersion !== "number" ||
      !Number.isSafeInteger(value.parentVersion) ||
      value.parentVersion < 0 ||
      Object.is(value.parentVersion, -0) ||
      value.sourceFormat !== "magickli-semantic-json" ||
      (value.sourceFormatVersion !== "1" &&
        value.sourceFormatVersion !== "2") ||
      !text(value.source) ||
      value.source.length > SQL_SEMANTIC_SOURCE_V2_BYTES ||
      encoder.encode(value.source).byteLength > SQL_SEMANTIC_SOURCE_V2_BYTES
    )
      return null;
    return Object.freeze({
      title: usableRitualTitleV2(value.title) ? value.title : null,
      revisionId: value.revisionId,
      parentVersion: value.parentVersion,
      sourceFormat: value.sourceFormat,
      sourceFormatVersion: value.sourceFormatVersion,
      source: value.source,
    });
  } catch {
    return null;
  }
}

/** Bind a fresh same-origin response to its request and FINAL source-edit grant. */
export function parseSqlSemanticSourceDeliveryV2(
  input: SqlSemanticSourceRequestV2,
  body: unknown,
  transport: PermissionTransportAcceptance,
): AcceptedSqlSemanticSourceV2 | null {
  const request = parseSqlSemanticSourceRequestV2(input);
  if (!request) return null;
  const permissionRequest = semanticSourcePermissionRequestV2(request);
  const temporary: AcceptedSqlSemanticSourceV2 = {
    permission: {
      version: 1,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      kind: "temporarily-unavailable",
    },
    source: null,
  };
  try {
    if (
      transport.status !== 200 ||
      transport.sameOrigin !== true ||
      transport.uncached !== true ||
      !shape(body, [
        "version",
        "requestId",
        "ownerId",
        "ritualId",
        "permission",
        "source",
      ]) ||
      body.version !== 2 ||
      body.requestId !== request.requestId ||
      body.ownerId !== request.expectedActorId ||
      body.ritualId !== request.ritualId
    )
      return temporary;
    const permission = parseRitualPermissionResponse(
      permissionRequest,
      body.permission,
      transport,
    );
    if (!permission || permission.kind === "temporarily-unavailable")
      return temporary;
    if (body.source === null) return { permission, source: null };
    if (
      permission.kind !== "granted" ||
      !permission.grant.sourceEdit ||
      !permission.editor
    )
      return temporary;
    const source = captureSqlSemanticSourceV2(body.source);
    return source &&
      source.revisionId === permission.editor.currentRevisionId &&
      source.parentVersion === permission.editor.parentVersion
      ? { permission, source }
      : temporary;
  } catch {
    return temporary;
  }
}
