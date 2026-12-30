import type { CeremonyListCursor } from "./ceremonyCommands";
import type {
  CeremonyDraftEntryPreview,
  CeremonyRolePreview,
} from "./ceremonyPrivacy";
import type { CeremonyResult } from "./ceremonySql";

/** Closed head metadata; full draft pointers and role identifiers remain server-side. */
export interface CeremonyCreatedMetadata {
  readonly ceremonyId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly headVersion: number;
  readonly latestRevision: number;
  readonly label: string | null;
  readonly draft: {
    readonly contentSha256: string;
    readonly performanceInstantMs: number;
    readonly timeZone: string;
  };
}
export type CeremonyCreateMetadataResult = CeremonyResult<{
  readonly replayed: boolean;
  readonly snapshot: CeremonyCreatedMetadata;
}>;
/** Current admin-list metadata only, not evidence of personal copied wording. */
export interface CeremonyListMetadataRow {
  readonly ceremonyId: string;
  readonly ritualId: string;
  readonly label: string | null;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
  readonly headVersion: number;
  readonly latestRevision: number;
  readonly latestRetained: boolean;
  readonly retainedCopies: boolean;
}
export type CeremonyListMetadataResult = CeremonyResult<{
  readonly templeId: string;
  readonly ceremonies: readonly CeremonyListMetadataRow[];
  readonly nextCursor: CeremonyListCursor | null;
  readonly titles:
    | readonly { readonly id: string; readonly title: string }[]
    | null;
}>;
/** Privacy-only head: no full role identifiers, saved forms or content body. */
export interface CeremonyPrivacySnapshot
  extends Omit<CeremonyListMetadataRow, "latestRetained" | "retainedCopies"> {
  readonly templeId: string;
  readonly enteredDraftEntries: readonly CeremonyDraftEntryPreview[];
  readonly unmanagedDraftChoices: boolean;
}
/** Bounded historical metadata; preview text never identifies a mutation target. */
export interface CeremonyRevisionMetadata {
  readonly revision: number;
  readonly contentSha256: string;
  readonly payloadSha256: string;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
  readonly withdrawn: boolean;
  readonly enteredCopies: readonly (CeremonyRolePreview & {
    readonly entryId: string;
  })[];
}
/** A fresh optional title decorates every privacy reload; it never grants ritual access. */
export type CeremonyPrivacyMetadataResult = CeremonyResult<{
  readonly snapshot: CeremonyPrivacySnapshot;
  readonly revisions: readonly CeremonyRevisionMetadata[];
  readonly title: string | null;
}>;

/** Project a trusted kernel result explicitly; this is neither request validation nor authorization. */
export function ceremonyCreatedMetadata(
  value: CeremonyCreateMetadataResult,
): CeremonyCreateMetadataResult {
  if (!value.ok) return Object.freeze({ ok: false, code: value.code });
  return Object.freeze({
    ok: true,
    replayed: value.replayed,
    snapshot: ceremonySnapshotMetadata(value.snapshot),
  });
}

/** Shared trusted projection for creation and save acknowledgements; never reflects role/form fields. */
export function ceremonySnapshotMetadata(
  h: CeremonyCreatedMetadata,
): CeremonyCreatedMetadata {
  return Object.freeze({
    ceremonyId: h.ceremonyId,
    templeId: h.templeId,
    ritualId: h.ritualId,
    headVersion: h.headVersion,
    latestRevision: h.latestRevision,
    label: h.label,
    draft: Object.freeze({
      contentSha256: h.draft.contentSha256,
      performanceInstantMs: h.draft.performanceInstantMs,
      timeZone: h.draft.timeZone,
    }),
  });
}
