"use server";

import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { isUuidV7 } from "@/lib/ids";
import {
  type OfficerFormResult,
  prepareOfficerForm,
} from "@/temples/officerForm";
import {
  createSqlOfficerReader,
  type OfficerReadResult,
} from "@/temples/officerRead";
import {
  createSqlOfficerWriter,
  type OfficerWriteResult,
} from "@/temples/officerWrite";

type ActorFailure = {
  ok: false;
  code: "NOT_AUTHENTICATED" | "ACCOUNT_CHANGED" | "UNAVAILABLE";
};

/** Pure preparation changes no officer facts and returns no private history. */
export async function prepareOfficerAction(
  input: unknown,
): Promise<OfficerFormResult | ActorFailure> {
  try {
    const actorId = await getCurrentSqlUserId();
    if (!actorId) return { ok: false, code: "NOT_AUTHENTICATED" };
    const result = prepareOfficerForm(input);
    if (!result.ok) return result;
    if (result.request.expectedActorId !== actorId)
      return { ok: false, code: "ACCOUNT_CHANGED" };
    return result;
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}

/** Publish the exact prepared request; retries must never re-prepare or re-key it. */
export async function publishOfficerAction(
  input: unknown,
): Promise<OfficerWriteResult> {
  try {
    return await createSqlOfficerWriter(db, getCurrentSqlUserId)(input);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}

/** Explicit refresh has an observable failure separate from an already confirmed save. */
export async function refreshOfficersAction(
  templeId: unknown,
  expectedActorId: unknown,
): Promise<OfficerReadResult | ActorFailure> {
  try {
    const actorId = await getCurrentSqlUserId();
    if (!actorId) return { ok: false, code: "NOT_AUTHENTICATED" };
    if (actorId !== expectedActorId)
      return { ok: false, code: "ACCOUNT_CHANGED" };
    if (!isUuidV7(templeId) || templeId !== templeId.toLowerCase())
      return { ok: false, code: "NOT_FOUND" };
    return await createSqlOfficerReader(db)(actorId, templeId);
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}
