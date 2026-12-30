"use server";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import {
  type CeremonyConsentResult,
  createSqlCeremonyConsentService,
} from "@/temples/ceremonyConsentSql";

/** Self-only original-enrollment permission, independently loaded from participant settings. */
export async function readCeremonyConsentAction(
  input: unknown,
): Promise<CeremonyConsentResult> {
  try {
    return await createSqlCeremonyConsentService(db, getCurrentSqlUserId).read(
      input,
    );
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
/** Complete-state permission change; revocation retires copies through the existing transactional service. */
export async function setCeremonyConsentAction(
  input: unknown,
): Promise<CeremonyConsentResult> {
  try {
    return await createSqlCeremonyConsentService(db, getCurrentSqlUserId).set(
      input,
    );
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
