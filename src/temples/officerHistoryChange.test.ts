import { describe, expect, it } from "vitest";
import {
  type OfficerEnrollment,
  validateOfficerHistoryChange,
} from "./officerHistoryChange";
import type { TempleOfficerHistory } from "./officerTerms";

const templeId = "temple-a",
  start = 1000,
  end = 3000,
  now = 2000;
function history(): TempleOfficerHistory {
  return {
    terms: [
      {
        id: "term",
        templeId,
        label: "Installation",
        timeZone: "Asia/Jerusalem",
        startsAtMs: start,
        endsAtMs: end,
      },
    ],
    appointments: [
      {
        id: "appointment",
        termId: "term",
        office: "stolistes",
        userId: "user-a",
        membershipId: "enrollment-a",
      },
    ],
  };
}
function enrollments(change: Partial<OfficerEnrollment> = {}) {
  return new Map([
    [
      "enrollment-a",
      {
        membershipId: "enrollment-a",
        userId: "user-a",
        templeId,
        leftAtMs: null,
        grantLocked: true,
        ...change,
      },
    ],
  ]);
}
function validate(
  before: TempleOfficerHistory,
  after: TempleOfficerHistory,
  enrollment = enrollments(),
  clock = now,
) {
  return validateOfficerHistoryChange(
    before,
    after,
    templeId,
    enrollment,
    clock,
  );
}
const voidMarker = {
  voidedAtMs: now,
  voidReason: "Entered against the wrong installation",
};

