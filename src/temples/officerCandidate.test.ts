import { describe, expect, it } from "vitest";
import { buildOfficerCandidate } from "./officerCandidate";
import { parseOfficerBatch } from "./officerCommands";
import type { OfficerEnrollment } from "./officerHistoryChange";
import { type TempleOfficerHistory, templeOfficersAt } from "./officerTerms";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const templeId = id(500),
  spring = Date.parse("2027-04-09T16:00:00.000Z"),
  autumn = Date.parse("2027-10-01T16:00:00.000Z"),
  now = spring + 1000;
const iso = (value: number) => new Date(value).toISOString();
function fixture(): TempleOfficerHistory {
  return {
    terms: [
      {
        id: id(10),
        templeId,
        label: "Prior",
        timeZone: "Asia/Jerusalem",
        startsAtMs: spring - 10000,
        endsAtMs: spring,
      },
      {
        id: id(20),
        templeId,
        label: "Current",
        timeZone: "Asia/Jerusalem",
        startsAtMs: spring,
        endsAtMs: autumn,
      },
    ],
    appointments: [
      {
        id: id(11),
        termId: id(10),
        office: "stolistes",
        userId: id(101),
        membershipId: id(1),
      },
      {
        id: id(21),
        termId: id(20),
        office: "stolistes",
        userId: id(102),
        membershipId: id(2),
      },
    ],
  };
}
function enrollments() {
  return new Map<string, OfficerEnrollment>([
    [
      id(1),
      {
        membershipId: id(1),
        userId: id(101),
        templeId,
        leftAtMs: spring,
        grantLocked: false,
      },
    ],
    [
      id(2),
      {
        membershipId: id(2),
        userId: id(102),
        templeId,
        leftAtMs: null,
        grantLocked: true,
      },
    ],
    [
      id(3),
      {
        membershipId: id(3),
        userId: id(103),
        templeId,
        leftAtMs: null,
        grantLocked: true,
      },
    ],
  ]);
}
function build(
  history: TempleOfficerHistory,
  operations: unknown[],
  clock = now,
  periods = enrollments(),
) {
  const parsed = parseOfficerBatch({
    version: 1,
    operationId: id(900),
    expectedActorId: id(901),
    templeId,
    expectedRevision: 0,
    operations,
  });
  return buildOfficerCandidate(
    history,
    templeId,
    parsed.operations,
    periods,
    clock,
  );
}
const correctTerm = (row: TempleOfficerHistory["terms"][number]) => ({
  kind: "correctTerm",
  id: row.id,
  label: row.label,
  timeZone: row.timeZone,
  startsAt: iso(row.startsAtMs),
  endsAt: row.endsAtMs === null ? null : iso(row.endsAtMs),
});
const appoint = () => ({
  kind: "appoint",
  id: id(31),
  termId: id(20),
  membershipId: id(3),
  office: "stolistes",
  startsAt: iso(now),
  endsAt: null,
});

