import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import type {
  CeremonyCreateMetadataResult,
  CeremonyListMetadataResult,
  CeremonyListMetadataRow,
  CeremonyPrivacyMetadataResult,
  CeremonyRevisionMetadata,
} from "./ceremonyAdminMetadata";
import {
  CEREMONY_CONSENT_NOTICE_VERSION,
  CEREMONY_MAX_REVISION,
  type CeremonyConsentScope,
  type CreateCeremony,
  type ListCeremonies,
  type OpenCeremonyHead,
  type PrepareCeremonyCreate,
  type SetCeremonyConsent,
  type WithdrawCeremony,
} from "./ceremonyCommands";
import type { CeremonyConsentResult } from "./ceremonyConsentSql";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
  parseCeremonyPin,
} from "./ceremonyPayload";
import type {
  CeremonyDraftEntryPreview,
  CeremonyRolePreview,
} from "./ceremonyPrivacy";
import type { CeremonyFailure, CeremonyResult } from "./ceremonySql";
import { isOfficerTimeZoneSyntax } from "./officerCommands";
import { isParticipantSettingsId as id } from "./participantSettings";

const failures: Record<CeremonyFailure, true> = {
  INVALID_REQUEST: true,
  NOT_AUTHENTICATED: true,
  ACCOUNT_CHANGED: true,
  NOT_FOUND: true,
  CONTENT_CHANGED: true,
  UNSUPPORTED_CONTENT: true,
  INVALID_CONTENT: true,
  STALE_BINDING: true,
  REVISION_CHANGED: true,
  REVISION_EXHAUSTED: true,
  OPERATION_CONFLICT: true,
  UNAVAILABLE: true,
};
const consentFailures = new Set([
  "INVALID_REQUEST",
  "NOT_AUTHENTICATED",
  "ACCOUNT_CHANGED",
  "NOT_FOUND",
  "REVISION_CHANGED",
  "REVISION_EXHAUSTED",
  "UNAVAILABLE",
]);
const hash = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const revision = (v: unknown, min = 0): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= min &&
  v <= CEREMONY_MAX_REVISION;
const instant = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  v >= CEREMONY_MIN_INSTANT_MS &&
  v <= CEREMONY_MAX_INSTANT_MS;
// Historic stored metadata must remain erasable even if its zone is no longer recognized.
const zone = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 255;
const label = (v: unknown): v is string | null =>
  v === null || (typeof v === "string" && v.length <= 240);
const title = (v: unknown): v is string | null =>
  v === null || typeof v === "string";
