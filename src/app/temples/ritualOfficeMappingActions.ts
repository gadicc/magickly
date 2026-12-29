"use server";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import {
  createSqlRitualOfficeMappingService,
  type RitualOfficeMappingReadResult,
  type RitualOfficeMappingSaveResult,
} from "@/temples/ritualOfficeMappingSql";

/** Explicitly open current management state under fresh selected-temple and ritual access checks. */
export async function openCurrentRitualOfficeMappingAction(
  input: unknown,
): Promise<RitualOfficeMappingReadResult> {
  try {
    return await createSqlRitualOfficeMappingService(
      db,
      getCurrentSqlUserId,
    ).openCurrent(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
/** Only complete pinned state is accepted; page visibility is never write authority. */
export async function saveRitualOfficeMappingAction(
  input: unknown,
): Promise<RitualOfficeMappingSaveResult> {
  try {
    return await createSqlRitualOfficeMappingService(
      db,
      getCurrentSqlUserId,
    ).save(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
