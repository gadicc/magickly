import { describe, expect, it, vi } from "vitest";
import { prepareOfficerForm } from "./officerForm";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const civil = (value = "2027-04-09T19:00", timeZone = "Asia/Jerusalem") => ({
  civil: value,
  timeZone,
});
const term = () => ({
  kind: "addTerm",
  id: id(4),
  label: "Synthetic installation",
  timeZone: "Asia/Jerusalem",
  startsAt: civil(),
  endsAt: null,
});
const appoint = () => ({
  kind: "appoint",
  id: id(5),
  termId: id(4),
  membershipId: id(6),
  office: "stolistes",
  timeZone: "Asia/Jerusalem",
  startsAt: null,
  endsAt: null,
});
const request = (operations: unknown[] = [term()]) => ({
  version: 1,
  operationId: id(1),
  expectedActorId: id(2),
  templeId: id(3),
  expectedRevision: 0,
  note: null,
  operations,
});

describe("pure officer civil-form preparation", () => {
  it("resolves edited dates on the server-compatible path and owns canonical request data", () => {
    const input = request([term(), appoint()]),
      original = JSON.stringify(input);
    const result = prepareOfficerForm(input);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected preparation");
    expect(result.request).toEqual({
      ...input,
      operations: [
        { ...term(), startsAt: "2027-04-09T16:00:00.000Z" },
        {
          kind: "appoint",
          id: id(5),
          termId: id(4),
          membershipId: id(6),
          office: "stolistes",
          startsAt: null,
          endsAt: null,
        },
      ],
    });
    expect(JSON.stringify(input)).toBe(original);
    expect(result.request).not.toBe(input);
    expect(result.request.operations[0]).not.toBe(input.operations[0]);
  });
  it("preserves exact unedited UTC bounds on label-only correction without civil conversion", () => {
    const result = prepareOfficerForm(
      request([
        {
          ...term(),
          kind: "correctTerm",
          startsAt: { instant: "1880-01-01T02:03:04.567Z" },
          endsAt: { instant: "1881-01-01T02:03:04.568Z" },
        },
      ]),
    );
    expect(result).toMatchObject({
      ok: true,
      request: {
        operations: [
          {
            startsAt: "1880-01-01T02:03:04.567Z",
            endsAt: "1881-01-01T02:03:04.568Z",
          },
        ],
      },
    });
  });
  it("keeps appointment overrides and inheritance distinct, stripping presentation metadata", () => {
    const result = prepareOfficerForm(
      request([
        {
          kind: "correctAppointment",
          id: id(5),
          termId: id(4),
          timeZone: "Asia/Jerusalem",
          startsAt: null,
          endsAt: civil(),
        },
      ]),
    );
    expect(result).toMatchObject({
      ok: true,
      request: {
        operations: [
          {
            kind: "correctAppointment",
            id: id(5),
            startsAt: null,
            endsAt: "2027-04-09T16:00:00.000Z",
          },
        ],
      },
    });
    if (result.ok)
      expect(Object.keys(result.request.operations[0])).toEqual([
        "kind",
        "id",
        "startsAt",
        "endsAt",
      ]);
  });
  it("returns bounded field-specific server fold choices and accepts only an exact choice", () => {
    const operation = {
      ...term(),
      timeZone: "America/New_York",
      startsAt: civil("2026-11-01T01:30", "America/New_York"),
    };
    const result = prepareOfficerForm(request([operation]));
    expect(result).toEqual({
      ok: false,
      code: "INVALID_TIME",
      operationIndex: 0,
      field: "startsAt",
      reason: "AMBIGUOUS_TIME",
      choices: [
        { instant: "2026-11-01T05:30:00.000Z", offsetSeconds: -14400 },
        { instant: "2026-11-01T06:30:00.000Z", offsetSeconds: -18000 },
      ],
    });
    expect(
      prepareOfficerForm(
        request([
          {
            ...operation,
            startsAt: {
              ...operation.startsAt,
              chosenInstant: "2026-11-01T06:30:00.000Z",
            },
          },
        ]),
      ),
    ).toMatchObject({
      ok: true,
      request: { operations: [{ startsAt: "2026-11-01T06:30:00.000Z" }] },
    });
  });
  it("refuses a DST gap with no submitted labels or dates in the error", () => {
    const result = prepareOfficerForm(
      request([
        {
          ...term(),
          label: "SYNTHETIC_PRIVATE_LABEL",
          timeZone: "America/New_York",
          startsAt: civil("2026-03-08T02:30", "America/New_York"),
        },
      ]),
    );
    expect(result).toEqual({
      ok: false,
      code: "INVALID_TIME",
      operationIndex: 0,
      field: "startsAt",
      reason: "NONEXISTENT_TIME",
    });
  });
  it("requires edited fields to use their displayed term zone and same-batch term corrections", () => {
    expect(
      prepareOfficerForm(
        request([{ ...term(), startsAt: civil("2027-04-09T19:00", "UTC") }]),
      ),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
    expect(
      prepareOfficerForm(request([term(), { ...appoint(), timeZone: "UTC" }])),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
    expect(
      prepareOfficerForm(
        request([
          { ...term(), kind: "correctTerm" },
          { ...appoint(), kind: "correctAppointment", timeZone: "UTC" },
        ]),
      ),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
  });
  it.each([
    { kind: "withdrawAppointment", id: id(5) },
    { kind: "voidTerm", id: id(4), reason: "Synthetic correction" },
    { kind: "voidAppointment", id: id(5), reason: "Synthetic correction" },
  ])("delegates non-date command $kind unchanged", (operation) => {
    expect(prepareOfficerForm(request([operation]))).toEqual({
      ok: true,
      request: request([operation]),
    });
  });
  it.each([
    null,
    undefined,
    [],
    new Date(),
    "request",
    { ...request(), version: 2 },
    { ...request(), expectedRevision: -1 },
    { ...request(), operations: [] },
    { ...request(), operations: Array.from({ length: 51 }, () => term()) },
    { ...request(), extra: true },
    request([{ ...term(), label: "x".repeat(121) }]),
    request([{ ...term(), startsAt: null }]),
    request([{ ...term(), startsAt: { instant: "2026-02-30T00:00:00.000Z" } }]),
    request([
      {
        ...term(),
        startsAt: {
          instant: "2027-04-09T16:00:00.000Z",
          civil: "2027-04-09T19:00",
        },
      },
    ]),
    request([{ ...term(), startsAt: { ...civil(), extra: true } }]),
    request([
      { ...term(), startsAt: { ...civil(), chosenInstant: undefined } },
    ]),
    request([{ ...term(), startsAt: { ...civil(), civil: "x".repeat(33) } }]),
    request([{ ...appoint(), timeZone: "device" }]),
    request([{ ...appoint(), termId: "unknown" }]),
    request([term(), term()]),
  ])("refuses malformed/oversized drafts (%#)", (input) => {
    expect(prepareOfficerForm(input)).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
  });
  it("does not invoke accessors in submitted records", () => {
    const getter = vi.fn(() => "Synthetic secret");
    const input = request();
    Object.defineProperty(input, "note", { get: getter, enumerable: true });
    expect(prepareOfficerForm(input)).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
    expect(getter).not.toHaveBeenCalled();
    const date = Object.defineProperty({}, "civil", {
      get: getter,
      enumerable: true,
    });
    expect(
      prepareOfficerForm(request([{ ...term(), startsAt: date }])),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
    expect(getter).not.toHaveBeenCalled();
  });
  it("never mints IDs or changes revision when preparing the same draft again", () => {
    const input = request();
    expect(prepareOfficerForm(input)).toEqual(prepareOfficerForm(input));
  });
});
