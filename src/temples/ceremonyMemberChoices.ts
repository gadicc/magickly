import { isWellFormedRitualText } from "../doc/ritualUnicode";
import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { isParticipantSettingsId as id } from "./participantSettings";

export const CEREMONY_MEMBER_PAGE_SIZE = 50;
export const CEREMONY_MEMBER_LABEL_CODEPOINTS = 128;
export type CeremonyMemberChoiceFailure =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "UNAVAILABLE";
interface Scope {
  readonly version: 1;
  readonly expectedActorId: string;
  readonly templeId: string;
}
/** Exclusive current-state cursor, using exactly the SQL bounded C-collated display key. */
export interface CeremonyMemberCursor {
  readonly sortKey: string;
  readonly membershipId: string;
}
export interface ListCeremonyMembers extends Scope {
  readonly after: CeremonyMemberCursor | null;
}
/** Selected off-page enrollments are resolved independently; absence never triggers relinking. */
export interface ReadCeremonyMembers extends Scope {
  readonly membershipIds: readonly string[];
}
/** Current labels only; no user IDs, forms, consent or historical profile fields. */
export interface CeremonyMemberChoice extends CeremonyMemberCursor {
  readonly displayName: string;
  readonly nameTruncated: boolean;
  readonly motto: string | null;
  readonly mottoTruncated: boolean;
}
export type CeremonyMemberChoicesResult<T> =
  | ({
      readonly ok: true;
      readonly templeId: string;
      readonly members: readonly CeremonyMemberChoice[];
    } & T)
  | { readonly ok: false; readonly code: CeremonyMemberChoiceFailure };
