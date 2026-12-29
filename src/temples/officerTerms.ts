import {
  hasVisibleRitualText,
  isWellFormedRitualText,
} from "../doc/ritualUnicode";
import { isTempleOfficerKey } from "./officerKeys";

/** A retrospective correction marker; it preserves the original fact and reason. */
export interface OfficerHistoryVoid {
  voidedAtMs?: number;
  voidReason?: string;
}

/** A temple's named period; dates are chosen installation dates, not computed equinoxes. */
export interface TempleOfficerTerm extends OfficerHistoryVoid {
  id: string;
  templeId: string;
  label: string;
  /** Display/input zone for the chosen installation dates; interval arithmetic uses UTC instants. */
  timeZone: string;
  startsAtMs: number;
  /** Unknown until the next installation is scheduled; closing retains the term. */
  endsAtMs: number | null;
}

/** Historical appointment; optional bounds record a replacement within its parent term. */
export interface TempleOfficerAppointment extends OfficerHistoryVoid {
  id: string;
  termId: string;
  /** Canonical ASCII office key, never a display label or a localized spelling. */
  office: string;
  /** Stable person identity, independent of a deletable current membership grant. */
  userId: string;
  /** Original retained enrollment identity, never substituted by a later rejoin. */
  membershipId: string;
  startsAtMs?: number;
  endsAtMs?: number;
  /** Withdrawn before service: no later than startsAtMs, or the inherited term start. */
  cancelledAtMs?: number;
}

/** Resolved service facts contain no copied names, titles or pronouns, and grant no access. */
export interface TempleOfficerService {
  appointmentId: string;
  termId: string;
  office: string;
  userId: string;
  membershipId: string;
  startsAtMs: number;
  endsAtMs: number | null;
}

/**
 * Inputs must already be authorized by the caller; this module performs no membership reads.
 * The supplied graph must have globally unique IDs and complete term references,
 * including when it contains multiple temples. Selection then scopes service to one temple.
 * Cancelled appointments stay in the graph; selected-temple rows are validated but contribute no service.
 */
export interface TempleOfficerHistory {
  terms: readonly TempleOfficerTerm[];
  appointments: readonly TempleOfficerAppointment[];
}

/** Exact UTC milliseconds supported by JavaScript Date, including historical bounds. */
export const isOfficerHistoryInstant = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  Math.abs(value) <= 8_640_000_000_000_000;

function assertInstant(value: number) {
  if (!isOfficerHistoryInstant(value))
    throw new TypeError("Invalid officer-history date");
}

function assertVoid(value: OfficerHistoryVoid): boolean {
  if ((value.voidedAtMs !== undefined) !== (value.voidReason !== undefined))
    throw new TypeError("Officer void needs a time and reason");
  if (value.voidedAtMs === undefined) return false;
  assertInstant(value.voidedAtMs);
  if (
    typeof value.voidReason !== "string" ||
    value.voidReason.length > 500 ||
    value.voidReason.includes("\0") ||
    !isWellFormedRitualText(value.voidReason) ||
    !hasVisibleRitualText(value.voidReason)
  )
    throw new TypeError("Officer void needs a visible reason");
  return true;
}

