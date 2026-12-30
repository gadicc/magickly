"use server";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import type {
  CeremonyMemberPage,
  CeremonySelectedMembers,
} from "@/temples/ceremonyMemberChoices";
import { createSqlCeremonyMemberChoices } from "@/temples/ceremonyMemberChoicesSql";

/** Closed admin-only current enrollment chooser; never returns saved language settings. */
export async function listCeremonyMembersAction(
  input: unknown,
): Promise<CeremonyMemberPage> {
  return createSqlCeremonyMemberChoices(db, getCurrentSqlUserId).list(input);
}
/** Resolve the exact selected original enrollments, including choices outside the current page. */
export async function readCeremonySelectedMembersAction(
  input: unknown,
): Promise<CeremonySelectedMembers> {
  return createSqlCeremonyMemberChoices(db, getCurrentSqlUserId).selected(
    input,
  );
}
