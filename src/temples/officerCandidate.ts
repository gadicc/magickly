import type { OfficerOperation } from "./officerCommands";
import {
  matchesOfficerEnrollment,
  type OfficerEnrollment,
  type OfficerHistoryWrites,
  validateOfficerHistoryChange,
} from "./officerHistoryChange";
import {
  type TempleOfficerHistory,
  templeOfficerService,
} from "./officerTerms";

type CandidateFailure =
  | "INVALID_HISTORY"
  | "INVALID_CHANGE"
  | "TARGET_NOT_FOUND"
  | "TARGET_EXISTS"
  | "CONFLICTING_OPERATIONS";

/** Safe code/message; an internal cause may contain IDs and must never be serialized to clients. */
export class InvalidOfficerCandidate extends Error {
  constructor(
    readonly code: CandidateFailure,
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}

/** Complete proposed graph and actual domain writes; neither grants access nor writes SQL. */
export interface OfficerCandidate {
  history: TempleOfficerHistory;
  writes: OfficerHistoryWrites;
}

function fail(code: CandidateFailure): never {
  throw new InvalidOfficerCandidate(code);
}

/**
 * Build from already-parsed operations and authorized, locked SQL projections.
 * Copies every fact; never mutates caller state. The service must supply its
 * canonical temple ID, database clock and actual enrollment lock facts. Full
 * candidate validation happens once after all operations and void cascades.
 */
export function buildOfficerCandidate(
  before: TempleOfficerHistory,
  templeId: string,
  operations: readonly OfficerOperation[],
  enrollments: ReadonlyMap<string, OfficerEnrollment>,
  nowMs: number,
): OfficerCandidate {
  try {
    if (before.terms.some((term) => term.templeId !== templeId))
      fail("INVALID_HISTORY");
    templeOfficerService(before, templeId);
    // Even cancelled/voided appointments retain their original enrollment reference.
    for (const row of before.appointments) {
      if (
        !matchesOfficerEnrollment(
          row,
          templeId,
          enrollments.get(row.membershipId),
        )
      )
        fail("INVALID_HISTORY");
    }
  } catch (cause) {
    throw new InvalidOfficerCandidate("INVALID_HISTORY", { cause });
  }
  const terms = new Map(before.terms.map((row) => [row.id, { ...row }]));
  const appointments = new Map(
    before.appointments.map((row) => [row.id, { ...row }]),
  );
  const term = (id: string) => terms.get(id) ?? fail("TARGET_NOT_FOUND");
  const appointment = (id: string) =>
    appointments.get(id) ?? fail("TARGET_NOT_FOUND");

  // Add/correct parents first, so submission order does not affect new child references.
  for (const op of operations) {
    if (op.kind !== "addTerm" && op.kind !== "correctTerm") continue;
    const values = {
      id: op.id,
      templeId,
      label: op.label,
      timeZone: op.timeZone,
      startsAtMs: Date.parse(op.startsAt),
      endsAtMs: op.endsAt === null ? null : Date.parse(op.endsAt),
    };
    if (op.kind === "addTerm") {
      if (terms.has(op.id)) fail("TARGET_EXISTS");
      terms.set(op.id, values);
    } else Object.assign(term(op.id), values);
  }
  for (const op of operations) {
    switch (op.kind) {
      case "appoint": {
        if (appointments.has(op.id)) fail("TARGET_EXISTS");
        term(op.termId);
        const enrollment = enrollments.get(op.membershipId);
        if (!enrollment || enrollment.templeId !== templeId)
          fail("TARGET_NOT_FOUND");
        appointments.set(op.id, {
          id: op.id,
          termId: op.termId,
          office: op.office,
          membershipId: op.membershipId,
          userId: enrollment.userId,
          ...(op.startsAt === null
            ? {}
            : { startsAtMs: Date.parse(op.startsAt) }),
          ...(op.endsAt === null ? {} : { endsAtMs: Date.parse(op.endsAt) }),
        });
        break;
      }
      case "correctAppointment": {
        const row = appointment(op.id);
        if (op.startsAt === null) delete row.startsAtMs;
        else row.startsAtMs = Date.parse(op.startsAt);
        if (op.endsAt === null) delete row.endsAtMs;
        else row.endsAtMs = Date.parse(op.endsAt);
        break;
      }
      case "withdrawAppointment": {
        const row = appointment(op.id);
        if (row.cancelledAtMs !== undefined || row.voidedAtMs !== undefined)
          fail("INVALID_CHANGE");
        row.cancelledAtMs = nowMs;
        break;
      }
      case "voidAppointment": {
        const row = appointment(op.id);
        if (row.voidedAtMs !== undefined) fail("INVALID_CHANGE");
        row.voidedAtMs = nowMs;
        row.voidReason = op.reason;
        break;
      }
    }
  }
  const explicitAppointments = new Set(
    operations
      .filter(
        (op) =>
          op.kind !== "addTerm" &&
          op.kind !== "correctTerm" &&
          op.kind !== "voidTerm",
      )
      .map((op) => op.id),
  );
  for (const op of operations) {
    if (op.kind !== "voidTerm") continue;
    const parent = term(op.id);
    if (parent.voidedAtMs !== undefined) fail("INVALID_CHANGE");
    parent.voidedAtMs = nowMs;
    parent.voidReason = op.reason;
    for (const child of appointments.values()) {
      if (child.termId !== parent.id) continue;
      if (explicitAppointments.has(child.id)) fail("CONFLICTING_OPERATIONS");
      if (child.voidedAtMs !== undefined) continue;
      child.voidedAtMs = nowMs;
      child.voidReason = op.reason;
    }
  }
  const history = {
    terms: [...terms.values()],
    appointments: [...appointments.values()],
  };
  try {
    const writes = validateOfficerHistoryChange(
      before,
      history,
      templeId,
      enrollments,
      nowMs,
    );
    return { history, writes };
  } catch (cause) {
    throw new InvalidOfficerCandidate("INVALID_CHANGE", { cause });
  }
}