export type CeremonyMemberPage = CeremonyMemberChoicesResult<{
  readonly nextCursor: CeremonyMemberCursor | null;
}>;
export type CeremonySelectedMembers = CeremonyMemberChoicesResult<object>;
const scopeKeys = ["version", "expectedActorId", "templeId"];
function record(value: unknown, keys: readonly string[]) {
  const r = readRitualWireRecord(value);
  return ritualWireKeys(r, keys) ? r : null;
}
function guarded<T>(work: () => T | null): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}
function label(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 256 &&
    !value.includes("\0") &&
    isWellFormedRitualText(value) &&
    Array.from(value).length <= CEREMONY_MEMBER_LABEL_CODEPOINTS
  );
}
function scope(r: Record<string, unknown> | null): Scope | null {
  return r?.version === 1 && id(r.expectedActorId) && id(r.templeId)
    ? { version: 1, expectedActorId: r.expectedActorId, templeId: r.templeId }
    : null;
}
function cursor(value: unknown): CeremonyMemberCursor | null {
  const r = record(value, ["sortKey", "membershipId"]);
  return r && label(r.sortKey) && id(r.membershipId)
    ? Object.freeze({ sortKey: r.sortKey, membershipId: r.membershipId })
    : null;
}
/** Strict closed request parser; does not normalize cursor whitespace or identities. */
export function parseListCeremonyMembers(
  value: unknown,
): ListCeremonyMembers | null {
  return guarded(() => {
    const r = record(value, [...scopeKeys, "after"]),
      s = scope(r);
    if (!s || !r) return null;
    const after = r.after === null ? null : cursor(r.after);
    return r.after !== null && !after ? null : Object.freeze({ ...s, after });
  });
}
/** Require sorted, unique original enrollments, bounded by the role count. */
export function parseReadCeremonyMembers(
  value: unknown,
): ReadCeremonyMembers | null {
  return guarded(() => {
    const r = record(value, [...scopeKeys, "membershipIds"]),
      s = scope(r);
    if (
      !s ||
      !r ||
      !Array.isArray(r.membershipIds) ||
      r.membershipIds.length > 64
    )
      return null;
    const items = readRitualWireArray(r.membershipIds, r.membershipIds.length);
    if (!items) return null;
    let previous = "";
    const ids: string[] = [];
    for (const item of items) {
      if (!id(item) || item <= previous) return null;
      ids.push(item);
      previous = item;
    }
    return Object.freeze({ ...s, membershipIds: Object.freeze(ids) });
  });
}
/** UTF-8 C collation orders valid Unicode by code point, unlike JavaScript UTF-16 comparison. */
export function compareCeremonyMemberKeys(a: string, b: string): number {
  const aa = Array.from(a),
    bb = Array.from(b);
  for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
    const difference =
      (aa[i].codePointAt(0) ?? 0) - (bb[i].codePointAt(0) ?? 0);
    if (difference) return difference < 0 ? -1 : 1;
  }
  return aa.length - bb.length;
}
function after(a: CeremonyMemberCursor, b: CeremonyMemberCursor) {
  const compared = compareCeremonyMemberKeys(a.sortKey, b.sortKey);
  return compared > 0 || (compared === 0 && a.membershipId > b.membershipId);
}
function choice(value: unknown): CeremonyMemberChoice | null {
  const r = record(value, [
    "membershipId",
    "sortKey",
    "displayName",
    "nameTruncated",
    "motto",
    "mottoTruncated",
  ]);
  if (
    !r ||
    !id(r.membershipId) ||
    !label(r.sortKey) ||
    !label(r.displayName) ||
    r.sortKey !== r.displayName ||
    typeof r.nameTruncated !== "boolean" ||
    !(r.motto === null || label(r.motto)) ||
    typeof r.mottoTruncated !== "boolean" ||
    (r.nameTruncated && Array.from(r.displayName).length !== 128) ||
    (r.mottoTruncated &&
      (r.motto === null || Array.from(r.motto).length !== 128))
  )
    return null;
  return Object.freeze({
    membershipId: r.membershipId,
    sortKey: r.sortKey,
    displayName: r.displayName,
    nameTruncated: r.nameTruncated,
    motto: r.motto,
    mottoTruncated: r.mottoTruncated,
  });
}
const failures = new Set<CeremonyMemberChoiceFailure>([
  "INVALID_REQUEST",
  "NOT_AUTHENTICATED",
  "ACCOUNT_CHANGED",
  "NOT_FOUND",
  "UNAVAILABLE",
]);
function failure(
  value: unknown,
): Extract<CeremonyMemberPage, { ok: false }> | null {
  const r = record(value, ["ok", "code"]);
  return r?.ok === false &&
    typeof r.code === "string" &&
    failures.has(r.code as CeremonyMemberChoiceFailure)
    ? Object.freeze({ ok: false, code: r.code as CeremonyMemberChoiceFailure })
    : null;
}
/** Own one ascending current-state page, with an exact last-row cursor. */
export function readCeremonyMemberPage(
  value: unknown,
  request: ListCeremonyMembers,
): CeremonyMemberPage | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, ["ok", "templeId", "members", "nextCursor"]);
    if (
      r?.ok !== true ||
      r.templeId !== request.templeId ||
      !Array.isArray(r.members) ||
      r.members.length > CEREMONY_MEMBER_PAGE_SIZE
    )
      return null;
    const items = readRitualWireArray(r.members, r.members.length);
    if (!items) return null;
    const members: CeremonyMemberChoice[] = [],
      seen = new Set<string>();
    let boundary = request.after;
    for (const item of items) {
      const member = choice(item);
      if (
        !member ||
        seen.has(member.membershipId) ||
        (boundary && !after(member, boundary))
      )
        return null;
      members.push(member);
      seen.add(member.membershipId);
      boundary = member;
    }
    const nextCursor = r.nextCursor === null ? null : cursor(r.nextCursor),
      last = members.at(-1);
    if (
      r.nextCursor !== null &&
      (!nextCursor ||
        members.length !== CEREMONY_MEMBER_PAGE_SIZE ||
        !last ||
        nextCursor.membershipId !== last.membershipId ||
        nextCursor.sortKey !== last.sortKey)
    )
      return null;
    return Object.freeze({
      ok: true,
      templeId: request.templeId,
      members: Object.freeze(members),
      nextCursor,
    });
  });
}
/** Missing requested IDs mean unavailable, while a failed lookup means unknown status. */
export function readCeremonySelectedMembers(
  value: unknown,
  request: ReadCeremonyMembers,
): CeremonySelectedMembers | null {
  return guarded(() => {
    const failed = failure(value);
    if (failed) return failed;
    const r = record(value, ["ok", "templeId", "members"]);
    if (
      r?.ok !== true ||
      r.templeId !== request.templeId ||
      !Array.isArray(r.members) ||
      r.members.length > request.membershipIds.length
    )
      return null;
    const items = readRitualWireArray(r.members, r.members.length);
    if (!items) return null;
    const requested = new Set(request.membershipIds),
      members: CeremonyMemberChoice[] = [];
    let previous = "";
    for (const item of items) {
      const member = choice(item);
      if (
        !member ||
        !requested.has(member.membershipId) ||
        member.membershipId <= previous
      )
        return null;
      members.push(member);
      previous = member.membershipId;
    }
    return Object.freeze({
      ok: true,
      templeId: request.templeId,
      members: Object.freeze(members),
    });
  });
}
