import { createUuidV7 } from "../../src/lib/ids";
import type {
  RitualPermissionRequestV1,
  RitualPermissionResponseV1,
} from "../../src/offline/permissionContract";

/** Synthetic permission-only reply: no source, title or available render required. */
export function ritualHeldRecoveryPermission(
  request: RitualPermissionRequestV1,
): RitualPermissionResponseV1 {
  return {
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "granted",
    rendered: { kind: "temporarily-unavailable" },
    editor: null,
    grant: {
      version: 1,
      leaseId: createUuidV7(),
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      checkedAtMs: 100,
      respondedAtMs: 100,
      expiresAtMs: 200,
      sourceEdit: true,
    },
  };
}