describe("complete officer candidate construction", () => {
  it("preserves unchanged facts and produces no SQL writes for no-op corrections", () => {
    const before = fixture(),
      encoded = JSON.stringify(before);
    for (const row of [...before.terms, ...before.appointments])
      Object.freeze(row);
    Object.freeze(before.terms);
    Object.freeze(before.appointments);
    Object.freeze(before);
    const result = build(before, [
      correctTerm(before.terms[1]),
      { kind: "correctAppointment", id: id(21), startsAt: null, endsAt: null },
    ]);
    expect(result.writes).toEqual({
      terms: { inserted: [], updated: [] },
      appointments: { inserted: [], updated: [] },
    });
    expect(result.history.terms).not.toBe(before.terms);
    expect(result.history.appointments[1]).not.toBe(before.appointments[1]);
    expect(JSON.stringify(before)).toBe(encoded);
  });

  it("adds a successor roster independently of whether children precede the new term in the request", () => {
    const ops = [
      { ...appoint(), termId: id(30), startsAt: null },
      {
        kind: "addTerm",
        id: id(30),
        label: "Autumn",
        timeZone: "Asia/Jerusalem",
        startsAt: iso(autumn),
        endsAt: null,
      },
    ];
    for (const operations of [ops, [...ops].reverse()]) {
      const result = build(fixture(), operations);
      expect(result.writes.terms.inserted).toHaveLength(1);
      expect(result.writes.appointments.inserted).toHaveLength(1);
      expect(
        templeOfficersAt(result.history, templeId, autumn).map(
          (row) => row.userId,
        ),
      ).toEqual([id(103)]);
    }
  });

  it("validates final swapped installation dates without rejecting a temporary intermediate overlap", () => {
    const before = fixture();
    before.appointments = [];
    const first = correctTerm(before.terms[0]),
      second = correctTerm(before.terms[1]);
    const result = build(before, [
      { ...first, startsAt: second.startsAt, endsAt: second.endsAt },
      { ...second, startsAt: first.startsAt, endsAt: first.endsAt },
    ]);
    expect(result.writes.terms.updated).toHaveLength(2);
  });

  it("records a real replacement as an ended predecessor and a distinct new appointment", () => {
    const result = build(fixture(), [
      appoint(),
      {
        kind: "correctAppointment",
        id: id(21),
        startsAt: null,
        endsAt: iso(now),
      },
    ]);
    expect(result.history.appointments).toHaveLength(3);
    expect(result.writes.appointments.updated).toHaveLength(1);
    expect(result.writes.appointments.inserted).toHaveLength(1);
    expect(
      templeOfficersAt(result.history, templeId, now).map((row) => row.userId),
    ).toEqual([id(103)]);
    expect(result.history.appointments[1]).toMatchObject({
      membershipId: id(2),
      userId: id(102),
      endsAtMs: now,
    });
  });

  it("rejects an overlapping replacement without mutating any original fact", () => {
    const before = fixture(),
      encoded = JSON.stringify(before);
    expect(() => build(before, [appoint()])).toThrow("INVALID_CHANGE");
    expect(JSON.stringify(before)).toBe(encoded);
  });

  it("voids a whole term and its children without extending the preceding installation", () => {
    const result = build(fixture(), [
      { kind: "voidTerm", id: id(20), reason: "Wrong installation" },
    ]);
    expect(result.writes.terms.updated).toHaveLength(1);
    expect(result.writes.appointments.updated).toHaveLength(1);
    expect(result.history.terms[0].endsAtMs).toBe(spring);
    expect(result.history.terms[1]).toMatchObject({
      voidedAtMs: now,
      voidReason: "Wrong installation",
    });
    expect(result.history.appointments[1]).toMatchObject({
      voidedAtMs: now,
      voidReason: "Wrong installation",
    });
    expect(templeOfficersAt(result.history, templeId, now)).toEqual([]);
  });

  it("cascades to cancelled children but retains already-void children and their original reasons", () => {
    const before = fixture();
    before.appointments = [
      ...before.appointments,
      {
        ...before.appointments[1],
        id: id(22),
        office: "dadouchos",
        voidedAtMs: spring - 1,
        voidReason: "Earlier correction",
      },
      {
        ...before.appointments[1],
        id: id(23),
        office: "sentinel",
        cancelledAtMs: spring - 1,
      },
    ];
    const result = build(before, [
      { kind: "voidTerm", id: id(20), reason: "Wrong term" },
    ]);
    expect(result.writes.appointments.updated.map((row) => row.id)).toEqual([
      id(21),
      id(23),
    ]);
    expect(result.history.appointments[2]).toEqual(before.appointments[2]);
    expect(result.history.appointments[3]).toMatchObject({
      cancelledAtMs: spring - 1,
      voidedAtMs: now,
      voidReason: "Wrong term",
    });
  });

  it.each(["voidAppointment", "correctAppointment", "appoint"])(
    "refuses a parent void conflicting with an explicit child %s",
    (kind) => {
      const child =
        kind === "voidAppointment"
          ? { kind, id: id(21), reason: "Separate" }
          : kind === "correctAppointment"
            ? { kind, id: id(21), startsAt: null, endsAt: null }
            : { ...appoint(), office: "dadouchos" };
      for (const operations of [
        [child, { kind: "voidTerm", id: id(20), reason: "Parent" }],
        [{ kind: "voidTerm", id: id(20), reason: "Parent" }, child],
      ]) {
        expect(() => build(fixture(), operations)).toThrow(
          "CONFLICTING_OPERATIONS",
        );
      }
    },
  );

  it("retains a voided cancellation while correcting the parent's start", () => {
    const before = fixture();
    before.terms = [before.terms[1]];
    before.appointments = [
      { ...before.appointments[1], cancelledAtMs: spring - 1 },
    ];
    const result = build(before, [
      { kind: "voidAppointment", id: id(21), reason: "Mistaken cancellation" },
      { ...correctTerm(before.terms[0]), startsAt: iso(spring - 2) },
    ]);
    expect(result.history.appointments[0]).toMatchObject({
      cancelledAtMs: spring - 1,
      voidedAtMs: now,
      membershipId: id(2),
    });
    expect(result.writes.terms.updated).toHaveLength(1);
    expect(result.writes.appointments.updated).toHaveLength(1);
  });

  it("withdraws only before the original service starts, using the supplied server clock", () => {
    const result = build(
      fixture(),
      [{ kind: "withdrawAppointment", id: id(21) }],
      spring - 1,
    );
    expect(result.history.appointments[1]).toMatchObject({
      cancelledAtMs: spring - 1,
    });
    expect(() =>
      build(fixture(), [{ kind: "withdrawAppointment", id: id(21) }]),
    ).toThrow("INVALID_CHANGE");
    expect(() =>
      build(fixture(), [
        { ...correctTerm(fixture().terms[1]), startsAt: iso(now + 1) },
        { kind: "withdrawAppointment", id: id(21) },
      ]),
    ).toThrow("INVALID_CHANGE");
  });

  it("does not revise terminal cancellation or void markers through repeat operations", () => {
    const cancelled = fixture();
    cancelled.appointments[1].cancelledAtMs = spring - 1;
    expect(() =>
      build(cancelled, [{ kind: "withdrawAppointment", id: id(21) }]),
    ).toThrow("INVALID_CHANGE");
    const voided = build(fixture(), [
      { kind: "voidAppointment", id: id(21), reason: "Original" },
    ]).history;
    expect(() =>
      build(voided, [
        { kind: "voidAppointment", id: id(21), reason: "Replacement reason" },
      ]),
    ).toThrow("INVALID_CHANGE");
    const termVoid = build(fixture(), [
      { kind: "voidTerm", id: id(20), reason: "Original" },
    ]).history;
    expect(() =>
      build(termVoid, [
        { kind: "voidTerm", id: id(20), reason: "Replacement" },
      ]),
    ).toThrow("INVALID_CHANGE");
  });

  it.each([
    { kind: "withdrawAppointment", id: id(999) },
    { kind: "voidTerm", id: id(999), reason: "Unknown" },
    { ...appoint(), termId: id(999) },
    { ...appoint(), membershipId: id(999) },
  ])("refuses absent target in $kind", (operation) => {
    expect(() => build(fixture(), [operation])).toThrow("TARGET_NOT_FOUND");
  });

  it("does not reassign existing term/appointment identities", () => {
    expect(() =>
      build(fixture(), [
        { ...correctTerm(fixture().terms[1]), kind: "addTerm" },
      ]),
    ).toThrow("TARGET_EXISTS");
    expect(() => build(fixture(), [{ ...appoint(), id: id(21) }])).toThrow(
      "TARGET_EXISTS",
    );
  });

  it("derives new user identity only from the scoped original enrollment", () => {
    const periods = enrollments();
    periods.get(id(3))!.templeId = id(999);
    expect(() => build(fixture(), [appoint()], now, periods)).toThrow(
      "TARGET_NOT_FOUND",
    );
    const result = build(fixture(), [{ ...appoint(), office: "dadouchos" }]);
    expect(result.writes.appointments.inserted[0]).toMatchObject({
      membershipId: id(3),
      userId: id(103),
    });
  });

  it("checks untouched current/future holders too, and can explicitly close service to a retained departure", () => {
    const periods = enrollments();
    periods.get(id(2))!.grantLocked = false;
    expect(() =>
      build(fixture(), [correctTerm(fixture().terms[0])], now, periods),
    ).toThrow("INVALID_CHANGE");
    periods.get(id(2))!.leftAtMs = now - 1;
    const result = build(
      fixture(),
      [
        {
          kind: "correctAppointment",
          id: id(21),
          startsAt: null,
          endsAt: iso(now - 1),
        },
      ],
      now,
      periods,
    );
    expect(result.writes.appointments.updated[0].endsAtMs).toBe(now - 1);
  });

  it("fails closed on an ambiguous or cross-temple stored graph", () => {
    const before = fixture();
    before.terms = [...before.terms, before.terms[0]];
    expect(() =>
      build(before, [{ kind: "voidTerm", id: id(20), reason: "Attempt" }]),
    ).toThrow("INVALID_HISTORY");
    const other = fixture();
    other.terms[0].templeId = id(999);
    expect(() =>
      build(other, [{ kind: "voidTerm", id: id(20), reason: "Attempt" }]),
    ).toThrow("INVALID_HISTORY");
  });
});

