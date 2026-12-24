import "server-only";
import { selectSqlReadRenderIdentity } from "../doc/sqlReadRendered";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import {
  parseRitualDeliveryRequestV3,
  parseRitualPermissionCheckRequestV4,
  type RitualReadPermissionResponseV2,
  type RitualReadRequest,
  readRitualWireRecord,
} from "./ritualReadContractV2";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import { createSqlRitualPermissionCore } from "./sqlRitualPermissionCore";

/**
 * Installed new-protocol permission boundary. Availability identifies the exact
 * selected supported output, not a complete bundle. HTTP must filter capabilities
 * after strict request parsing before exposing this result. The SQL runtime composes it.
 */
export function createSqlRitualReadPermissionChecker(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { now?: () => number; leaseDurationMs?: number } = {},
) {
  const check = createSqlRitualPermissionCore(
    db,
    getVerifiedActorId,
    options,
    async (tx, parent) => {
      const selected = await selectSqlReadRenderIdentity(tx, parent);
      if (!selected) return null;
      if (selected.outputFormatVersion === "1")
        return createRitualRenderDescriptor(parent, selected);
      return createRitualRenderDescriptorV2(
        {
          id: parent.id,
          version: parent.version,
          currentRevisionId: selected.revisionId,
          currentCompiledArtifactId: selected.artifactId,
        },
        selected,
      );
    },
  );
  return async (
    input: unknown,
  ): Promise<RitualReadPermissionResponseV2 | null> => {
    let request: RitualReadRequest | null;
    try {
      const row = readRitualWireRecord(input);
      request =
        row?.version === 3
          ? parseRitualDeliveryRequestV3(row)
          : row?.version === 4
            ? parseRitualPermissionCheckRequestV4(row)
            : null;
    } catch {
      // Failed wire ownership cannot establish a request/account binding.
      return null;
    }
    if (!request) return null;
    const binding = {
      requestId: request.requestId,
      expectedActorId: request.expectedActorId,
      ritualId: request.ritualId,
    };
    return { version: 2, ...(await check(binding)) };
  };
}