/** Resolve half-open service intervals, validating but omitting cancelled rows without altering history. */
export function templeOfficerService(
  history: TempleOfficerHistory,
  templeId: string,
): TempleOfficerService[] {
  const terms = new Map<string, TempleOfficerTerm>();
  const allTermIds = new Set<string>();
  for (const term of history.terms) {
    if (allTermIds.has(term.id)) throw new TypeError("Duplicate officer term");
    allTermIds.add(term.id);
    if (term.templeId !== templeId) continue;
    assertInstant(term.startsAtMs);
    if (term.endsAtMs !== null) {
      assertInstant(term.endsAtMs);
      if (term.endsAtMs <= term.startsAtMs)
        throw new TypeError("Invalid officer term interval");
    }
    if (!term.label.trim()) throw new TypeError("Officer term needs a label");
    if (typeof term.timeZone !== "string" || !term.timeZone.trim())
      throw new TypeError("Invalid temple timezone");
    try {
      new Intl.DateTimeFormat("en", { timeZone: term.timeZone });
    } catch {
      throw new TypeError("Invalid temple timezone");
    }
    assertVoid(term);
    terms.set(term.id, term);
  }
  const orderedTerms = [...terms.values()]
    .filter((term) => term.voidedAtMs === undefined)
    .sort((a, b) => a.startsAtMs - b.startsAtMs);
  for (let i = 1; i < orderedTerms.length; i++) {
    const before = orderedTerms[i - 1],
      after = orderedTerms[i];
    if (before.endsAtMs === null || before.endsAtMs > after.startsAtMs)
      throw new TypeError("Overlapping officer terms");
  }
  const seen = new Set<string>();
  const service: TempleOfficerService[] = [];
  for (const appointment of history.appointments) {
    if (seen.has(appointment.id))
      throw new TypeError("Duplicate officer appointment");
    seen.add(appointment.id);
    if (!allTermIds.has(appointment.termId))
      throw new TypeError("Appointment references an unknown term");
    const term = terms.get(appointment.termId);
    if (!term) continue;
    if (!isTempleOfficerKey(appointment.office))
      throw new TypeError("Appointment needs a canonical office key");
    if (!appointment.userId.trim())
      throw new TypeError("Appointment needs a member");
    if (!appointment.membershipId.trim())
      throw new TypeError("Appointment needs an enrollment");
    const voided = assertVoid(appointment);
    for (const instant of [
      appointment.startsAtMs,
      appointment.endsAtMs,
      appointment.cancelledAtMs,
    ])
      if (instant !== undefined) assertInstant(instant);
    if (appointment.startsAtMs !== undefined) {
      if (
        appointment.endsAtMs !== undefined &&
        appointment.endsAtMs <= appointment.startsAtMs
      )
        throw new TypeError("Invalid original appointment interval");
      if (
        appointment.cancelledAtMs !== undefined &&
        appointment.cancelledAtMs > appointment.startsAtMs
      )
        throw new TypeError("Cancellation must precede officer service");
    }
    if (term.voidedAtMs !== undefined && !voided)
      throw new TypeError("A void term requires void appointments");
    // Retained erroneous facts must not constrain a corrected parent's interval.
    if (voided) continue;
    const startsAtMs = appointment.startsAtMs ?? term.startsAtMs;
    const endsAtMs = appointment.endsAtMs ?? term.endsAtMs;
    assertInstant(startsAtMs);
    if (endsAtMs !== null) assertInstant(endsAtMs);
    if (
      startsAtMs < term.startsAtMs ||
      (endsAtMs !== null && endsAtMs <= startsAtMs) ||
      (term.endsAtMs !== null &&
        (endsAtMs === null || endsAtMs > term.endsAtMs))
    )
      throw new TypeError(
        appointment.cancelledAtMs === undefined
          ? "Appointment must fit inside its term"
          : `Appointment must fit inside its term: cancelled appointment ${appointment.id} must be voided to correct its parent dates`,
      );
    if (appointment.cancelledAtMs !== undefined) {
      assertInstant(appointment.cancelledAtMs);
      if (appointment.cancelledAtMs > startsAtMs)
        throw new TypeError(
          `Cancellation must precede officer service: cancelled appointment ${appointment.id} must be voided to correct its parent dates`,
        );
      continue;
    }
    service.push({
      appointmentId: appointment.id,
      termId: term.id,
      office: appointment.office,
      userId: appointment.userId,
      membershipId: appointment.membershipId,
      startsAtMs,
      endsAtMs,
    });
  }
  service.sort(
    (a, b) =>
      (a.office < b.office ? -1 : a.office > b.office ? 1 : 0) ||
      a.startsAtMs - b.startsAtMs,
  );
  for (let i = 1; i < service.length; i++) {
    const before = service[i - 1],
      after = service[i];
    if (
      before.office === after.office &&
      (before.endsAtMs === null || before.endsAtMs > after.startsAtMs)
    )
      throw new TypeError("Overlapping appointments for an office");
  }
  return service;
}

/** Select the roster for an explicit server/ceremony instant; expiration never deletes history. */
export function templeOfficersAt(
  history: TempleOfficerHistory,
  templeId: string,
  atMs: number,
): TempleOfficerService[] {
  assertInstant(atMs);
  return templeOfficerService(history, templeId).filter(
    (appointment) =>
      appointment.startsAtMs <= atMs &&
      (appointment.endsAtMs === null || atMs < appointment.endsAtMs),
  );
}

/** Select service at an explicit instant, restricted to exact currently active enrollment IDs. */
export function templeEligibleOfficersAt(
  history: TempleOfficerHistory,
  templeId: string,
  atMs: number,
  activeMembershipIds: ReadonlySet<string>,
): TempleOfficerService[] {
  return templeOfficersAt(history, templeId, atMs).filter((row) =>
    activeMembershipIds.has(row.membershipId),
  );
}

/** Historical tenure counts appointments and elapsed service, never ceremony participation. */
export function templeOfficerTenure(
  history: TempleOfficerHistory,
  templeId: string,
  userId: string,
  office: string,
  range: { fromMs: number; toMs: number; asOfMs: number },
): { appointments: number; terms: number; elapsedMs: number } {
  if (!isTempleOfficerKey(office))
    throw new TypeError("Tenure query needs a canonical office key");
  if (!userId.trim()) throw new TypeError("Tenure query needs a member");
  assertInstant(range.fromMs);
  assertInstant(range.toMs);
  assertInstant(range.asOfMs);
  if (range.toMs <= range.fromMs)
    throw new TypeError("Invalid officer-history range");
  let appointments = 0,
    elapsedMs = 0;
  const terms = new Set<string>();
  for (const item of templeOfficerService(history, templeId)) {
    if (item.userId !== userId || item.office !== office) continue;
    const start = Math.max(range.fromMs, item.startsAtMs);
    const end = Math.min(
      range.toMs,
      item.endsAtMs ?? range.asOfMs,
      range.asOfMs,
    );
    if (start >= end) continue;
    appointments++;
    terms.add(item.termId);
    elapsedMs += end - start;
  }
  return { appointments, terms: terms.size, elapsedMs };
}
