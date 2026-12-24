import type { ConfirmedRitualUpgradeV2 } from "./ritualUpgradeOperationV2";
import type { SqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";

/** Compare a known confirmation with an independently fetched supported V2 head.
 * Equal versions require the exact accepted revision, source TEXT bytes and any
 * explicitly repaired title. A newer supported head is independently admitted. */
export function confirmedUpgradeAdmitsV2(
  operation: ConfirmedRitualUpgradeV2,
  source: SqlSemanticSourceV2,
): boolean {
  return (
    source.parentVersion > operation.outcome.version ||
    (source.parentVersion === operation.outcome.version &&
      source.revisionId === operation.outcome.revisionId &&
      source.source === operation.request.source &&
      (operation.version === 1 || source.title === operation.request.title))
  );
}
