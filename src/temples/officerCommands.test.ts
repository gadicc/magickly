import { describe, expect, it } from "vitest";
import { InvalidOfficerCommand, parseOfficerBatch } from "./officerCommands";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const term = () => ({
  kind: "addTerm",
  id: id(4),
  label: "Spring installation",
  timeZone: "Asia/Jerusalem",
  startsAt: "2027-04-09T16:00:00.000Z",
  endsAt: "2027-10-01T16:00:00.000Z",
});
const appoint = () => ({
  kind: "appoint",
  id: id(5),
  termId: id(4),
  membershipId: id(6),
  office: "stolistes",
  startsAt: null,
  endsAt: null,
});
const request = () => ({
  version: 1,
  operationId: id(1),
  expectedActorId: id(2),
  templeId: id(3),
  expectedRevision: 0,
  operations: [term()],
});

describe("bounded officer command syntax", () => {
  it("owns canonical data without mutating the input or retaining its objects", () => {
    const input = request(),
      encoded = JSON.stringify(input),
      parsed = parseOfficerBatch(input);
    expect(JSON.stringify(input)).toBe(encoded);
    expect(parsed).not.toBe(input);
    expect(parsed.operations).not.toBe(input.operations);
    expect(parsed.operations[0]).not.toBe(input.operations[0]);
    expect(parsed).toEqual({ ...input, note: null });
  });

  it("gives different key insertion orders identical parsed serialization", () => {
    const input = request(),
      reverse = (row: object) =>
        Object.fromEntries(Object.entries(row).reverse());
    const reordered = {
      ...reverse(input),
      operations: input.operations.map(reverse),
    };
    expect(JSON.stringify(parseOfficerBatch(input))).toBe(
      JSON.stringify(parseOfficerBatch(reordered)),
    );
  });

  it.each([
    term(),
    { ...term(), kind: "correctTerm" },
    appoint(),
    {
      kind: "correctAppointment",
      id: id(5),
      startsAt: null,
      endsAt: "2027-07-01T00:00:00.000Z",
    },
    { kind: "withdrawAppointment", id: id(5) },
    { kind: "voidTerm", id: id(4), reason: "Wrong installation" },
    { kind: "voidAppointment", id: id(5), reason: "Wrong officer" },
  ])("accepts explicit operation $kind", (operation) => {
    expect(
      parseOfficerBatch({ ...request(), operations: [operation] }).operations,
    ).toEqual([operation]);
  });

  it("keeps inherited bounds distinct from explicit date overrides", () => {
    const input = { ...request(), operations: [term(), appoint()] };
    const parsed = parseOfficerBatch(input);
    expect(parsed.operations[1]).toMatchObject({
      startsAt: null,
      endsAt: null,
    });
    const explicit = { ...appoint(), startsAt: "2027-05-01T00:00:00.000Z" };
    expect(
      parseOfficerBatch({ ...request(), operations: [explicit] }).operations[0],
    ).toMatchObject(explicit);
  });

  it.each([null, undefined, [], new Date(), "request", 1])(
    "rejects non-record request %j",
    (input) => {
      expect(() => parseOfficerBatch(input)).toThrow(InvalidOfficerCommand);
    },
  );

  it.each([
    { version: 2 },
    { expectedRevision: -1 },
    { expectedRevision: 0.5 },
    { expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
    { expectedRevision: Number.NaN },
    { expectedRevision: "1" },
    { operationId: id(1).toUpperCase() },
    { operationId: id(1).replace("7000", "4000") },
    { expectedActorId: "member" },
    { templeId: "" },
    { templeId: "x".repeat(201) },
    { templeId: "a\0b" },
    { note: "" },
    { note: undefined },
    { note: "x".repeat(501) },
    { operations: [] },
    { operations: Array(2) },
  ])("refuses invalid request field %j", (change) => {
    expect(() => parseOfficerBatch({ ...request(), ...change })).toThrow(
      InvalidOfficerCommand,
    );
  });

  it("preserves exact legacy route aliases for later authorized resolution", () => {
    for (const templeId of [
      "legacy-temple",
      "012345678901234567890123",
      "temple/a",
      " old label ",
    ]) {
      expect(parseOfficerBatch({ ...request(), templeId }).templeId).toBe(
        templeId,
      );
    }
  });

  it.each(["userId", "sex", "profile", "nowMs", "grantLocked", "extra"])(
    "refuses a caller-supplied %s on the request or appointment",
    (field) => {
      expect(() =>
        parseOfficerBatch({ ...request(), [field]: "untrusted" }),
      ).toThrow(InvalidOfficerCommand);
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ ...appoint(), [field]: "untrusted" }],
        }),
      ).toThrow(InvalidOfficerCommand);
    },
  );

  it("rejects hidden/symbol fields and inherited required fields", () => {
    const hidden = request();
    Object.defineProperty(hidden, "secret", {
      value: "private",
      enumerable: false,
    });
    expect(() => parseOfficerBatch(hidden)).toThrow(InvalidOfficerCommand);
    expect(() =>
      parseOfficerBatch({ ...request(), [Symbol("extra")]: true }),
    ).toThrow(InvalidOfficerCommand);
    expect(() => parseOfficerBatch(Object.create(request()))).toThrow(
      InvalidOfficerCommand,
    );
  });

  it.each(["startsAt", "endsAt"])(
    "requires an explicit %s, including null for inherited bounds",
    (field) => {
      const op: Record<string, unknown> = appoint();
      delete op[field];
      expect(() =>
        parseOfficerBatch({ ...request(), operations: [op] }),
      ).toThrow(InvalidOfficerCommand);
    },
  );

  it.each([
    "2027-04-09",
    "2027-04-09T16:00:00Z",
    "2027-04-09T18:00:00.000+02:00",
    "2027-02-30T00:00:00.000Z",
    "0000-01-01T00:00:00.000Z",
    "+010000-01-01T00:00:00.000Z",
    "2027-04-09T16:00:00.0001Z",
    "infinity",
  ])("refuses noncanonical UTC instant %s", (startsAt) => {
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [{ ...term(), startsAt }],
      }),
    ).toThrow(InvalidOfficerCommand);
  });

  it.each(["0001-01-01T00:00:00.000Z", "9999-12-31T23:59:59.999Z"])(
    "accepts the supported UTC year boundary %s",
    (startsAt) => {
      expect(
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), startsAt, endsAt: null }],
        }).operations[0],
      ).toMatchObject({ startsAt });
    },
  );

  it.each(["Invalid/Zone", "+02:00", "Asia/Jerusalem ", ""])(
    "refuses timezone %s",
    (timeZone) => {
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), timeZone }],
        }),
      ).toThrow(InvalidOfficerCommand);
    },
  );

  it.each(["UTC", "Asia/Jerusalem", "Europe/London"])(
    "accepts explicit IANA zone %s",
    (timeZone) => {
      expect(
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), timeZone }],
        }).operations[0],
      ).toMatchObject({ timeZone });
    },
  );

  it.each([
    "hiero",
    "pastHiero",
    "phylax",
    "Stolistes",
    "two words",
    "x".repeat(65),
  ])("requires canonical stored office key instead of %s", (office) => {
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [{ ...appoint(), office }],
      }),
    ).toThrow(InvalidOfficerCommand);
  });

  it.each(["", " ", "\u200b", "\u2800", "\0", "\ud800"])(
    "requires visible, well-formed label/reason %j",
    (value) => {
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), label: value }],
        }),
      ).toThrow(InvalidOfficerCommand);
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ kind: "voidTerm", id: id(4), reason: value }],
        }),
      ).toThrow(InvalidOfficerCommand);
    },
  );

  it("retains Hebrew notes and labels with exact text limits", () => {
    const label = "א".repeat(120),
      reason = "א".repeat(500);
    expect(
      parseOfficerBatch({
        ...request(),
        note: reason,
        operations: [{ ...term(), label }],
      }),
    ).toMatchObject({ note: reason, operations: [{ label }] });
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [{ ...term(), label: label + "א" }],
      }),
    ).toThrow(InvalidOfficerCommand);
  });

  it("rejects repeated operations on an entity, while term and appointment IDs use separate namespaces", () => {
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [
          term(),
          { kind: "voidTerm", id: id(4), reason: "Duplicate" },
        ],
      }),
    ).toThrow("Duplicate officer operation");
    expect(
      parseOfficerBatch({
        ...request(),
        operations: [term(), { ...appoint(), id: id(4) }],
      }).operations,
    ).toHaveLength(2);
  });

  it("bounds both operation count and UTF-8 payload bytes", () => {
    const operations = Array.from({ length: 50 }, (_, n) => ({
      kind: "voidAppointment",
      id: id(n + 10),
      reason: "x".repeat(500),
    }));
    expect(
      parseOfficerBatch({ ...request(), operations }).operations,
    ).toHaveLength(50);
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [...operations, { ...operations[0], id: id(99) }],
      }),
    ).toThrow(InvalidOfficerCommand);
    const multibyte = operations.map((op) => ({
      ...op,
      reason: "字".repeat(500),
    }));
    expect(JSON.stringify(multibyte).length).toBeLessThan(65536);
    expect(() =>
      parseOfficerBatch({ ...request(), operations: multibyte }),
    ).toThrow(InvalidOfficerCommand);
  });
});

