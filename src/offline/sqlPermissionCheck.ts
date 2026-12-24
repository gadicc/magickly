import "server-only";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import { selectSqlRenderedRitual } from "../doc/sqlRendered";
import {
  parseRitualPermissionRequest,
  type RitualPermissionResponseV1,
} from "./permissionContract";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createSqlRitualPermissionCore } from "./sqlRitualPermissionCore";

/**
 * Existing V1 permission boundary. Verified identity, policy and selected output
 * share one read-only repeatable-read snapshot. Its exact profile1 selector,
 * descriptor bytes, grant1 and source editor capability remain unchanged.
 */
export function createSqlRitualPermissionChecker(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { now?: () => number; leaseDurationMs?: number } = {},
) {
  const check = createSqlRitualPermissionCore(
    db,
    getVerifiedActorId,
    options,
    async (tx, parent) => {
      const selected = await selectSqlRenderedRitual(tx, parent);
      return selected ? createRitualRenderDescriptor(parent, selected) : null;
    },
  );
  return async (input: unknown): Promise<RitualPermissionResponseV1 | null> => {
    const request = parseRitualPermissionRequest(input);
    if (!request) return null;
    const binding = {
      requestId: request.requestId,
      expectedActorId: request.expectedActorId,
      ritualId: request.ritualId,
    };
    return { version: 1, ...(await check(binding)) };
  };
}
