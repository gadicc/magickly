import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { isParticipantSettingsId } from "./participantSettings";

/** Display-only role text; mutations always use the complete opaque entry ID. */
export interface CeremonyRolePreview {
  readonly rolePreview: string;
  readonly roleTruncated: boolean;
}
/** One ceremony-local entered source, not a person or an enrollment identity. */
export interface CeremonyDraftEntryPreview {
  readonly entryId: string;
  readonly roles: readonly CeremonyRolePreview[];
}

/** Own the SQL-bounded pointer projection, preserving all supported IDs while flagging unshowable choices. */
export function readCeremonyEnteredDraftPreviews(
  value: unknown,
  initialUnmanaged: unknown,
): {
  readonly entries: readonly CeremonyDraftEntryPreview[];
  readonly unmanagedDraftChoices: boolean;
} | null {
  try {
    if (
      typeof initialUnmanaged !== "boolean" ||
      !Array.isArray(value) ||
      value.length > 64
    )
      return null;
    const rows = readRitualWireArray(value, value.length);
    if (!rows) return null;
    let unmanaged = initialUnmanaged;
    const entries = new Map<string, CeremonyRolePreview[]>();
    for (const item of rows) {
      const row = readRitualWireRecord(item);
      if (!ritualWireKeys(row, ["entryId", "rolePreview", "roleTruncated"]))
        return null;
      if (!isParticipantSettingsId(row.entryId)) {
        unmanaged = true;
        continue;
      }
      let roles = entries.get(row.entryId);
      if (!roles) {
        roles = [];
        entries.set(row.entryId, roles);
      }
      if (
        typeof row.rolePreview !== "string" ||
        row.rolePreview.length > 128 ||
        !/^[A-Za-z][A-Za-z0-9]*$/.test(row.rolePreview) ||
        typeof row.roleTruncated !== "boolean"
      ) {
        unmanaged = true;
        continue;
      }
      roles.push(
        Object.freeze({
          rolePreview: row.rolePreview,
          roleTruncated: row.roleTruncated,
        }),
      );
    }
    return Object.freeze({
      entries: Object.freeze(
        [...entries].map(([entryId, roles]) =>
          Object.freeze({ entryId, roles: Object.freeze(roles) }),
        ),
      ),
      unmanagedDraftChoices: unmanaged,
    });
  } catch {
    return null;
  }
}
