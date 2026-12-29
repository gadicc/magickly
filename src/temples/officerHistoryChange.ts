import {
  isOfficerHistoryInstant,
  type TempleOfficerAppointment,
  type TempleOfficerHistory,
  type TempleOfficerTerm,
  templeOfficerService,
} from "./officerTerms";

/** Authorized SQL projection of one original enrollment; no profile or grant inference. */
export interface OfficerEnrollment {
  membershipId: string;
  userId: string;
  templeId: string;
  leftAtMs: number | null;
  /** The caller actually locked this exact current grant before the counter. */
  grantLocked: boolean;
}

const termFields = [
  "id",
  "templeId",
  "label",
  "timeZone",
  "startsAtMs",
  "endsAtMs",
] as const;
const appointmentFields = [
  "id",
  "termId",
  "office",
  "userId",
  "membershipId",
  "startsAtMs",
  "endsAtMs",
  "cancelledAtMs",
] as const;
const voidFields = ["voidedAtMs", "voidReason"] as const;
type NoMissingFields<T extends never> = T;
type _TermFieldsCovered = NoMissingFields<
  Exclude<
    keyof TempleOfficerTerm,
    (typeof termFields)[number] | (typeof voidFields)[number]
  >
>;
type _AppointmentFieldsCovered = NoMissingFields<
  Exclude<
    keyof TempleOfficerAppointment,
    (typeof appointmentFields)[number] | (typeof voidFields)[number]
  >
>;
const changed = <T>(before: T, after: T, keys: readonly (keyof T)[]) =>
  keys.some((key) => before[key] !== after[key]);

/** New IDs require plain INSERT; updated rows require temple-scoped UPDATE, never upsert. */
export interface OfficerFactWrites<T> {
  inserted: readonly T[];
  updated: readonly T[];
}

/** Domain rows that actually changed; SQL owns metadata and maps insert conflicts generically. */
export interface OfficerHistoryWrites {
  terms: OfficerFactWrites<TempleOfficerTerm>;
  appointments: OfficerFactWrites<TempleOfficerAppointment>;
}

function factWrites<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
  fields: readonly (keyof T)[],
): OfficerFactWrites<T> {
  const original = new Map(before.map((row) => [row.id, row]));
  const inserted: T[] = [],
    updated: T[] = [];
  for (const row of after) {
    const old = original.get(row.id);
    if (!old) inserted.push(row);
    else if (changed(old, row, fields)) updated.push(row);
  }
  return { inserted, updated };
}

function officerHistoryWrites(
  before: TempleOfficerHistory,
  after: TempleOfficerHistory,
): OfficerHistoryWrites {
  return {
    terms: factWrites(before.terms, after.terms, [
      ...termFields,
      ...voidFields,
    ]),
    appointments: factWrites(before.appointments, after.appointments, [
      ...appointmentFields,
      ...voidFields,
    ]),
  };
}

/** Original lineage only; this does not assert dates, grant locks or actor authorization. */
export function matchesOfficerEnrollment(
  appointment: Pick<TempleOfficerAppointment, "membershipId" | "userId">,
  templeId: string,
  enrollment: OfficerEnrollment | undefined,
): enrollment is OfficerEnrollment {
  return (
    !!enrollment &&
    enrollment.membershipId === appointment.membershipId &&
    enrollment.userId === appointment.userId &&
    enrollment.templeId === templeId
  );
}

function checkTerm(
  before: TempleOfficerTerm,
  after: TempleOfficerTerm,
  nowMs: number,
) {
  if (before.templeId !== after.templeId)
    throw new TypeError("Officer term identity is immutable");
  if (before.voidedAtMs !== undefined) {
    if (changed(before, after, [...termFields, ...voidFields]))
      throw new TypeError("Voided officer facts are terminal");
  } else if (after.voidedAtMs !== undefined) {
    if (after.voidedAtMs !== nowMs || changed(before, after, termFields))
      throw new TypeError("Void must retain the original officer fact");
  }
}

