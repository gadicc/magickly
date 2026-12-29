import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { isParticipantSettingsId } from "./participantSettings";

/** A bounded retirement boundary, independent of immutable officer revisions. */
export const TEMPLE_CONTEXT_WITHDRAWAL_MAX = 2147483647;
export interface TempleContextWithdrawalScope {
  readonly version: 1;
  readonly expectedActorId: string;
  readonly templeId: string;
}
/** Complete-state retry: reach at least expectedGeneration + 1, never claim operation authorship. */
export interface TempleContextWithdrawalRequest
  extends TempleContextWithdrawalScope {
  readonly expectedGeneration: number;
}
export function isTempleContextWithdrawalGeneration(
  value: unknown,
): value is number {
  return (
    Number.isInteger(value) &&
    typeof value === "number" &&
    value >= 0 &&
    value <= TEMPLE_CONTEXT_WITHDRAWAL_MAX
  );
}
/** Owned administration scope only; a fresh current membership/admin check remains mandatory. */
export function parseTempleContextWithdrawalScope(
  value: unknown,
): TempleContextWithdrawalScope | null {
  const row = readRitualWireRecord(value);
  return ritualWireKeys(row, ["version", "expectedActorId", "templeId"]) &&
    row.version === 1 &&
    isParticipantSettingsId(row.expectedActorId) &&
    isParticipantSettingsId(row.templeId)
    ? Object.freeze({
        version: 1,
        expectedActorId: row.expectedActorId,
        templeId: row.templeId,
      })
    : null;
}
/** Refuse aliases, optional fields and caller-selected member/history identities. */
export function parseTempleContextWithdrawalRequest(
  value: unknown,
): TempleContextWithdrawalRequest | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, [
      "version",
      "expectedActorId",
      "templeId",
      "expectedGeneration",
    ]) ||
    !isTempleContextWithdrawalGeneration(row.expectedGeneration)
  )
    return null;
  const { expectedGeneration, ...scope } = row;
  const parsed = parseTempleContextWithdrawalScope(scope);
  return parsed ? Object.freeze({ ...parsed, expectedGeneration }) : null;
}
