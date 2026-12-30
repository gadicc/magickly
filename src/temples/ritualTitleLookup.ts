import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { isParticipantSettingsId } from "./participantSettings";

/** A bounded current-title request; expectedActorId is an account precondition, never authentication. */
export interface RitualTitleLookupRequest {
  readonly version: 1;
  readonly expectedActorId: string;
  readonly templeId: string;
  readonly ritualIds: readonly string[];
}

/** Own sorted unique canonical IDs without invoking request accessors or silently repairing scope. */
export function parseRitualTitleLookup(
  value: unknown,
): RitualTitleLookupRequest | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "expectedActorId",
        "templeId",
        "ritualIds",
      ]) ||
      row.version !== 1 ||
      !isParticipantSettingsId(row.expectedActorId) ||
      !isParticipantSettingsId(row.templeId) ||
      !Array.isArray(row.ritualIds) ||
      row.ritualIds.length < 1 ||
      row.ritualIds.length > 50
    )
      return null;
    const ids = readRitualWireArray(row.ritualIds, row.ritualIds.length);
    if (
      !ids ||
      ids.some(
        (id, i) =>
          !isParticipantSettingsId(id) ||
          (i > 0 && (ids[i - 1] as string) >= id),
      )
    )
      return null;
    return Object.freeze({
      version: 1,
      expectedActorId: row.expectedActorId,
      templeId: row.templeId,
      ritualIds: Object.freeze(ids as string[]),
    });
  } catch {
    return null;
  }
}