describe("officer command review boundaries", () => {
  it.each([
    "asia/jerusalem",
    "ASIA/JERUSALEM",
    "utc",
    "Etc/GMT+2",
    "GMT0",
    "GMT+0",
    "EST",
  ])(
    "preserves accepted named-zone spelling %s for retry identity",
    (timeZone) => {
      expect(
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), timeZone }],
        }).operations[0],
      ).toMatchObject({ timeZone });
    },
  );
  it.each(["GMT+2", "UTC+2", "UTC+0", "GMT+02", "+0200"])(
    "refuses custom offset notation %s",
    (timeZone) => {
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), timeZone }],
        }),
      ).toThrow(InvalidOfficerCommand);
    },
  );
  it.each(["all", "candidate", "member"])(
    "reserves %s for groups/participants rather than temple officers",
    (office) => {
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ ...appoint(), office }],
        }),
      ).toThrow(InvalidOfficerCommand);
    },
  );
  it("accepts a 64-unit custom office but never aliases or participant keys", () => {
    expect(
      parseOfficerBatch({
        ...request(),
        operations: [{ ...appoint(), office: "x".repeat(64) }],
      }).operations[0],
    ).toMatchObject({ office: "x".repeat(64) });
  });
  it.each(["\u0001", "\u001b", "\u0085", "\u202e", "\u2066", "\u2069"])(
    "refuses embedded control/explicit bidi code %j in every free-text field",
    (control) => {
      const value = `visible${control}text`;
      for (const input of [
        { ...request(), note: value },
        { ...request(), operations: [{ ...term(), label: value }] },
        {
          ...request(),
          operations: [{ kind: "voidTerm", id: id(4), reason: value }],
        },
      ])
        expect(() => parseOfficerBatch(input)).toThrow(InvalidOfficerCommand);
    },
  );
  it("keeps labels on one line and allows LF/CRLF notes/reasons without changing them", () => {
    for (const value of ["first\nsecond", "first\r\nsecond"]) {
      expect(() =>
        parseOfficerBatch({
          ...request(),
          operations: [{ ...term(), label: value }],
        }),
      ).toThrow(InvalidOfficerCommand);
      expect(parseOfficerBatch({ ...request(), note: value }).note).toBe(value);
      expect(
        parseOfficerBatch({
          ...request(),
          operations: [{ kind: "voidTerm", id: id(4), reason: value }],
        }).operations[0],
      ).toMatchObject({ reason: value });
    }
    for (const value of ["first\rsecond", "first\tsecond", "first\u2028second"])
      expect(() => parseOfficerBatch({ ...request(), note: value })).toThrow(
        InvalidOfficerCommand,
      );
    expect(
      parseOfficerBatch({ ...request(), note: "שלום\u200f English\u200e" })
        .note,
    ).toBe("שלום\u200f English\u200e");
  });
  it("normalizes negative zero, supports the SQL safe-integer revision ceiling, and normalizes null notes", () => {
    expect(
      Object.is(
        parseOfficerBatch({ ...request(), expectedRevision: -0 })
          .expectedRevision,
        -0,
      ),
    ).toBe(false);
    expect(
      parseOfficerBatch({
        ...request(),
        expectedRevision: Number.MAX_SAFE_INTEGER,
      }).expectedRevision,
    ).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseOfficerBatch({ ...request(), note: null })).toEqual(
      parseOfficerBatch(request()),
    );
  });
  it.each(["id", "termId", "membershipId"])(
    "validates canonical nested UUID variants for %s",
    (field) => {
      for (const value of [
        id(1).toUpperCase(),
        id(1).replace("7000", "4000"),
        id(1).replace("8000", "c000"),
      ]) {
        expect(() =>
          parseOfficerBatch({
            ...request(),
            operations: [{ ...appoint(), [field]: value }],
          }),
        ).toThrow(InvalidOfficerCommand);
      }
    },
  );
  it("rejects duplicate appointment operations and fields from another operation kind", () => {
    for (const operations of [
      [appoint(), { kind: "withdrawAppointment", id: id(5) }],
      [
        { kind: "correctAppointment", id: id(5), startsAt: null, endsAt: null },
        { kind: "voidAppointment", id: id(5), reason: "Duplicate" },
      ],
    ])
      expect(() => parseOfficerBatch({ ...request(), operations })).toThrow(
        "Duplicate officer operation",
      );
    for (const operation of [
      { kind: "voidTerm", id: id(4) },
      {
        kind: "correctAppointment",
        id: id(5),
        startsAt: null,
        endsAt: null,
        label: "Unexpected",
      },
      { kind: "__proto__", id: id(4) },
      { kind: 1, id: id(4) },
    ])
      expect(() =>
        parseOfficerBatch({ ...request(), operations: [operation] }),
      ).toThrow(InvalidOfficerCommand);
  });
  it("rejects hidden/symbol/inherited operation fields but accepts null-prototype records", () => {
    const hidden = appoint();
    Object.defineProperty(hidden, "extra", { value: true });
    for (const operation of [
      hidden,
      { ...appoint(), [Symbol("extra")]: true },
      Object.create(appoint()),
    ]) {
      expect(() =>
        parseOfficerBatch({ ...request(), operations: [operation] }),
      ).toThrow(InvalidOfficerCommand);
    }
    const operation = Object.assign(Object.create(null), term());
    const input = Object.assign(Object.create(null), request(), {
      operations: [operation],
    });
    expect(parseOfficerBatch(input).operations).toEqual([term()]);
  });
  it("pins UTF-16 text boundaries and keeps operation order part of request identity", () => {
    expect(
      parseOfficerBatch({
        ...request(),
        operations: [{ ...term(), label: "😀".repeat(60) }],
      }).operations[0],
    ).toMatchObject({ label: "😀".repeat(60) });
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [{ ...term(), label: "😀".repeat(61) }],
      }),
    ).toThrow(InvalidOfficerCommand);
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [{ kind: "voidTerm", id: id(4), reason: "x".repeat(501) }],
      }),
    ).toThrow(InvalidOfficerCommand);
    const operations = [term(), appoint()],
      forward = parseOfficerBatch({ ...request(), operations }),
      backward = parseOfficerBatch({
        ...request(),
        operations: [...operations].reverse(),
      });
    expect(backward.operations).toEqual([...forward.operations].reverse());
  });
  it.each([
    "2027-04-09T24:00:00.000Z",
    "2027-04-09T16:00:60.000Z",
    "2027-13-01T00:00:00.000Z",
    "2027-04-09t16:00:00.000z",
    " 2027-04-09T16:00:00.000Z",
    "2027-04-09T16:00:00.000Z ",
  ])("rejects additional noncanonical instant %s", (startsAt) => {
    expect(() =>
      parseOfficerBatch({
        ...request(),
        operations: [{ ...term(), startsAt }],
      }),
    ).toThrow(InvalidOfficerCommand);
  });
  it("accepts exactly 65536 normalized UTF-8 bytes and refuses 65537", () => {
    const operations = Array.from({ length: 50 }, (_, n) => ({
      kind: "voidAppointment",
      id: id(n + 10),
      reason: "字".repeat(380),
    }));
    const input = { ...request(), note: null, operations },
      bytes = (value: unknown) =>
        new TextEncoder().encode(JSON.stringify(value)).byteLength;
    let remaining = 65536 - bytes(input);
    expect(remaining).toBeGreaterThan(0);
    for (const op of operations) {
      const count = Math.min(500 - op.reason.length, remaining);
      op.reason += "x".repeat(count);
      remaining -= count;
    }
    expect(remaining).toBe(0);
    expect(bytes(input)).toBe(65536);
    expect(parseOfficerBatch(input).operations).toHaveLength(50);
    operations.find((op) => op.reason.length < 500)!.reason += "x";
    expect(bytes(input)).toBe(65537);
    expect(() => parseOfficerBatch(input)).toThrow(InvalidOfficerCommand);
  });
});
