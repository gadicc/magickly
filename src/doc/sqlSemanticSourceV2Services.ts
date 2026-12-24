import "server-only";

import type { RitualPermissionResponseV1 } from "../offline/permissionContract";
import { createSqlRitualPermissionChecker } from "../offline/sqlPermissionCheck";
import { isRitualTitleTextV2 } from "./ritualTitleV2";
import { createSqlRitualReader, type SqlRitualReadDatabase } from "./sqlReads";
import {
  captureSqlSemanticSourceV2,
  parseSqlSemanticSourceRequestV2,
  SQL_SEMANTIC_SOURCE_V2_TITLE_BYTES,
  type SqlSemanticSourceDeliveryV2,
  type SqlSemanticSourceRequestV2,
  semanticSourcePermissionRequestV2,
} from "./sqlSemanticSourceV2Contract";

const encoder = new TextEncoder();

/** Bound title transport separately; oversized titles must not hide source TEXT. */
function transportTitle(title: string): string | null {
  return isRitualTitleTextV2(title) &&
    title.length <= SQL_SEMANTIC_SOURCE_V2_TITLE_BYTES &&
    encoder.encode(title).byteLength <= SQL_SEMANTIC_SOURCE_V2_TITLE_BYTES
    ? title
    : null;
}

type Permission = ReturnType<typeof createSqlRitualPermissionChecker>;
type CurrentSource = ReturnType<
  ReturnType<typeof createSqlRitualReader>["getCurrentSource"]
>;

function bound(
  value: RitualPermissionResponseV1 | null,
  request: SqlSemanticSourceRequestV2,
): value is RitualPermissionResponseV1 {
  return (
    !!value &&
    value.version === 1 &&
    value.requestId === request.requestId &&
    value.ownerId === request.expectedActorId &&
    value.ritualId === request.ritualId
  );
}
function editable(value: RitualPermissionResponseV1) {
  return (
    value.kind === "granted" &&
    value.grant.sourceEdit &&
    value.editor &&
    value.grant.ownerId === value.ownerId &&
    value.grant.ritualId === value.ritualId
  );
}

/**
 * Dormant semantic-source protocol. Explicit enablement is not authorization:
 * verified permission snapshots and the actual SQL source reader remain authority.
 * Production composition remains explicitly disabled until its separate rollout gates pass.
 * sqlEditorHttp maps null to a fixed non-denial error, never revocation.
 */
export function createSqlSemanticSourceV2DeliveryFromServices(
  permission: Permission,
  getCurrentSource: (ritualId: string) => CurrentSource,
  options: { enabled?: boolean } = {},
) {
  const enabled = options.enabled === true;
  return async (
    input: unknown,
  ): Promise<SqlSemanticSourceDeliveryV2 | null> => {
    if (!enabled) return null;
    // Keep this validation for direct callers as well as the HTTP dispatcher.
    const request = parseSqlSemanticSourceRequestV2(input);
    if (!request) return null;
    const permissionRequest = semanticSourcePermissionRequestV2(request);
    const first = await permission(permissionRequest);
    if (!bound(first, request)) return null;
    let latest = first;
    let source: SqlSemanticSourceDeliveryV2["source"] = null;
    if (editable(first)) {
      const selected = await getCurrentSource(request.ritualId);
      // Capture primitive TEXT/identity before the final asynchronous permission
      // check. Never pair an old grant with a later mutation of a shared DTO.
      const candidate =
        selected &&
        selected.ritual.id === request.ritualId &&
        selected.revision.ritualId === request.ritualId &&
        selected.revision.id === selected.currentRevisionId
          ? captureSqlSemanticSourceV2({
              title: transportTitle(selected.ritual.title),
              revisionId: selected.currentRevisionId,
              parentVersion: selected.version,
              sourceFormat: selected.revision.sourceFormat,
              sourceFormatVersion: selected.revision.sourceFormatVersion,
              source: selected.revision.source,
            })
          : null;
      const final = await permission(permissionRequest);
      latest = bound(final, request)
        ? final
        : {
            version: 1,
            requestId: request.requestId,
            ownerId: request.expectedActorId,
            ritualId: request.ritualId,
            kind: "temporarily-unavailable",
          };
      if (
        latest.kind === "granted" &&
        editable(latest) &&
        candidate &&
        latest.editor?.currentRevisionId === candidate.revisionId &&
        latest.editor.parentVersion === candidate.parentVersion
      )
        source = candidate;
    }
    return {
      version: 2,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      permission: latest,
      source,
    };
  };
}

/** Actual production loader composition; the runtime selects it only with explicit opt-in. */
export function createSqlSemanticSourceV2Delivery(
  database: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { enabled?: boolean } = {},
) {
  const check = createSqlRitualPermissionChecker(database, getVerifiedActorId);
  const reader = createSqlRitualReader(database, getVerifiedActorId);
  return createSqlSemanticSourceV2DeliveryFromServices(
    check,
    (ritualId) => reader.getCurrentSource(ritualId),
    options,
  );
}
