import { isUuidV7 } from "../lib/ids";
import { confirmedUpgradeAdmitsV2 } from "./confirmedUpgradeAdmitsV2";
import type { RitualSourceHostOptionsV2 } from "./ritualEditorHostV2Session";
import { readRitualUpgradeOperationV2 } from "./ritualUpgradeOperationV2";
import type { createRitualUpgradeOperationV2Store } from "./ritualUpgradeOperationV2Store";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  type AcceptedSqlSemanticSourceV2,
  captureSqlSemanticSourceV2,
} from "./sqlSemanticSourceV2Contract";

type AdmissionStore = Pick<
  ReturnType<typeof createRitualUpgradeOperationV2Store>,
  "loadRaw" | "clearConfirmedExact"
>;

/** Local slot guard for a separately authorized, fresh saved source. The caller
 * constructs the ordinary host from this exact DTO, never the local candidate.
 * Invoke only through Core's admission port under its actual writer queue.
 */
export function createRitualUpgradeAdmissionV2(
  delivery: AcceptedSqlSemanticSourceV2,
  store: AdmissionStore,
): NonNullable<RitualSourceHostOptionsV2["admit"]> {
  const permission = delivery.permission;
  const source = captureSqlSemanticSourceV2(delivery.source);
  if (
    permission.version !== 1 ||
    permission.kind !== "granted" ||
    permission.grant?.sourceEdit !== true ||
    !permission.editor ||
    !source ||
    permission.grant.ownerId !== permission.ownerId ||
    permission.grant.ritualId !== permission.ritualId ||
    permission.editor.currentRevisionId !== source.revisionId ||
    permission.editor.parentVersion !== source.parentVersion ||
    ![permission.ownerId, permission.ritualId].every(
      (id) => isUuidV7(id) && id === id.toLowerCase(),
    ) ||
    source.title === null ||
    source.sourceFormatVersion !== "2" ||
    !parseRitualSemanticV2Json(source.source)
  )
    throw new TypeError("Invalid fresh upgrade handoff source");
  const ownerId = permission.ownerId,
    ritualId = permission.ritualId;
  return async (context) => {
    if (context.kind === "restored") {
      if (context.ownerId !== ownerId || context.ritualId !== ritualId)
        return false;
      return (await store.loadRaw(ownerId, ritualId)) === undefined;
    }
    const base = context.base;
    if (
      base.ownerId !== ownerId ||
      base.ritualId !== ritualId ||
      base.baseRevisionId !== source.revisionId ||
      base.baseVersion !== source.parentVersion ||
      base.title !== source.title ||
      base.documentJson !== source.source
    )
      return false;
    const raw = await store.loadRaw(ownerId, ritualId);
    if (raw === undefined) return true;
    const operation = readRitualUpgradeOperationV2(raw, ownerId, ritualId);
    if (!operation || operation.state !== "confirmed") return false;
    if (!confirmedUpgradeAdmitsV2(operation, source)) return false;
    // A strictly newer actual fresh supported V2 base supersedes this accepted
    // result. Clear here too; retaining it would block every later draft reload.
    if (await store.clearConfirmedExact(operation)) return true;
    // Another owner may have completed cleanup before our acquisition. Never
    // infer a conditional clear succeeded from its refusal, or erase a new row.
    return (await store.loadRaw(ownerId, ritualId)) === undefined;
  };
}
