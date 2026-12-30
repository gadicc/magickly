"use server";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import {
  type CeremonyCreateMetadataResult,
  type CeremonyListMetadataResult,
  type CeremonyPrivacyMetadataResult,
  ceremonyCreatedMetadata,
} from "@/temples/ceremonyAdminMetadata";
import {
  parseListCeremonies,
  parseOpenCeremonyHead,
} from "@/temples/ceremonyCommands";
import {
  type CeremonyResult,
  createSqlCeremonyService,
} from "@/temples/ceremonySql";
import { readSelectedTempleRitualTitles } from "@/temples/ritualOfficeMappingChooserSql";
import { TempleRitualScopeFailure } from "@/temples/templeRitualScopeSql";

const service = () => createSqlCeremonyService(db, getCurrentSqlUserId);
async function safe<T>(
  work: () => Promise<T>,
): Promise<T | { readonly ok: false; readonly code: "UNAVAILABLE" }> {
  try {
    return await work();
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
}

/** Caller already authorized the primary metadata read; only current title decorations are optional. */
async function optionalTitles(
  expectedActorId: string,
  templeId: string,
  ritualIds: readonly string[],
): Promise<
  CeremonyResult<{
    titles: Extract<CeremonyListMetadataResult, { ok: true }>["titles"];
  }>
> {
  if (!ritualIds.length) return { ok: true, titles: null };
  try {
    const result = await readSelectedTempleRitualTitles(
      db,
      getCurrentSqlUserId,
      { version: 1, expectedActorId, templeId, ritualIds },
    );
    if (result.templeId !== templeId) return { ok: false, code: "UNAVAILABLE" };
    return {
      ok: true,
      titles: Object.freeze(
        result.rituals.map(({ id, title }) => Object.freeze({ id, title })),
      ),
    };
  } catch (error) {
    if (error instanceof TempleRitualScopeFailure) {
      switch (error.code) {
        case "NOT_FOUND":
        case "NOT_AUTHENTICATED":
        case "ACCOUNT_CHANGED":
        case "INVALID_REQUEST":
          return { ok: false, code: error.code };
      }
    }
    return { ok: true, titles: null };
  }
}

/** Current scoped metadata; optional titles never bypass selected-temple or account denial. */
export async function listCeremoniesAction(
  input: unknown,
): Promise<CeremonyListMetadataResult> {
  return safe(async () => {
    const request = parseListCeremonies(input);
    if (!request)
      return { ok: false as const, code: "INVALID_REQUEST" as const };
    const listed = await service().list(request);
    if (!listed.ok) return { ok: false as const, code: listed.code };
    const decoration = await optionalTitles(
      request.expectedActorId,
      request.templeId,
      [...new Set(listed.ceremonies.map((r) => r.ritualId))].sort(),
    );
    if (!decoration.ok) return decoration;
    return {
      ok: true as const,
      templeId: request.templeId,
      nextCursor: listed.nextCursor,
      titles: decoration.titles,
      ceremonies: Object.freeze(
        listed.ceremonies.map((r) =>
          Object.freeze({
            ceremonyId: r.ceremonyId,
            ritualId: r.ritualId,
            label: r.label,
            performanceInstantMs: r.performanceInstantMs,
            timeZone: r.timeZone,
            headVersion: r.headVersion,
            latestRevision: r.latestRevision,
            latestRetained: r.latestRetained,
            retainedCopies: r.retainedCopies,
          }),
        ),
      ),
    };
  });
}
/** Prepare only the current scoped hash; Create repeats all policy/content checks. */
export async function prepareCeremonyCreateAction(input: unknown) {
  return safe(() => service().prepareCreate(input));
}
/** Exact Create identity/retry semantics with a bounded metadata-only public reply. */
export async function createCeremonyAction(
  input: unknown,
): Promise<CeremonyCreateMetadataResult> {
  return safe(async () =>
    ceremonyCreatedMetadata(await service().create(input)),
  );
}
/** Privacy metadata never loads full draft forms and does not require ritual read access. */
export async function readCeremonyPrivacyAction(
  input: unknown,
): Promise<CeremonyPrivacyMetadataResult> {
  return safe(async () => {
    const request = parseOpenCeremonyHead(input);
    if (!request)
      return { ok: false as const, code: "INVALID_REQUEST" as const };
    const loaded = await service().privacy(request);
    if (!loaded.ok) return loaded;
    const decoration = await optionalTitles(
      request.expectedActorId,
      loaded.snapshot.templeId,
      [loaded.snapshot.ritualId],
    );
    if (!decoration.ok) return decoration;
    return {
      ok: true as const,
      snapshot: loaded.snapshot,
      revisions: Object.freeze(
        loaded.revisions.map((row) => {
          if (typeof row.withdrawn !== "boolean")
            throw new Error("Invalid revision metadata");
          return Object.freeze({
            revision: row.revision,
            contentSha256: row.contentSha256,
            payloadSha256: row.payloadSha256,
            performanceInstantMs: row.performanceInstantMs,
            timeZone: row.timeZone,
            withdrawn: row.withdrawn,
            enteredCopies: row.enteredCopies,
          });
        }),
      ),
      title:
        decoration.titles?.find((r) => r.id === loaded.snapshot.ritualId)
          ?.title ?? null,
    };
  });
}
/** Current-state label erasure; the client requires fresh confirmation after uncertainty. */
export async function clearCeremonyLabelAction(input: unknown) {
  return safe(() => service().clearLabel(input));
}
/** Erase one ceremony-local entry and all linked versions, never an inferred person. */
export async function eraseCeremonyEntryAction(input: unknown) {
  return safe(() => service().redactEnteredParticipant(input));
}
/** Retry-safe withdrawal of the exact published pin and payload hash. */
export async function withdrawCeremonyRevisionAction(input: unknown) {
  return safe(() => service().withdraw(input));
}
