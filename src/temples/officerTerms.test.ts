import { describe, expect, it } from "vitest";
import {
  type TempleOfficerHistory,
  templeEligibleOfficersAt,
  templeOfficerService,
  templeOfficersAt,
  templeOfficerTenure,
} from "./officerTerms";

const instant = (date: string) => Date.parse(date);
const spring = instant("2027-04-09T16:00:00Z");
const autumn = instant("2027-10-01T16:00:00Z");
const nextSpring = instant("2028-03-31T16:00:00Z");
function fixture(): TempleOfficerHistory {
  return {
    terms: [
      {
        id: "spring",
        templeId: "temple-a",
        label: "Spring 2027",
        timeZone: "Asia/Jerusalem",
        startsAtMs: spring,
        endsAtMs: autumn,
      },
      {
        id: "autumn",
        templeId: "temple-a",
        label: "Autumn 2027",
        timeZone: "Asia/Jerusalem",
        startsAtMs: autumn,
        endsAtMs: nextSpring,
      },
      {
        id: "elsewhere",
        templeId: "temple-b",
        label: "Other temple",
        timeZone: "Europe/London",
        startsAtMs: spring,
        endsAtMs: nextSpring,
      },
    ],
    appointments: [
      {
        id: "first",
        termId: "spring",
        office: "stolistes",
        userId: "member-a",
        membershipId: "enrollment-a",
      },
      {
        id: "second",
        termId: "autumn",
        office: "stolistes",
        userId: "member-b",
        membershipId: "enrollment-b",
      },
      {
        id: "other",
        termId: "elsewhere",
        office: "stolistes",
        userId: "member-c",
        membershipId: "enrollment-c",
      },
    ],
  };
}