describe("complete officer-history candidate", () => {
  it("accepts a no-op and a complete term correction without mutating inputs", () => {
    const before = history(),
      after = history();
    after.terms[0].label = "Correct installation";
    const encoded = JSON.stringify([before, after]);
    validate(before, before);
    validate(before, after);
    expect(JSON.stringify([before, after])).toBe(encoded);
  });

  it.each(["term", "appointment"])("retains every original %s", (entity) => {
    const after = history();
    if (entity === "term") {
      after.terms = [];
      after.appointments = [];
    } else after.appointments = [];
    expect(() => validate(history(), after)).toThrow(
      "Officer facts must be retained",
    );
  });

  it.each(["termId", "office", "userId", "membershipId"] as const)(
    "refuses appointment identity changes to %s",
    (key) => {
      const after = history();
      // A valid second parent distinguishes immutable identity from a missing reference.
      after.terms = [
        ...after.terms,
        {
          ...after.terms[0],
          id: "other",
          startsAtMs: end,
          endsAtMs: end + 1000,
        },
      ];
      after.appointments[0][key] =
        key === "termId"
          ? "other"
          : key === "office"
            ? "dadouchos"
            : "different";
      expect(() => validate(history(), after)).toThrow(
        "Officer appointment identity is immutable",
      );
    },
  );

  it("scopes both old and new graphs to the resolved temple", () => {
    for (const side of ["before", "after"] as const) {
      const before = history(),
        after = history();
      (side === "before" ? before : after).terms[0].templeId = "temple-b";
      expect(() => validate(before, after)).toThrow("one temple");
    }
  });

  it("permits a reasoned term void only when every child is also void", () => {
    const after = history();
    Object.assign(after.terms[0], voidMarker);
    expect(() => validate(history(), after)).toThrow("void appointments");
    Object.assign(after.appointments[0], voidMarker);
    validate(history(), after);
  });

  it("does not rewrite original facts while applying a void", () => {
    const after = history();
    Object.assign(after.appointments[0], voidMarker, { endsAtMs: now });
    expect(() => validate(history(), after)).toThrow(
      "retain the original officer fact",
    );
    const term = history();
    Object.assign(term.terms[0], voidMarker, { label: "Rewritten" });
    Object.assign(term.appointments[0], voidMarker);
    expect(() => validate(history(), term)).toThrow(
      "retain the original officer fact",
    );
  });

  it.each([now - 1, now + 1])(
    "requires server-derived void instant %s to match",
    (voidedAtMs) => {
      const after = history();
      Object.assign(after.appointments[0], voidMarker, { voidedAtMs });
      expect(() => validate(history(), after)).toThrow(
        "retain the original officer fact",
      );
    },
  );

  it.each([now - 1, now + 1])(
    "requires the term void time to match the server clock %s",
    (voidedAtMs) => {
      const after = history();
      Object.assign(after.terms[0], voidMarker, { voidedAtMs });
      Object.assign(after.appointments[0], voidMarker);
      expect(() => validate(history(), after)).toThrow(
        "retain the original officer fact",
      );
    },
  );

  it("keeps void reason and raw appointment facts terminal", () => {
    const before = history();
    Object.assign(before.appointments[0], voidMarker);
    validate(before, structuredClone(before));
    for (const change of [
      { voidedAtMs: undefined, voidReason: undefined },
      { voidReason: "New reason" },
      { endsAtMs: now },
    ]) {
      const after = structuredClone(before);
      Object.assign(after.appointments[0], change);
      expect(() => validate(before, after)).toThrow("terminal");
    }
  });

  it("keeps a void term's dates, label and reason terminal", () => {
    const before = history();
    Object.assign(before.terms[0], voidMarker);
    Object.assign(before.appointments[0], voidMarker);
    for (const change of [
      { label: "New label" },
      { startsAtMs: 500 },
      { voidReason: "New reason" },
    ]) {
      const after = structuredClone(before);
      Object.assign(after.terms[0], change);
      expect(() => validate(before, after)).toThrow("terminal");
    }
  });

  it("allows pre-service withdrawal at its exact start, keeping original bounds", () => {
    const before = history(),
      after = history();
    after.appointments[0].cancelledAtMs = start;
    validate(before, after, enrollments({ grantLocked: false }), start);
    expect(() => validate(before, after)).toThrow("original service start");
  });

  it("requires a pre-service cancellation time to match the server clock", () => {
    const after = history();
    after.appointments[0].cancelledAtMs = 400;
    expect(() => validate(history(), after, enrollments(), 500)).toThrow(
      "original service start",
    );
  });

  it("refuses changing appointment bounds while withdrawing it", () => {
    for (const change of [{ startsAtMs: start + 1 }, { endsAtMs: end - 1 }]) {
      const after = history();
      Object.assign(after.appointments[0], change, { cancelledAtMs: 500 });
      expect(() => validate(history(), after, enrollments(), 500)).toThrow(
        "original service start",
      );
    }
  });

  it("refuses moving served service into the future to withdraw it in the same change", () => {
    const after = history();
    after.terms[0].startsAtMs = now + 100;
    after.appointments[0].cancelledAtMs = now;
    expect(() => validate(history(), after)).toThrow("original service start");
  });

  it("allows a retained cancellation only to become void", () => {
    const before = history();
    before.appointments[0].cancelledAtMs = start;
    for (const change of [
      { cancelledAtMs: undefined },
      { cancelledAtMs: start - 1 },
      { endsAtMs: end - 1 },
    ]) {
      const after = structuredClone(before);
      Object.assign(after.appointments[0], change);
      expect(() => validate(before, after)).toThrow("may only become void");
    }
    const after = structuredClone(before);
    Object.assign(after.appointments[0], voidMarker);
    after.terms[0].startsAtMs = start - 100;
    validate(
      before,
      after,
      enrollments({ leftAtMs: start, grantLocked: false }),
    );
  });

  it("names a retained cancellation that blocks parent-date correction", () => {
    const before = history();
    before.appointments[0].cancelledAtMs = start;
    const after = structuredClone(before);
    after.terms[0].startsAtMs = start - 100;
    expect(() => validate(before, after)).toThrow(
      "cancelled appointment appointment must be voided",
    );
  });

  it("excludes void children even when parent correction inverts inherited intervals", () => {
    const before = history();
    before.appointments[0].endsAtMs = start + 100;
    const after = structuredClone(before);
    Object.assign(after.appointments[0], voidMarker);
    after.terms[0].startsAtMs = now;
    validate(
      before,
      after,
      enrollments({ leftAtMs: start, grantLocked: false }),
    );
  });

  it.each([null, end + 1])(
    "refuses service end %s past the original departure",
    (endsAtMs) => {
      const after = history();
      after.terms[0].endsAtMs = endsAtMs;
      expect(() =>
        validate(
          history(),
          after,
          enrollments({ leftAtMs: end, grantLocked: false }),
        ),
      ).toThrow("closed enrollment");
    },
  );

  it("accepts closed historical service at its boundary, even if the departure clock is ahead", () => {
    validate(
      history(),
      history(),
      enrollments({ leftAtMs: end, grantLocked: false }),
    );
  });

  it("requires exact grant locks for every current/future appointment, including unchanged ones", () => {
    expect(() =>
      validate(history(), history(), enrollments({ grantLocked: false })),
    ).toThrow("locked enrollment");
    validate(history(), history(), enrollments({ grantLocked: false }), end);
  });

  it("requires new appointments to satisfy the same global enrollment rule", () => {
    const before = history();
    before.appointments = [];
    expect(() =>
      validate(before, history(), enrollments({ grantLocked: false })),
    ).toThrow("locked enrollment");
    validate(before, history());
  });

  it.each([
    {},
    { membershipId: "rejoined-enrollment" },
    { userId: "another-user" },
    { templeId: "another-temple" },
    { leftAtMs: Number.NaN },
    { leftAtMs: 0.5 },
    { grantLocked: undefined },
  ])(
    "validates authoritative enrollment identity/clock %j even on voids",
    (change) => {
      const candidate = history();
      Object.assign(candidate.appointments[0], voidMarker);
      const map = Object.keys(change).length ? enrollments(change) : new Map();
      expect(() => validate(candidate, candidate, map)).toThrow(
        "enrollment identity",
      );
    },
  );

  it.each([Number.NaN, Infinity, 0.5, 8_640_000_000_000_001])(
    "rejects invalid server time %s",
    (clock) => {
      expect(() =>
        validate(history(), history(), enrollments(), clock),
      ).toThrow("date");
    },
  );
});
