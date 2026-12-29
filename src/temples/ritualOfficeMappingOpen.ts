import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { isParticipantSettingsId } from "./participantSettings";

/** Management-only current opening; subsequent writes must pin the returned content and schema. */
export interface OpenCurrentRitualOfficeMapping {
  readonly version: 1;
  readonly expectedActorId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly locale: "en";
}

/** Own exact scope fields without normalizing aliases or accepting any state/precondition fields. */
export function parseOpenCurrentRitualOfficeMapping(
  value: unknown,
): OpenCurrentRitualOfficeMapping | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "expectedActorId",
        "templeId",
        "ritualId",
        "locale",
      ]) ||
      row.version !== 1 ||
      row.locale !== "en" ||
      !isParticipantSettingsId(row.expectedActorId) ||
      !isParticipantSettingsId(row.templeId) ||
      !isParticipantSettingsId(row.ritualId)
    )
      return null;
    return Object.freeze({
      version: 1,
      expectedActorId: row.expectedActorId,
      templeId: row.templeId,
      ritualId: row.ritualId,
      locale: "en",
    });
  } catch {
    return null;
  }
}
