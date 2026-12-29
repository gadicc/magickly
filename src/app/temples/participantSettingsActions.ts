"use server";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import {
  createSqlParticipantSettingsService,
  type ParticipantSettingsReadResult,
  type ParticipantSettingsSaveResult,
} from "@/temples/participantSettingsSql";

/** Every refresh rechecks the session and the original current enrollment. */
export async function readParticipantSettingsAction(
  input: unknown,
): Promise<ParticipantSettingsReadResult> {
  try {
    return await createSqlParticipantSettingsService(
      db,
      getCurrentSqlUserId,
    ).read(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
/** A matching-state retry confirms the authorized current state; a different stale edit is refused. */
export async function saveParticipantSettingsAction(
  input: unknown,
): Promise<ParticipantSettingsSaveResult> {
  try {
    return await createSqlParticipantSettingsService(
      db,
      getCurrentSqlUserId,
    ).save(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