describe("candidate publication obligations", () => {
  it.each(["missing", "userId", "membershipId", "templeId"])(
    "classifies a stored %s enrollment identity fault as history corruption",
    (field) => {
      const periods = enrollments();
      if (field === "missing") periods.delete(id(2));
      else
        periods.get(id(2))![field as "userId" | "membershipId" | "templeId"] =
          id(999);
      expect(() =>
        build(fixture(), [correctTerm(fixture().terms[0])], now, periods),
      ).toThrow("INVALID_HISTORY");
    },
  );
  it.each(["cancelled", "voided"])(
    "requires original enrollment projections even for %s appointments",
    (state) => {
      const before = fixture();
      if (state === "cancelled")
        before.appointments[1].cancelledAtMs = spring - 1;
      else
        Object.assign(before.appointments[1], {
          voidedAtMs: spring - 1,
          voidReason: "Original",
        });
      const periods = enrollments();
      periods.delete(id(2));
      expect(() =>
        build(before, [correctTerm(before.terms[0])], now, periods),
      ).toThrow("INVALID_HISTORY");
    },
  );
  it("classifies inserts and updates separately and normalizes absent inherited bounds", () => {
    const before = fixture();
    before.appointments[1].startsAtMs = undefined;
    before.appointments[1].endsAtMs = undefined;
    const noop = build(before, [
      { kind: "correctAppointment", id: id(21), startsAt: null, endsAt: null },
    ]);
    expect(noop.writes.appointments).toEqual({ inserted: [], updated: [] });
    expect(Object.hasOwn(noop.history.appointments[1], "startsAtMs")).toBe(
      false,
    );
    const result = build(fixture(), [
      { ...appoint(), startsAt: null, office: "dadouchos" },
      {
        kind: "correctAppointment",
        id: id(21),
        startsAt: null,
        endsAt: iso(now),
      },
    ]);
    expect(result.writes.appointments.inserted.map((row) => row.id)).toEqual([
      id(31),
    ]);
    expect(result.writes.appointments.updated.map((row) => row.id)).toEqual([
      id(21),
    ]);
    expect(
      Object.hasOwn(result.writes.appointments.inserted[0], "startsAtMs"),
    ).toBe(false);
    expect(
      Object.hasOwn(result.writes.appointments.inserted[0], "endsAtMs"),
    ).toBe(false);
  });
  it.each([
    { label: "Changed label" },
    { timeZone: "UTC" },
    { startsAt: iso(spring + 1) },
    { endsAt: iso(autumn + 1) },
  ])("detects an actual mutable term field change %j", (change) => {
    const before = fixture(),
      result = build(before, [{ ...correctTerm(before.terms[1]), ...change }]);
    expect(result.writes.terms.inserted).toEqual([]);
    expect(result.writes.terms.updated.map((row) => row.id)).toEqual([id(20)]);
    expect(result.writes.appointments).toEqual({ inserted: [], updated: [] });
  });
  it.each([
    { startsAt: iso(spring + 1), endsAt: null },
    { startsAt: null, endsAt: iso(autumn - 1) },
  ])("detects an actual appointment bound change %j", (bounds) => {
    const result = build(fixture(), [
      { kind: "correctAppointment", id: id(21), ...bounds },
    ]);
    expect(result.writes.appointments.updated.map((row) => row.id)).toEqual([
      id(21),
    ]);
    expect(result.writes.terms).toEqual({ inserted: [], updated: [] });
  });
  it("keeps identical terminal corrections as no-ops while refusing changes", () => {
    for (const state of ["cancelled", "voided"]) {
      const before = fixture();
      if (state === "cancelled")
        before.appointments[1].cancelledAtMs = spring - 1;
      else
        Object.assign(before.appointments[1], {
          voidedAtMs: spring - 1,
          voidReason: "Original",
        });
      const operation = {
        kind: "correctAppointment",
        id: id(21),
        startsAt: null,
        endsAt: null,
      };
      expect(build(before, [operation]).writes.appointments).toEqual({
        inserted: [],
        updated: [],
      });
      expect(() =>
        build(before, [{ ...operation, endsAt: iso(autumn - 1) }]),
      ).toThrow("INVALID_CHANGE");
    }
    const before = build(fixture(), [
      { kind: "voidTerm", id: id(20), reason: "Original" },
    ]).history;
    expect(build(before, [correctTerm(before.terms[1])]).writes.terms).toEqual({
      inserted: [],
      updated: [],
    });
    expect(() =>
      build(before, [{ ...correctTerm(before.terms[1]), label: "Changed" }]),
    ).toThrow("INVALID_CHANGE");
    expect(() => build(before, [appoint()])).toThrow("INVALID_CHANGE");
  });
  it("voids an erroneous installation and adds its replacement over the same interval atomically", () => {
    const before = fixture(),
      current = correctTerm(before.terms[1]);
    const result = build(before, [
      { kind: "voidTerm", id: id(20), reason: "Wrong installation" },
      { ...current, kind: "addTerm", id: id(30), label: "Replacement" },
      { ...appoint(), termId: id(30), startsAt: null },
    ]);
    expect(result.writes.terms.inserted.map((row) => row.id)).toEqual([id(30)]);
    expect(result.writes.terms.updated.map((row) => row.id)).toEqual([id(20)]);
    expect(
      templeOfficersAt(result.history, templeId, now).map((row) => row.userId),
    ).toEqual([id(103)]);
  });
  it("refuses an explicit no-op on an already-void child during a parent cascade", () => {
    const before = build(fixture(), [
      { kind: "voidAppointment", id: id(21), reason: "Earlier" },
    ]).history;
    expect(() =>
      build(before, [
        {
          kind: "correctAppointment",
          id: id(21),
          startsAt: null,
          endsAt: null,
        },
        { kind: "voidTerm", id: id(20), reason: "Parent" },
      ]),
    ).toThrow("CONFLICTING_OPERATIONS");
  });
  it("pins withdrawal at the exact installation start and does not mutate enrollment inputs", () => {
    const periods = enrollments(),
      before = JSON.stringify([...periods]);
    for (const period of periods.values()) Object.freeze(period);
    const result = build(
      fixture(),
      [{ kind: "withdrawAppointment", id: id(21) }],
      spring,
      periods,
    );
    expect(result.history.appointments[1].cancelledAtMs).toBe(spring);
    expect(JSON.stringify([...periods])).toBe(before);
  });
});