describe("officer terms and retained service history", () => {
  it("uses actual installation dates and half-open boundaries, independently of astronomical equinoxes", () => {
    const history = fixture();
    expect(templeOfficersAt(history, "temple-a", spring - 1)).toEqual([]);
    expect(
      templeOfficersAt(history, "temple-a", spring).map((row) => row.userId),
    ).toEqual(["member-a"]);
    expect(
      templeOfficersAt(history, "temple-a", autumn - 1).map(
        (row) => row.userId,
      ),
    ).toEqual(["member-a"]);
    expect(
      templeOfficersAt(history, "temple-a", autumn).map((row) => row.userId),
    ).toEqual(["member-b"]);
    expect(templeOfficersAt(history, "temple-a", nextSpring)).toEqual([]);
  });

  it("retains ended appointments and excludes other temples without changing inputs", () => {
    const history = fixture(),
      before = JSON.stringify(history);
    expect(templeOfficerService(history, "temple-a")).toHaveLength(2);
    expect(
      templeOfficersAt(history, "temple-b", spring).map((row) => row.userId),
    ).toEqual(["member-c"]);
    expect(templeOfficerService(history, "unknown")).toEqual([]);
    expect(JSON.stringify(history)).toBe(before);
  });

  it("records a mid-term replacement separately and allows one member in multiple offices", () => {
    const history = fixture(),
      replacement = instant("2027-07-02T16:00:00Z");
    history.appointments[0].endsAtMs = replacement;
    history.appointments = [
      ...history.appointments,
      {
        id: "replacement",
        termId: "spring",
        office: "stolistes",
        userId: "member-d",
        membershipId: "enrollment-d",
        startsAtMs: replacement,
      },
      {
        id: "second-office",
        termId: "spring",
        office: "dadouchos",
        userId: "member-d",
        membershipId: "enrollment-d",
      },
    ];
    expect(
      templeOfficersAt(history, "temple-a", replacement).map((row) => [
        row.office,
        row.userId,
      ]),
    ).toEqual([
      ["dadouchos", "member-d"],
      ["stolistes", "member-d"],
    ]);
    expect(
      templeOfficerService(history, "temple-a").find(
        (row) => row.appointmentId === "first",
      )?.endsAtMs,
    ).toBe(replacement);
  });

  it("supports a term with no end scheduled yet and refuses overlapping successors", () => {
    const history = fixture();
    history.terms[1].endsAtMs = null;
    expect(
      templeOfficersAt(history, "temple-a", nextSpring + 1).map(
        (row) => row.userId,
      ),
    ).toEqual(["member-b"]);
    history.terms[0].endsAtMs = null;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Overlapping",
    );
  });

  it("counts distinct terms and clipped elapsed service without counting ceremonies", () => {
    const history = fixture();
    history.appointments[1].userId = "member-a";
    expect(
      templeOfficerTenure(history, "temple-a", "member-a", "stolistes", {
        fromMs: spring + 1000,
        toMs: autumn + 1000,
        asOfMs: nextSpring,
      }),
    ).toEqual({ appointments: 2, terms: 2, elapsedMs: autumn - spring });
    expect(
      templeOfficerTenure(history, "temple-a", "member-c", "stolistes", {
        fromMs: spring,
        toMs: nextSpring,
        asOfMs: nextSpring,
      }),
    ).toEqual({ appointments: 0, terms: 0, elapsedMs: 0 });
  });

  it("rejects dates outside the term rather than quietly clamping them", () => {
    const history = fixture();
    history.appointments[0].startsAtMs = spring - 1;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "inside its term",
    );
    history.appointments[0].startsAtMs = spring;
    history.appointments[0].endsAtMs = autumn + 1;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "inside its term",
    );
  });

  it("fails on ambiguous identities, invalid timezone, missing term and non-finite instants", () => {
    const history = fixture();
    expect(() => templeOfficersAt(history, "temple-a", Number.NaN)).toThrow(
      "date",
    );
    expect(() =>
      templeOfficerTenure(history, "temple-a", "member-a", "stolistes", {
        fromMs: spring,
        toMs: spring,
        asOfMs: nextSpring,
      }),
    ).toThrow("range");
    history.terms[0].timeZone = "invalid/timezone";
    expect(() => templeOfficerService(history, "temple-a")).toThrow("timezone");
    const missing = fixture();
    missing.appointments[0].termId = "missing";
    expect(() => templeOfficerService(missing, "temple-a")).toThrow(
      "unknown term",
    );
    const duplicate = fixture();
    duplicate.terms = [...duplicate.terms, duplicate.terms[0]];
    expect(() => templeOfficerService(duplicate, "temple-a")).toThrow(
      "Duplicate officer term",
    );
  });

  it("rejects overlapping terms even with no appointments, while allowing gaps", () => {
    const history = fixture();
    history.appointments = [];
    history.terms[0].endsAtMs = autumn + 1;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Overlapping officer terms",
    );
    history.terms[0].endsAtMs = null;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Overlapping officer terms",
    );
    history.terms[0].endsAtMs = autumn - 1;
    expect(templeOfficersAt(history, "temple-a", autumn - 1)).toEqual([]);
  });

  it("requires canonical office keys and catches concurrent holders within a term", () => {
    for (const office of [
      "Stolistes",
      "stolistes ",
      "stolistés",
      "stoliste\u0301s",
    ]) {
      const history = fixture();
      history.appointments[0].office = office;
      expect(() => templeOfficerService(history, "temple-a")).toThrow(
        "canonical office key",
      );
    }
    const history = fixture();
    history.appointments = [
      ...history.appointments,
      {
        id: "overlap",
        termId: "spring",
        office: "stolistes",
        userId: "member-d",
        membershipId: "enrollment-d",
        startsAtMs: spring + 1,
      },
    ];
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Overlapping appointments",
    );
  });

  it("checks appointment identity globally within the supplied complete graph", () => {
    const history = fixture();
    history.appointments[2].id = history.appointments[0].id;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Duplicate officer appointment",
    );
  });

  it("does not count future service, including scheduled closed appointments", () => {
    const history = fixture();
    history.terms[1].endsAtMs = null;
    const asOfMs = autumn + 1000;
    expect(
      templeOfficerTenure(history, "temple-a", "member-b", "stolistes", {
        fromMs: autumn,
        toMs: nextSpring,
        asOfMs,
      }),
    ).toEqual({ appointments: 1, terms: 1, elapsedMs: 1000 });
    history.terms[1].endsAtMs = nextSpring;
    expect(
      templeOfficerTenure(history, "temple-a", "member-b", "stolistes", {
        fromMs: autumn,
        toMs: nextSpring,
        asOfMs: autumn - 1,
      }),
    ).toEqual({ appointments: 0, terms: 0, elapsedMs: 0 });
    expect(() =>
      templeOfficerTenure(history, "temple-a", "member-a", "Stolistes", {
        fromMs: spring,
        toMs: nextSpring,
        asOfMs,
      }),
    ).toThrow("canonical office key");
    expect(() =>
      templeOfficerTenure(history, "temple-a", "", "stolistes", {
        fromMs: spring,
        toMs: nextSpring,
        asOfMs,
      }),
    ).toThrow("needs a member");
  });

  it("retains future withdrawals without occupying an office or mutating the history", () => {
    const history = fixture();
    history.appointments[1].cancelledAtMs = autumn - 1;
    const before = JSON.stringify(history);
    expect(
      templeOfficerService(history, "temple-a").map((row) => row.appointmentId),
    ).toEqual(["first"]);
    expect(templeOfficersAt(history, "temple-a", autumn)).toEqual([]);
    expect(
      templeOfficerTenure(history, "temple-a", "member-b", "stolistes", {
        fromMs: spring,
        toMs: nextSpring,
        asOfMs: nextSpring,
      }),
    ).toEqual({ appointments: 0, terms: 0, elapsedMs: 0 });
    expect(JSON.stringify(history)).toBe(before);
  });

  it("accepts cancellation at the inherited start but still refuses a zero service interval", () => {
    const history = fixture();
    history.appointments[0].cancelledAtMs = spring;
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([]);
    history.appointments[0].endsAtMs = spring;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "inside its term",
    );
  });

  it.each([spring + 1, autumn - 1])(
    "accepts a withdrawal at %s against the appointment's explicit start",
    (cancelledAtMs) => {
      const history = fixture();
      history.appointments[0].startsAtMs = autumn - 1;
      history.appointments[0].cancelledAtMs = cancelledAtMs;
      expect(templeOfficersAt(history, "temple-a", autumn - 1)).toEqual([]);
    },
  );

  it.each([undefined, spring + 1000])(
    "rejects cancellation after the effective start %s",
    (startsAtMs) => {
      const history = fixture();
      history.appointments[0].startsAtMs = startsAtMs;
      history.appointments[0].cancelledAtMs = (startsAtMs ?? spring) + 1;
      expect(() => templeOfficerService(history, "temple-a")).toThrow(
        "Cancellation must precede officer service",
      );
    },
  );

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
    -8_640_000_000_000_001,
    spring - 0.5,
    null as unknown as number,
  ])("rejects an invalid cancellation instant %s", (cancelledAtMs) => {
    const history = fixture();
    history.appointments[0].cancelledAtMs = cancelledAtMs;
    expect(() => templeOfficerService(history, "temple-a")).toThrow("date");
  });

  it("leaves a vacancy when a replacement is cancelled and keeps the predecessor's end", () => {
    const history = fixture(),
      replacement = instant("2027-07-02T16:00:00Z");
    history.appointments[0].endsAtMs = replacement;
    history.appointments = [
      ...history.appointments,
      {
        id: "withdrawn-replacement",
        termId: "spring",
        office: "stolistes",
        userId: "member-d",
        membershipId: "enrollment-d",
        startsAtMs: replacement,
        cancelledAtMs: replacement,
      },
    ];
    expect(templeOfficersAt(history, "temple-a", replacement - 1)).toEqual([
      expect.objectContaining({ appointmentId: "first" }),
    ]);
    expect(templeOfficersAt(history, "temple-a", replacement)).toEqual([]);
    expect(templeOfficerService(history, "temple-a")[0].endsAtMs).toBe(
      replacement,
    );
  });

  it("allows a successor to occupy the same interval as a retained cancelled appointment", () => {
    const history = fixture();
    history.appointments[0].cancelledAtMs = spring - 1;
    history.appointments = [
      ...history.appointments,
      {
        id: "successor",
        termId: "spring",
        office: "stolistes",
        userId: "member-d",
        membershipId: "enrollment-d",
      },
    ];
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([
      expect.objectContaining({
        appointmentId: "successor",
        userId: "member-d",
        membershipId: "enrollment-d",
      }),
    ]);
  });

  it("still validates cancelled row fields and bounds before omitting service", () => {
    const history = fixture();
    history.appointments[0].cancelledAtMs = spring - 1;
    history.appointments[0].office = "Stolistes";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "canonical office key",
    );
    history.appointments[0].office = "stolistes";
    history.appointments[0].userId = " ";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "needs a member",
    );
    history.appointments[0].userId = "member-a";
    history.appointments[0].startsAtMs = spring - 1;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "inside its term",
    );
  });

  it("checks cancelled appointment identities and parent references even in another temple", () => {
    const history = fixture();
    history.appointments[2].cancelledAtMs = spring;
    history.appointments[2].id = history.appointments[0].id;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Duplicate officer appointment",
    );
    history.appointments[2].id = "other";
    history.appointments[2].termId = "unknown";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "unknown term",
    );
  });

  it("counts the served term but excludes the same user's cancelled successor term", () => {
    const history = fixture();
    history.appointments[1].userId = "member-a";
    history.appointments[1].cancelledAtMs = autumn;
    expect(
      templeOfficerTenure(history, "temple-a", "member-a", "stolistes", {
        fromMs: spring,
        toMs: nextSpring,
        asOfMs: nextSpring,
      }),
    ).toEqual({ appointments: 1, terms: 1, elapsedMs: autumn - spring });
  });

  it("retains a reasoned appointment void but excludes it from service and tenure", () => {
    const history = fixture();
    history.appointments[0].voidedAtMs = autumn;
    history.appointments[0].voidReason = "Incorrect person; original retained";
    const before = JSON.stringify(history);
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([]);
    expect(
      templeOfficerService(history, "temple-a").map((row) => row.appointmentId),
    ).toEqual(["second"]);
    expect(
      templeOfficerTenure(history, "temple-a", "member-a", "stolistes", {
        fromMs: spring,
        toMs: nextSpring,
        asOfMs: nextSpring,
      }),
    ).toEqual({ appointments: 0, terms: 0, elapsedMs: 0 });
    expect(JSON.stringify(history)).toBe(before);
  });

  it("requires a term's appointments to be void too and permits its corrected replacement", () => {
    const history = fixture();
    history.terms[0].voidedAtMs = autumn;
    history.terms[0].voidReason = "Incorrect installation period";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "requires void appointments",
    );
    history.appointments[0].voidedAtMs = autumn;
    history.appointments[0].voidReason = "Parent period was incorrect";
    history.terms = [
      ...history.terms,
      {
        ...history.terms[0],
        id: "corrected-spring",
        voidedAtMs: undefined,
        voidReason: undefined,
      },
    ];
    history.appointments = [
      ...history.appointments,
      {
        id: "corrected-holder",
        termId: "corrected-spring",
        office: "stolistes",
        userId: "member-d",
        membershipId: "enrollment-d",
      },
    ];
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([
      expect.objectContaining({ appointmentId: "corrected-holder" }),
    ]);
    expect(history.terms.find((term) => term.id === "spring")?.voidReason).toBe(
      "Incorrect installation period",
    );
  });

  it("lets a voided cancellation stop constraining its corrected parent's start", () => {
    const history = fixture();
    history.appointments[0].cancelledAtMs = spring;
    history.terms[0].startsAtMs = spring - 1000;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Cancellation must precede officer service",
    );
    history.appointments[0].voidedAtMs = autumn;
    history.appointments[0].voidReason = "The original entry was mistaken";
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([]);
    expect(history.appointments[0].cancelledAtMs).toBe(spring);
  });

  it("preserves voided raw bounds even when the corrected parent no longer contains them", () => {
    const history = fixture();
    history.appointments[0].startsAtMs = spring + 1000;
    history.appointments[0].endsAtMs = autumn - 1000;
    history.terms[0].endsAtMs = spring + 500;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "inside its term",
    );
    history.appointments[0].voidedAtMs = autumn;
    history.appointments[0].voidReason = "Retain the mistaken planned dates";
    const before = JSON.stringify(history);
    expect(templeOfficerService(history, "temple-a")).toHaveLength(1);
    expect(JSON.stringify(history)).toBe(before);
  });

  it.each([
    { voidedAtMs: spring },
    { voidReason: "Missing observation" },
    { voidedAtMs: Number.NaN, voidReason: "Invalid time" },
    ...[
      "",
      " ",
      "\u2800",
      "\u200f",
      "bad\0reason",
      "bad\ud800",
      "x".repeat(501),
    ].map((voidReason) => ({ voidedAtMs: autumn, voidReason })),
  ])("rejects malformed void metadata %#", (marker) => {
    const history = fixture();
    Object.assign(history.appointments[0], marker);
    expect(() => templeOfficerService(history, "temple-a")).toThrow();
  });

  it("accepts a visible Unicode reason at the exact limit", () => {
    const history = fixture();
    history.appointments[0].voidedAtMs = autumn;
    history.appointments[0].voidReason = "ת".repeat(498) + "🌍";
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([]);
  });

  it("still validates void identities, references and raw values", () => {
    const history = fixture();
    history.appointments[0].voidedAtMs = autumn;
    history.appointments[0].voidReason = "Mistaken entry";
    history.appointments[0].termId = "missing";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "unknown term",
    );
    history.appointments[0].termId = "spring";
    history.appointments[0].membershipId = " ";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "enrollment",
    );
    history.appointments[0].membershipId = "enrollment-a";
    history.appointments[0].startsAtMs = Number.NaN;
    expect(() => templeOfficerService(history, "temple-a")).toThrow("date");
    history.appointments[0].startsAtMs = spring;
    history.appointments[0].endsAtMs = spring;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "original appointment interval",
    );
    history.appointments[0].endsAtMs = autumn;
    history.appointments[2].id = history.appointments[0].id;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "Duplicate officer appointment",
    );
  });

  it("rejects role aliases as stored offices but permits canonical custom keys", () => {
    const history = fixture();
    history.appointments[0].office = "hiero";
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "canonical office key",
    );
    history.appointments[0].office = "chiefAdept";
    expect(templeOfficersAt(history, "temple-a", spring)[0].office).toBe(
      "chiefAdept",
    );
  });

  it("filters exact active enrollment IDs without changing historical selection or reviving a rejoin", () => {
    const history = fixture();
    history.appointments[1].userId = "member-a";
    history.appointments[1].membershipId = "rejoined-a";
    const active = new Set(["rejoined-a"]);
    expect(templeOfficersAt(history, "temple-a", spring)).toEqual([
      expect.objectContaining({
        userId: "member-a",
        membershipId: "enrollment-a",
      }),
    ]);
    expect(
      templeEligibleOfficersAt(history, "temple-a", spring, active),
    ).toEqual([]);
    expect(
      templeEligibleOfficersAt(history, "temple-a", autumn, active),
    ).toEqual([
      expect.objectContaining({
        userId: "member-a",
        membershipId: "rejoined-a",
      }),
    ]);
    expect(
      templeEligibleOfficersAt(
        history,
        "temple-a",
        autumn,
        new Set(["enrollment-a"]),
      ),
    ).toEqual([]);
    expect([...active]).toEqual(["rejoined-a"]);
  });
});

it("requires canonical office keys for tenure reads as well as stored appointments", () => {
  expect(() =>
    templeOfficerTenure(fixture(), "temple-a", "member-a", "hiero", {
      fromMs: spring,
      toMs: autumn,
      asOfMs: autumn,
    }),
  ).toThrow("canonical office key");
});

it.each(["all", "candidate", "member"])(
  "excludes reserved %s from officer history and tenure queries",
  (office) => {
    const history = fixture();
    history.appointments[0].office = office;
    expect(() => templeOfficerService(history, "temple-a")).toThrow(
      "canonical office key",
    );
    expect(() =>
      templeOfficerTenure(fixture(), "temple-a", "member-a", office, {
        fromMs: spring,
        toMs: autumn,
        asOfMs: autumn,
      }),
    ).toThrow("canonical office key");
  },
);
