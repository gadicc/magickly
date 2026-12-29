import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import {
  parseTempleParticipantDefaultRequest,
  type TempleParticipantDefaultRequest,
} from "./participantDefaults";
import {
  parseRitualOfficeOverrides,
  RITUAL_OFFICE_MAPPING_MAX_REVISION,
  type RitualOfficeOverrides,
} from "./ritualOfficeMapping";

const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** Complete replace-state command; schema identity and revision are separate preconditions. */
export interface SaveRitualOfficeMapping
  extends TempleParticipantDefaultRequest {
  readonly expectedRevision: number;
  readonly bindingSchemaSha256: string;
  readonly overrides: RitualOfficeOverrides;
}
/** Request ownership does not confer management authority or establish current artifact identity. */
export function parseSaveRitualOfficeMapping(
  value: unknown,
): SaveRitualOfficeMapping | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "expectedActorId",
        "templeId",
        "ritualId",
        "locale",
        "expectedContentSha256",
        "expectedRevision",
        "bindingSchemaSha256",
        "overrides",
      ])
    )
      return null;
    const {
      expectedRevision,
      bindingSchemaSha256,
      overrides: raw,
      ...scope
    } = row;
    const parsed = parseTempleParticipantDefaultRequest(scope),
      overrides = parseRitualOfficeOverrides(raw);
    if (
      !parsed ||
      !overrides ||
      typeof expectedRevision !== "number" ||
      !Number.isInteger(expectedRevision) ||
      expectedRevision < 0 ||
      expectedRevision > RITUAL_OFFICE_MAPPING_MAX_REVISION ||
      !hash(bindingSchemaSha256)
    )
      return null;
    return Object.freeze({
      ...parsed,
      expectedRevision,
      bindingSchemaSha256,
      overrides,
    });
  } catch {
    return null;
  }
}
