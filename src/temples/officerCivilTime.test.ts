// @vitest-environment node
import { DateTime, Settings } from "luxon";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  officerCivilInputForInstant,
  resolveOfficerCivilTime as resolve,
} from "./officerCivilTime";
import { isOfficerTimeZone, parseOfficerBatch } from "./officerCommands";

afterEach(() => vi.restoreAllMocks());
const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
function roundTrip(instant: string, timeZone: string) {
  const input = officerCivilInputForInstant(Date.parse(instant), timeZone);
  expect(input.ok).toBe(true);
  if (!input.ok) throw new Error(input.code);
  const result = resolve({ ...input, timeZone });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.code);
  expect(result.value.instant).toBe(instant);
  const batch = parseOfficerBatch({
    version: 1,
    operationId: id(1),
    expectedActorId: id(2),
    templeId: id(3),
    expectedRevision: 0,
    operations: [
      {
        kind: "addTerm",
        id: id(4),
        label: "Synthetic installation",
        timeZone,
        startsAt: result.value.instant,
        endsAt: null,
      },
    ],
  });
  expect(batch.operations[0]).toMatchObject({ startsAt: instant, timeZone });
  return { input, value: result.value };
}

describe("officer civil times", () => {
  it.each([
    ["2024-02-29T12:34", "2024-02-29T12:34:00.000Z"],
    ["2024-02-29T12:34:56.5", "2024-02-29T12:34:56.500Z"],
    ["2024-02-29T12:34:56.05", "2024-02-29T12:34:56.050Z"],
    ["2024-02-29T12:34:56.007", "2024-02-29T12:34:56.007Z"],
    ["0001-01-01T00:00", "0001-01-01T00:00:00.000Z"],
    ["9999-12-31T23:59:59.999", "9999-12-31T23:59:59.999Z"],
  ])("resolves strict UTC input %s without rounding", (civil, instant) => {
    expect(resolve({ civil, timeZone: "UTC" })).toEqual({
      ok: true,
      value: { instant, offsetSeconds: 0 },
    });
    expect(resolve({ civil, timeZone: "UTC", chosenInstant: instant })).toEqual(
      {
        ok: true,
        value: { instant, offsetSeconds: 0 },
      },
    );
    expect(roundTrip(instant, "UTC").input).not.toHaveProperty("chosenInstant");
  });

  it.each([
    "",
    "2023-02-29T12:00",
    "2024-02-30T12:00",
    "2024-00-01T00:00",
    "2024-13-01T00:00",
    "2024-01-00T00:00",
    "2024-01-01T24:00",
    "2024-01-01T12:60",
    "2024-01-01T12:00:60",
    "2024-01-01T12:00.5",
    "2024-01-01T12:00:00.0001",
    "2024-01-01T12:00Z",
    "2024-01-01T12:00+02:00",
    "2024-01-01t12:00",
    "2024-1-01T12:00",
    " 2024-01-01T12:00",
    "2024-01-01T12:00\n",
    "0000-01-01T00:00",
    "10000-01-01T00:00",
    null,
    0,
  ])("refuses malformed or impossible local fields %s", (civil) => {
    expect(resolve({ civil, timeZone: "UTC" })).toEqual({
      ok: false,
      code: "INVALID_CIVIL_TIME",
    });
  });

  it.each([
    "",
    "system",
    "local",
    "UTC+02:00",
    "GMT+2",
    "+02:00",
    "Mars/Temple",
    " UTC",
    "UTC\n",
    "A".repeat(65),
    null,
  ])("shares the batch parser's zone refusal for %s", (timeZone) => {
    expect(isOfficerTimeZone(timeZone)).toBe(false);
    expect(resolve({ civil: "2024-01-01T12:00", timeZone })).toEqual({
      ok: false,
      code: "INVALID_ZONE",
    });
    expect(officerCivilInputForInstant(0, timeZone)).toEqual({
      ok: false,
      code: "INVALID_ZONE",
    });
  });
  it.each([
    "UTC",
    "utc",
    "GMT",
    "GMT+0",
    "Etc/GMT+5",
    "Asia/Jerusalem",
    "US/Eastern",
  ])(
    "keeps accepted named-zone spelling compatible with commands: %s",
    (timeZone) => {
      expect(isOfficerTimeZone(timeZone)).toBe(true);
      const result = resolve({ civil: "2024-06-01T12:00", timeZone });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.code);
      roundTrip(result.value.instant, timeZone);
    },
  );

  it.each([
    [
      "America/New_York",
      "2024-11-03T01:30",
      "2024-11-03T05:30:00.000Z",
      "2024-11-03T06:30:00.000Z",
      -14400,
      -18000,
    ],
    [
      "Asia/Jerusalem",
      "2024-10-27T01:30",
      "2024-10-26T22:30:00.000Z",
      "2024-10-26T23:30:00.000Z",
      10800,
      7200,
    ],
    [
      "Australia/Lord_Howe",
      "2024-04-07T01:45",
      "2024-04-06T14:45:00.000Z",
      "2024-04-06T15:15:00.000Z",
      39600,
      37800,
    ],
  ] as const)(
    "requires explicit choice in %s repeated local time",
    (timeZone, civil, first, second, firstOffset, secondOffset) => {
      expect(resolve({ civil, timeZone })).toEqual({
        ok: false,
        code: "AMBIGUOUS_TIME",
        choices: [
          { instant: first, offsetSeconds: firstOffset },
          { instant: second, offsetSeconds: secondOffset },
        ],
      });
      for (const [instant, offsetSeconds] of [
        [first, firstOffset],
        [second, secondOffset],
      ] as const) {
        expect(resolve({ civil, timeZone, chosenInstant: instant })).toEqual({
          ok: true,
          value: { instant, offsetSeconds },
        });
        expect(roundTrip(instant, timeZone).input.chosenInstant).toBe(instant);
        const millisecond = instant.replace(".000Z", ".123Z");
        expect(roundTrip(millisecond, timeZone).input.civil).toMatch(
          /:00\.123$/,
        );
      }
    },
  );

  it.each([
    ["America/New_York", "2024-03-10T02:30"],
    ["Asia/Jerusalem", "2024-03-29T02:00"],
    ["Asia/Jerusalem", "2024-03-29T02:59:59.999"],
    ["Australia/Lord_Howe", "2024-10-06T02:15"],
    ["Pacific/Apia", "2011-12-30T12:00"],
  ])("rejects normalized gaps in %s at %s", (timeZone, civil) => {
    expect(resolve({ civil, timeZone })).toEqual({
      ok: false,
      code: "NONEXISTENT_TIME",
    });
    expect(
      resolve({ civil, timeZone, chosenInstant: "2024-01-01T00:00:00.000Z" }),
    ).toEqual({ ok: false, code: "NONEXISTENT_TIME" });
  });

  it.each([
    ["America/New_York", "2024-11-03T00:59:59.999", false],
    ["America/New_York", "2024-11-03T01:00:00.000", true],
    ["America/New_York", "2024-11-03T01:59:59.999", true],
    ["America/New_York", "2024-11-03T02:00", false],
    ["Asia/Jerusalem", "2024-03-29T03:00", false],
    ["Australia/Lord_Howe", "2024-04-07T01:29:59.999", false],
    ["Australia/Lord_Howe", "2024-04-07T01:30", true],
    ["Australia/Lord_Howe", "2024-04-07T01:59:59.999", true],
    ["Australia/Lord_Howe", "2024-04-07T02:00", false],
    ["Australia/Lord_Howe", "2024-10-06T02:30", false],
  ] as const)(
    "respects transition boundary %s %s",
    (timeZone, civil, ambiguous) => {
      const result = resolve({ civil, timeZone });
      expect(result.ok ? "single" : result.code).toBe(
        ambiguous ? "AMBIGUOUS_TIME" : "single",
      );
    },
  );

  it("preserves historical seconds offsets exactly with the recorded host tzdata", () => {
    const expected = {
      instant: "1880-06-01T16:56:02.000Z",
      offsetSeconds: -17762,
    };
    expect(
      resolve({ civil: "1880-06-01T12:00", timeZone: "America/New_York" }),
    ).toEqual({ ok: true, value: expected });
    expect(roundTrip(expected.instant, "America/New_York").value).toEqual(
      expected,
    );
  });
  it("rejects stale, malformed and noncanonical choices in fixed error order", () => {
    const bad = { civil: "bad", timeZone: "bad", chosenInstant: "bad" };
    expect(resolve(bad)).toEqual({ ok: false, code: "INVALID_ZONE" });
    expect(resolve({ ...bad, timeZone: "UTC" })).toEqual({
      ok: false,
      code: "INVALID_CIVIL_TIME",
    });
    for (const chosenInstant of [
      null,
      "bad",
      "2024-03-10T02:30:00Z",
      "2024-02-30T00:00:00.000Z",
    ])
      expect(
        resolve({
          civil: "2024-03-10T02:30",
          timeZone: "America/New_York",
          chosenInstant,
        }),
      ).toEqual({ ok: false, code: "INVALID_CHOICE" });
    expect(
      resolve({
        civil: "2024-11-04T01:30",
        timeZone: "America/New_York",
        chosenInstant: "2024-11-03T05:30:00.000Z",
      }),
    ).toEqual({ ok: false, code: "INVALID_CHOICE" });
  });
  it("refuses unsupported UTC/local years and fractional milliseconds without truncation", () => {
    expect(
      resolve({ civil: "0001-01-01T00:00", timeZone: "Asia/Tokyo" }),
    ).toEqual({ ok: false, code: "UNSUPPORTED_INSTANT" });
    expect(
      resolve({
        civil: "9999-12-31T23:59:59.999",
        timeZone: "America/New_York",
      }),
    ).toEqual({ ok: false, code: "UNSUPPORTED_INSTANT" });
    for (const ms of [
      NaN,
      Infinity,
      0.5,
      Date.parse("0000-01-01T00:00:00Z"),
      Date.parse("+010000-01-01T00:00:00Z"),
      8.64e15,
    ])
      expect(officerCivilInputForInstant(ms, "UTC")).toEqual({
        ok: false,
        code: "UNSUPPORTED_INSTANT",
      });
    expect(
      officerCivilInputForInstant(
        Date.parse("0001-01-01T00:00:00Z"),
        "America/New_York",
      ),
    ).toEqual({ ok: false, code: "UNSUPPORTED_INSTANT" });
    expect(
      officerCivilInputForInstant(
        Date.parse("9999-12-31T23:59:59.999Z"),
        "Asia/Tokyo",
      ),
    ).toEqual({ ok: false, code: "UNSUPPORTED_INSTANT" });
    const candidate = DateTime.fromISO("2024-01-01T00:00:00.000Z", {
      setZone: true,
    });
    vi.spyOn(candidate, "toMillis").mockReturnValue(candidate.toMillis() + 0.5);
    vi.spyOn(DateTime.prototype, "getPossibleOffsets").mockReturnValue([
      candidate,
    ]);
    expect(resolve({ civil: "2024-01-01T00:00", timeZone: "UTC" })).toEqual({
      ok: false,
      code: "UNSUPPORTED_INSTANT",
    });
  });
  it("ignores device/default zone, calendar, digits, clock and invalid-date throwing settings", () => {
    const saved = {
      zone: Settings.defaultZone,
      locale: Settings.defaultLocale,
      calendar: Settings.defaultOutputCalendar,
      digits: Settings.defaultNumberingSystem,
      now: Settings.now,
      throws: Settings.throwOnInvalid,
    };
    try {
      Settings.defaultZone = "Pacific/Honolulu";
      Settings.defaultLocale = "ar";
      Settings.defaultOutputCalendar = "islamic";
      Settings.defaultNumberingSystem = "arab";
      Settings.now = () => {
        throw new Error("The clock is not a civil-time input");
      };
      Settings.throwOnInvalid = true;
      expect(resolve({ civil: "2024-01-01T00:00", timeZone: "UTC" })).toEqual({
        ok: true,
        value: { instant: "2024-01-01T00:00:00.000Z", offsetSeconds: 0 },
      });
      expect(resolve({ civil: "2023-02-29T00:00", timeZone: "UTC" })).toEqual({
        ok: false,
        code: "INVALID_CIVIL_TIME",
      });
      expect(
        roundTrip("2024-11-03T06:30:00.123Z", "America/New_York").input.civil,
      ).toBe("2024-11-03T01:30:00.123");
    } finally {
      Settings.defaultZone = saved.zone;
      Settings.defaultLocale = saved.locale;
      Settings.defaultOutputCalendar = saved.calendar;
      Settings.defaultNumberingSystem = saved.digits;
      Settings.now = saved.now;
      Settings.throwOnInvalid = saved.throws;
    }
  });
});

it("refuses a fractional local timestamp before reporting a nonexistent time", () => {
  const local = DateTime.fromISO("2024-01-01T00:00:00.000Z", { setZone: true });
  vi.spyOn(local, "toMillis").mockReturnValue(local.toMillis() + 0.5);
  vi.spyOn(DateTime.prototype, "setZone").mockReturnValue(local);
  expect(resolve({ civil: "2024-01-01T00:00", timeZone: "UTC" })).toEqual({
    ok: false,
    code: "UNSUPPORTED_INSTANT",
  });
});
it("maps failed re-resolution of an existing instant to an unsupported prefill", () => {
  vi.spyOn(DateTime.prototype, "getPossibleOffsets").mockImplementation(() => {
    throw new Error("Synthetic timezone engine fault");
  });
  expect(
    officerCivilInputForInstant(Date.parse("2024-01-01T00:00:00.000Z"), "UTC"),
  ).toEqual({ ok: false, code: "UNSUPPORTED_INSTANT" });
});
