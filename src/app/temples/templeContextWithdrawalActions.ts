"use server";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import {
  createSqlTempleContextWithdrawalService,
  type TempleContextWithdrawalResult,
} from "@/temples/templeContextWithdrawalSql";

/** Management visibility is never authority: every read checks fresh selected-temple administration. */
export async function openTempleContextWithdrawalAction(
  input: unknown,
): Promise<TempleContextWithdrawalResult> {
  try {
    return await createSqlTempleContextWithdrawalService(
      db,
      getCurrentSqlUserId,
    ).open(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
/** Complete-state boundary retry; no member's settings, officer facts or current default values are edited. */
export async function withdrawEarlierTempleContextsAction(
  input: unknown,
): Promise<TempleContextWithdrawalResult> {
  try {
    return await createSqlTempleContextWithdrawalService(
      db,
      getCurrentSqlUserId,
    ).withdraw(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