function checkAppointment(
  before: TempleOfficerAppointment,
  after: TempleOfficerAppointment,
  originalTerm: TempleOfficerTerm,
  nowMs: number,
) {
  if (changed(before, after, ["termId", "office", "userId", "membershipId"]))
    throw new TypeError("Officer appointment identity is immutable");
  if (before.voidedAtMs !== undefined) {
    if (changed(before, after, [...appointmentFields, ...voidFields]))
      throw new TypeError("Voided officer facts are terminal");
  } else if (after.voidedAtMs !== undefined) {
    if (after.voidedAtMs !== nowMs || changed(before, after, appointmentFields))
      throw new TypeError("Void must retain the original officer fact");
  } else if (before.cancelledAtMs !== undefined) {
    if (changed(before, after, appointmentFields))
      throw new TypeError("Cancelled officer facts may only become void");
  } else if (after.cancelledAtMs !== undefined) {
    if (
      after.cancelledAtMs !== nowMs ||
      nowMs > (before.startsAtMs ?? originalTerm.startsAtMs) ||
      changed(before, after, ["startsAtMs", "endsAtMs"])
    )
      throw new TypeError("Withdrawal must precede the original service start");
  }
}

/**
 * Validate a complete single-temple candidate before publication. Inputs and lock
 * facts are supplied by the authorized service, never trusted from a client.
 * No SQL, actor reads or mutations occur here; cancellation/void times are server-derived.
 * Returns classified writes only after every check passes. New rows' initial
 * terminal state is constrained by the builder, rather than accepted client fields.
 */
export function validateOfficerHistoryChange(
  before: TempleOfficerHistory,
  after: TempleOfficerHistory,
  templeId: string,
  enrollments: ReadonlyMap<string, OfficerEnrollment>,
  nowMs: number,
): OfficerHistoryWrites {
  if (!isOfficerHistoryInstant(nowMs))
    throw new TypeError("Invalid officer-history date");
  if (
    [...before.terms, ...after.terms].some((term) => term.templeId !== templeId)
  )
    throw new TypeError("Officer change must stay within one temple");
  templeOfficerService(before, templeId);
  const service = templeOfficerService(after, templeId);
  const terms = new Map(after.terms.map((row) => [row.id, row]));
  const originalTerms = new Map(before.terms.map((row) => [row.id, row]));
  const appointments = new Map(after.appointments.map((row) => [row.id, row]));
  for (const term of before.terms) {
    const next = terms.get(term.id);
    if (!next) throw new TypeError("Officer facts must be retained");
    checkTerm(term, next, nowMs);
  }
  for (const appointment of before.appointments) {
    const next = appointments.get(appointment.id);
    if (!next) throw new TypeError("Officer facts must be retained");
    checkAppointment(
      appointment,
      next,
      originalTerms.get(appointment.termId)!,
      nowMs,
    );
  }
  for (const appointment of after.appointments) {
    const enrollment = enrollments.get(appointment.membershipId);
    if (
      !matchesOfficerEnrollment(appointment, templeId, enrollment) ||
      typeof enrollment.grantLocked !== "boolean" ||
      (enrollment.leftAtMs !== null &&
        !isOfficerHistoryInstant(enrollment.leftAtMs))
    )
      throw new TypeError("Officer enrollment identity is invalid");
  }
  for (const appointment of service) {
    const enrollment = enrollments.get(appointment.membershipId)!;
    if (enrollment.leftAtMs !== null) {
      if (
        appointment.endsAtMs === null ||
        appointment.endsAtMs > enrollment.leftAtMs
      )
        throw new TypeError("Officer service exceeds its closed enrollment");
    } else if (
      (appointment.endsAtMs === null || appointment.endsAtMs > nowMs) &&
      !enrollment.grantLocked
    )
      throw new TypeError(
        "Current or future officer needs a locked enrollment",
      );
  }
  return officerHistoryWrites(before, after);
}