function record(v: unknown, keys: readonly string[]) {
  const r = readRitualWireRecord(v);
  return ritualWireKeys(r, keys) ? r : null;
}
function array(v: unknown, max: number) {
  return Array.isArray(v) && v.length <= max
    ? readRitualWireArray(v, v.length)
    : null;
}
function failure(
  v: unknown,
): Extract<CeremonyResult<never>, { ok: false }> | null {
  const r = record(v, ["ok", "code"]);
  return r?.ok === false &&
    typeof r.code === "string" &&
    Object.hasOwn(failures, r.code)
    ? Object.freeze({ ok: false, code: r.code as CeremonyFailure })
    : null;
}
/** Reject malformed wire values without invoking accessors, including hostile proxies. */
function guarded<T>(work: () => T | null): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}
const listKeys = [
  "ceremonyId",
  "ritualId",
  "label",
  "performanceInstantMs",
  "timeZone",
  "headVersion",
  "latestRevision",
  "latestRetained",
  "retainedCopies",
];
function listRow(v: unknown): CeremonyListMetadataRow | null {
  const r = record(v, listKeys);
  return r &&
    id(r.ceremonyId) &&
    id(r.ritualId) &&
    label(r.label) &&
    instant(r.performanceInstantMs) &&
    zone(r.timeZone) &&
    revision(r.headVersion, 1) &&
    revision(r.latestRevision) &&
    typeof r.latestRetained === "boolean" &&
    (!r.latestRetained || (r.retainedCopies && r.latestRevision > 0)) &&
    typeof r.retainedCopies === "boolean"
    ? Object.freeze({
        ceremonyId: r.ceremonyId,
        ritualId: r.ritualId,
        label: r.label,
        performanceInstantMs: r.performanceInstantMs,
        timeZone: r.timeZone,
        headVersion: r.headVersion,
        latestRevision: r.latestRevision,
        latestRetained: r.latestRetained,
        retainedCopies: r.retainedCopies,
      })
    : null;
}
function older(
  a: { performanceInstantMs: number; ceremonyId: string },
  b: { performanceInstantMs: number; ceremonyId: string },
) {
  return (
    a.performanceInstantMs < b.performanceInstantMs ||
    (a.performanceInstantMs === b.performanceInstantMs &&
      a.ceremonyId < b.ceremonyId)
  );
}
/** Own one scoped descending page. Decorations are limited to IDs actually in that page. */
export function readCeremonyListReply(
  value: unknown,
  request: ListCeremonies,
): CeremonyListMetadataResult | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, [
      "ok",
      "templeId",
      "ceremonies",
      "nextCursor",
      "titles",
    ]);
    if (!r || r.ok !== true || r.templeId !== request.templeId) return null;
    const items = array(r.ceremonies, 50);
    if (!items) return null;
    const rows: CeremonyListMetadataRow[] = [],
      seen = new Set<string>();
    let boundary = request.before;
    for (const item of items) {
      const row = listRow(item);
      if (
        !row ||
        seen.has(row.ceremonyId) ||
        (boundary && !older(row, boundary))
      )
        return null;
      seen.add(row.ceremonyId);
      rows.push(row);
      boundary = row;
    }
    let cursor: Extract<
      CeremonyListMetadataResult,
      { ok: true }
    >["nextCursor"] = null;
    if (r.nextCursor !== null) {
      const c = record(r.nextCursor, ["performanceInstantMs", "ceremonyId"]),
        last = rows.at(-1);
      if (
        !c ||
        rows.length !== 50 ||
        !last ||
        c.performanceInstantMs !== last.performanceInstantMs ||
        c.ceremonyId !== last.ceremonyId
      )
        return null;
      cursor = Object.freeze({
        performanceInstantMs: last.performanceInstantMs,
        ceremonyId: last.ceremonyId,
      });
    }
    let titles: Extract<CeremonyListMetadataResult, { ok: true }>["titles"] =
      null;
    if (r.titles !== null) {
      const ts = array(r.titles, 50);
      if (!ts) return null;
      const ids = new Set(rows.map((row) => row.ritualId)),
        decorated = new Set<string>();
      const owned: { readonly id: string; readonly title: string }[] = [];
      for (const item of ts) {
        const t = record(item, ["id", "title"]);
        if (
          !t ||
          typeof t.id !== "string" ||
          !ids.has(t.id) ||
          decorated.has(t.id) ||
          typeof t.title !== "string"
        )
          return null;
        decorated.add(t.id);
        owned.push(Object.freeze({ id: t.id, title: t.title }));
      }
      titles = Object.freeze(owned);
    }
    return Object.freeze({
      ok: true,
      templeId: request.templeId,
      ceremonies: Object.freeze(rows),
      nextCursor: cursor,
      titles,
    });
  });
}
function preview(v: unknown): CeremonyRolePreview | null {
  const r = record(v, ["rolePreview", "roleTruncated"]);
  return r &&
    typeof r.rolePreview === "string" &&
    r.rolePreview.length <= 128 &&
    /^[A-Za-z][A-Za-z0-9]*$/.test(r.rolePreview) &&
    typeof r.roleTruncated === "boolean"
    ? Object.freeze({
        rolePreview: r.rolePreview,
        roleTruncated: r.roleTruncated,
      })
    : null;
}
function entries(v: unknown): readonly CeremonyDraftEntryPreview[] | null {
  const items = array(v, 64);
  if (!items) return null;
  const seen = new Set<string>(),
    result: CeremonyDraftEntryPreview[] = [];
  let count = 0;
  for (const item of items) {
    const r = record(item, ["entryId", "roles"]);
    if (!r || !id(r.entryId) || seen.has(r.entryId)) return null;
    const roles = array(r.roles, 64);
    if (!roles || (count += roles.length) > 64) return null;
    const owned: CeremonyRolePreview[] = [];
    for (const role of roles) {
      const p = preview(role);
      if (!p) return null;
      owned.push(p);
    }
    seen.add(r.entryId);
    result.push(
      Object.freeze({ entryId: r.entryId, roles: Object.freeze(owned) }),
    );
  }
  return Object.freeze(result);
}
function revisionRow(v: unknown): CeremonyRevisionMetadata | null {
  const r = record(v, [
    "revision",
    "contentSha256",
    "payloadSha256",
    "performanceInstantMs",
    "timeZone",
    "withdrawn",
    "enteredCopies",
  ]);
  if (
    !r ||
    !revision(r.revision, 1) ||
    !hash(r.contentSha256) ||
    !hash(r.payloadSha256) ||
    !instant(r.performanceInstantMs) ||
    !zone(r.timeZone) ||
    typeof r.withdrawn !== "boolean"
  )
    return null;
  const items = array(r.enteredCopies, 64);
  if (!items || (r.withdrawn && items.length)) return null;
  const copies: (CeremonyRolePreview & { readonly entryId: string })[] = [];
  for (const item of items) {
    const c = record(item, ["entryId", "rolePreview", "roleTruncated"]);
    if (!c || !id(c.entryId)) return null;
    const p = preview({
      rolePreview: c.rolePreview,
      roleTruncated: c.roleTruncated,
    });
    if (!p) return null;
    copies.push(Object.freeze({ entryId: c.entryId, ...p }));
  }
  return Object.freeze({
    revision: r.revision,
    contentSha256: r.contentSha256,
    payloadSha256: r.payloadSha256,
    performanceInstantMs: r.performanceInstantMs,
    timeZone: r.timeZone,
    withdrawn: r.withdrawn,
    enteredCopies: Object.freeze(copies),
  });
}
/** Own the bounded privacy page; never substitute a response from another scope or older head. */
export function readCeremonyPrivacyReply(
  value: unknown,
  request: OpenCeremonyHead & { readonly templeId: string },
  minimumHead = 1,
): CeremonyPrivacyMetadataResult | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, ["ok", "snapshot", "revisions", "title"]);
    if (!r || r.ok !== true || !title(r.title)) return null;
    const s = record(r.snapshot, [
      "ceremonyId",
      "templeId",
      "ritualId",
      "headVersion",
      "latestRevision",
      "label",
      "performanceInstantMs",
      "timeZone",
      "enteredDraftEntries",
      "unmanagedDraftChoices",
    ]);
    if (
      !s ||
      s.templeId !== request.templeId ||
      s.ceremonyId !== request.ceremonyId ||
      !id(s.ritualId) ||
      !revision(s.headVersion, minimumHead) ||
      !revision(s.latestRevision) ||
      !label(s.label) ||
      !instant(s.performanceInstantMs) ||
      !zone(s.timeZone) ||
      typeof s.unmanagedDraftChoices !== "boolean"
    )
      return null;
    const draft = entries(s.enteredDraftEntries),
      items = array(r.revisions, 100);
    if (!draft || !items) return null;
    const rows: CeremonyRevisionMetadata[] = [];
    let after = request.afterRevision;
    for (const item of items) {
      const row = revisionRow(item);
      if (!row || row.revision <= after || row.revision > s.latestRevision)
        return null;
      after = row.revision;
      rows.push(row);
    }
    return Object.freeze({
      ok: true,
      title: r.title,
      snapshot: Object.freeze({
        ceremonyId: request.ceremonyId,
        templeId: request.templeId,
        ritualId: s.ritualId,
        headVersion: s.headVersion,
        latestRevision: s.latestRevision,
        label: s.label,
        performanceInstantMs: s.performanceInstantMs,
        timeZone: s.timeZone,
        enteredDraftEntries: draft,
        unmanagedDraftChoices: s.unmanagedDraftChoices,
      }),
      revisions: Object.freeze(rows),
    });
  });
}
/** Preparation supplies the current hash and scheduling default, never a role schema or a later authorization grant. */
export function readCeremonyPrepareReply(
  value: unknown,
  request: PrepareCeremonyCreate,
): CeremonyResult<{
  readonly templeId: string;
  readonly ritualId: string;
  readonly defaultTimeZone: string;
  readonly current:
    | { readonly kind: "ready"; readonly contentSha256: string }
    | {
        readonly kind: "unavailable";
        readonly code: "UNSUPPORTED_CONTENT" | "INVALID_CONTENT";
      };
}> | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, [
      "ok",
      "templeId",
      "ritualId",
      "defaultTimeZone",
      "current",
    ]);
    if (
      !r ||
      r.ok !== true ||
      !isOfficerTimeZoneSyntax(r.defaultTimeZone) ||
      r.templeId !== request.templeId ||
      r.ritualId !== request.ritualId
    )
      return null;
    const ready = record(r.current, ["kind", "contentSha256"]),
      unavailable = record(r.current, ["kind", "code"]);
    if (ready?.kind === "ready" && hash(ready.contentSha256))
      return Object.freeze({
        ok: true,
        templeId: request.templeId,
        ritualId: request.ritualId,
        defaultTimeZone: r.defaultTimeZone,
        current: Object.freeze({
          kind: "ready",
          contentSha256: ready.contentSha256,
        }),
      });
    if (
      unavailable?.kind === "unavailable" &&
      (unavailable.code === "UNSUPPORTED_CONTENT" ||
        unavailable.code === "INVALID_CONTENT")
    )
      return Object.freeze({
        ok: true,
        templeId: request.templeId,
        ritualId: request.ritualId,
        defaultTimeZone: r.defaultTimeZone,
        current: Object.freeze({ kind: "unavailable", code: unavailable.code }),
      });
    return null;
  });
}
/** A fresh creation must match the intent; a replay may describe a subsequently edited head. */
export function readCeremonyCreateReply(
  value: unknown,
  request: CreateCeremony,
): CeremonyCreateMetadataResult | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, ["ok", "replayed", "snapshot"]);
    if (!r || r.ok !== true || typeof r.replayed !== "boolean") return null;
    const s = record(r.snapshot, [
        "ceremonyId",
        "templeId",
        "ritualId",
        "headVersion",
        "latestRevision",
        "label",
        "draft",
      ]),
      d =
        s &&
        record(s.draft, ["contentSha256", "performanceInstantMs", "timeZone"]);
    if (
      !s ||
      !d ||
      s.ceremonyId !== request.ceremonyId ||
      s.templeId !== request.templeId ||
      s.ritualId !== request.ritualId ||
      !revision(s.headVersion, 1) ||
      !revision(s.latestRevision) ||
      !label(s.label) ||
      !hash(d.contentSha256) ||
      !instant(d.performanceInstantMs) ||
      !zone(d.timeZone)
    )
      return null;
    if (
      !r.replayed &&
      (s.headVersion !== 1 ||
        s.latestRevision !== 0 ||
        s.label !== null ||
        d.contentSha256 !== request.expectedContentSha256 ||
        d.performanceInstantMs !== request.performanceInstantMs ||
        d.timeZone !== request.timeZone)
    )
      return null;
    return Object.freeze({
      ok: true,
      replayed: r.replayed,
      snapshot: Object.freeze({
        ceremonyId: request.ceremonyId,
        templeId: request.templeId,
        ritualId: request.ritualId,
        headVersion: s.headVersion,
        latestRevision: s.latestRevision,
        label: s.label,
        draft: Object.freeze({
          contentSha256: d.contentSha256,
          performanceInstantMs: d.performanceInstantMs,
          timeZone: d.timeZone,
        }),
      }),
    });
  });
}

