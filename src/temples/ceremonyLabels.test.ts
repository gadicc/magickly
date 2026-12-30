import { describe, expect, it } from "vitest";
import {
  parseCeremonyListCursor,
  parseClearCeremonyLabel,
  parseListCeremonies,
  parseSaveCeremonyDraft,
} from "./ceremonyCommands";
import {
  canAdvanceCeremonyHead,
  CEREMONY_MAX_REVISION as MAX,
} from "./ceremonyEnteredForms";
import { isCeremonyLabel } from "./ceremonyLabels";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const account = { version: 1, expectedActorId: id(1) };
const list = { ...account, templeId: id(2), before: null };
const cursor = { performanceInstantMs: 0, ceremonyId: id(3) };
const save = {
  ...account,
  ceremonyId: id(3),
  expectedHeadVersion: 1,
  expectedContentSha256: "a".repeat(64),
  performanceInstantMs: 0,
  timeZone: "UTC",
  bindings: [],
  enteredForms: {},
  label: null,
};

describe("canonical ceremony labels without a database", () => {
  it.each([
    null,
    "Autumn installation",
    "טקס האביב",
    "אֵב",
    "😀".repeat(60),
    "x".repeat(120),
  ])("accepts an optional visible label: %s", (value) => {
    expect(isCeremonyLabel(value)).toBe(true);
    expect(parseSaveCeremonyDraft({ ...save, label: value })?.label).toBe(
      value,
    );
  });
  it.each([
    undefined,
    "",
    " ",
    " leading",
    "trailing ",
    "x".repeat(121),
    "😀".repeat(61),
    "\uD800",
    "\u200B",
    "\u2800",
    "\0",
    "\u0001",
    "\u001F",
    "\u007F",
    "\u0085",
    "\u009F",
    "\u2028",
    "\u2029",
    "\u202A",
    "\u202E",
    "\u2066",
    "\u2069",
    "a\nb",
    "a\rb",
    "a\tb",
  ])("refuses a noncanonical or display-control label: %s", (value) => {
    expect(isCeremonyLabel(value)).toBe(false);
    expect(parseSaveCeremonyDraft({ ...save, label: value })).toBeNull();
  });
  it("requires an explicit label rather than clearing an omitted field", () => {
    const { label: _label, ...missing } = save;
    expect(parseSaveCeremonyDraft(missing)).toBeNull();
    const { enteredForms: _forms, ...legacy } = save;
    expect(parseSaveCeremonyDraft(legacy)).toEqual(save);
    let accesses = 0;
    expect(
      parseSaveCeremonyDraft({
        ...missing,
        get label() {
          accesses++;
          return "Synthetic";
        },
      }),
    ).toBeNull();
    expect(accesses).toBe(0);
  });
});

describe("owned discovery and label-clear commands", () => {
  it("owns the cursor and canonicalizes negative zero", () => {
    const raw = { ceremonyId: id(3), performanceInstantMs: -0 };
    const parsed = parseListCeremonies({ ...list, before: raw });
    expect(parsed).toEqual({ ...list, before: cursor });
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed?.before)).toBe(true);
    expect(Object.is(parsed?.before?.performanceInstantMs, -0)).toBe(false);
    raw.performanceInstantMs = 1;
    expect(parsed?.before?.performanceInstantMs).toBe(0);
    expect(parseListCeremonies(list)).toEqual(list);
  });
  it.each([
    undefined,
    [],
    { ...cursor, extra: true },
    { ceremonyId: id(3) },
    { ...cursor, ceremonyId: id(3).toUpperCase() },
    { ...cursor, performanceInstantMs: NaN },
    { ...cursor, performanceInstantMs: Infinity },
    { ...cursor, performanceInstantMs: 0.5 },
    { ...cursor, performanceInstantMs: -62135596800001 },
    { ...cursor, performanceInstantMs: 253402300800000 },
  ])("refuses a malformed cursor: %s", (before) => {
    expect(parseCeremonyListCursor(before)).toBeNull();
    expect(parseListCeremonies({ ...list, before })).toBeNull();
  });
  it("refuses inherited/accessor fields without invoking them", () => {
    let accesses = 0;
    const accessor = {
      ceremonyId: id(3),
      get performanceInstantMs() {
        accesses++;
        return 0;
      },
    };
    expect(parseListCeremonies({ ...list, before: accessor })).toBeNull();
    expect(parseCeremonyListCursor(Object.create(cursor))).toBeNull();
    expect(
      parseListCeremonies({
        ...list,
        before: { ...cursor, [Symbol("hidden")]: true },
      }),
    ).toBeNull();
    expect(accesses).toBe(0);
  });
  it("requires exact scope, with no stale CAS or label value on clear", () => {
    const { before: _before, ...missing } = list;
    expect(parseListCeremonies(missing)).toBeNull();
    expect(parseListCeremonies({ ...list, ceremonyId: id(3) })).toBeNull();
    const scope = { ...account, ceremonyId: id(3) };
    expect(parseClearCeremonyLabel(scope)).toEqual(scope);
    expect(
      parseClearCeremonyLabel({ ...scope, expectedHeadVersion: 1 }),
    ).toBeNull();
    expect(parseClearCeremonyLabel({ ...scope, label: null })).toBeNull();
  });
});

describe("independent label privacy reserve", () => {
  it.each([
    [MAX - 66, 64, true, true],
    [MAX - 65, 64, true, false],
    [MAX - 65, 64, false, true],
    [MAX - 2, 0, true, true],
    [MAX - 1, 0, true, false],
    [MAX - 1, 0, false, true],
    [1, 65, false, false],
  ] as const)(
    "reserves a label independently: %s %s %s",
    (head, count, hasLabel, expected) => {
      expect(canAdvanceCeremonyHead(head, count, hasLabel)).toBe(expected);
    },
  );
  it("requires an actual label-state boolean", () => {
    expect(canAdvanceCeremonyHead(1, 0, undefined as unknown as boolean)).toBe(
      false,
    );
  });
});