/** A same-ID probe exposes only whether the authorized hit matches this intent's scope. */
export function readCeremonyCreateProbe(
  value: unknown,
  request: CreateCeremony,
): CeremonyResult<{ readonly matching: boolean }> | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = readRitualWireRecord(value),
      s = r && readRitualWireRecord(r.snapshot);
    if (!s || !id(s.templeId)) return null;
    const parsed = readCeremonyPrivacyReply(value, {
      version: 1,
      expectedActorId: request.expectedActorId,
      templeId: s.templeId,
      ceremonyId: request.ceremonyId,
      afterRevision: 0,
    });
    return parsed?.ok
      ? Object.freeze({
          ok: true,
          matching:
            parsed.snapshot.templeId === request.templeId &&
            parsed.snapshot.ritualId === request.ritualId,
        })
      : null;
  });
}
/** Consent snapshots belong to the original enrollment and have monotonic, coupled state. */
export function readCeremonyConsentReply(
  value: unknown,
  scope: CeremonyConsentScope,
  minimumRevision = 0,
  pending?: SetCeremonyConsent,
): CeremonyConsentResult | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed)
      return consentFailures.has(failed.code)
        ? (failed as Extract<CeremonyConsentResult, { ok: false }>)
        : null;
    const r = record(value, ["ok", "snapshot", "unchanged"]),
      s =
        r &&
        record(r.snapshot, [
          "templeId",
          "membershipId",
          "allowed",
          "revision",
          "noticeVersion",
        ]);
    if (
      !r ||
      r.ok !== true ||
      typeof r.unchanged !== "boolean" ||
      !s ||
      s.templeId !== scope.templeId ||
      s.membershipId !== scope.membershipId ||
      !revision(s.revision, minimumRevision) ||
      typeof s.allowed !== "boolean" ||
      (s.allowed
        ? s.noticeVersion !== CEREMONY_CONSENT_NOTICE_VERSION ||
          s.revision === 0
        : s.noticeVersion !== null)
    )
      return null;
    if (!pending && !r.unchanged) return null;
    if (
      pending &&
      (s.allowed !== pending.allowed ||
        s.noticeVersion !== pending.noticeVersion ||
        (!r.unchanged && s.revision !== pending.expectedRevision + 1) ||
        s.revision < pending.expectedRevision)
    )
      return null;
    return Object.freeze({
      ok: true,
      unchanged: r.unchanged,
      snapshot: Object.freeze({
        templeId: scope.templeId,
        membershipId: scope.membershipId,
        allowed: s.allowed,
        revision: s.revision,
        noticeVersion: s.noticeVersion as 1 | null,
      }),
    });
  });
}
/** Validate current-state erasure acknowledgements without inventing CAS semantics. */
export function readCeremonyEraseReply(
  value: unknown,
  ceremonyId: string,
  minimumHead: number,
  entryId?: string,
): CeremonyResult<
  | {
      readonly ceremonyId: string;
      readonly headVersion: number;
      readonly cleared: boolean;
    }
  | {
      readonly ceremonyId: string;
      readonly headVersion: number;
      readonly entryId: string;
      readonly draftChanged: boolean;
      readonly retiredRevisions: number;
    }
> | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    if (entryId === undefined) {
      const r = record(value, ["ok", "ceremonyId", "headVersion", "cleared"]);
      return r?.ok === true &&
        r.ceremonyId === ceremonyId &&
        revision(r.headVersion, minimumHead) &&
        typeof r.cleared === "boolean"
        ? Object.freeze({
            ok: true,
            ceremonyId,
            headVersion: r.headVersion,
            cleared: r.cleared,
          })
        : null;
    }
    const r = record(value, [
      "ok",
      "ceremonyId",
      "headVersion",
      "entryId",
      "draftChanged",
      "retiredRevisions",
    ]);
    return r?.ok === true &&
      r.ceremonyId === ceremonyId &&
      r.entryId === entryId &&
      revision(r.headVersion, minimumHead) &&
      typeof r.draftChanged === "boolean" &&
      revision(r.retiredRevisions)
      ? Object.freeze({
          ok: true,
          ceremonyId,
          entryId,
          headVersion: r.headVersion,
          draftChanged: r.draftChanged,
          retiredRevisions: r.retiredRevisions,
        })
      : null;
  });
}
/** Withdrawal retries target exactly one immutable pin and payload digest. */
export function readCeremonyWithdrawReply(
  value: unknown,
  request: WithdrawCeremony,
): CeremonyResult<{ readonly withdrawn: true }> | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, ["ok", "pin", "payloadSha256", "withdrawn"]),
      pin = r && parseCeremonyPin(r.pin);
    return r?.ok === true &&
      r.withdrawn === true &&
      r.payloadSha256 === request.payloadSha256 &&
      pin &&
      Object.keys(pin).every(
        (key) =>
          pin[key as keyof typeof pin] === request.pin[key as keyof typeof pin],
      )
      ? Object.freeze({ ok: true, withdrawn: true })
      : null;
  });
}
