import { describe, expect, it } from "vitest";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  CEREMONY_ENTERED_FORMS_MAX_BYTES,
  CEREMONY_MAX_REVISION,
  canAdvanceCeremonyHead,
  equalCeremonyEnteredForms,
  parseCeremonyEnteredForms,
} from "./ceremonyEnteredForms";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const ids = (...values: number[]) => new Set(values.map(id));
const { title, ...pronouns } = createEnglishParticipantSettings({
  title: "Soror",
  preset: "she",
});
const settings = { title, pronouns };

describe("owned occasion-specific forms map", () => {
  it("owns independent settings and canonical map order without linking profiles", () => {
    const input = {
      [id(2)]: { title: null, pronouns: null },
      [id(1)]: { title, pronouns: { ...pronouns } },
    };
    const owned = parseCeremonyEnteredForms(input, ids(1, 2))!;
    expect(Object.keys(owned)).toEqual([id(1), id(2)]);
    expect(Object.isFrozen(owned)).toBe(true);
    expect(Object.isFrozen(owned[id(1)])).toBe(true);
    expect(Object.isFrozen(owned[id(1)].pronouns)).toBe(true);
    input[id(1)].title = "Frater";
    input[id(1)].pronouns!.subject = "he";
    expect(owned[id(1)]).toEqual(settings);
  });
  it("accepts explicit null components, empty maps and null prototypes", () => {
    expect(parseCeremonyEnteredForms({}, new Set())).toEqual({});
    for (const form of [
      { title: null, pronouns: null },
      { title, pronouns: null },
      { title: null, pronouns },
    ])
      expect(
        parseCeremonyEnteredForms(
          Object.assign(Object.create(null), { [id(1)]: form }),
          ids(1),
        ),
      ).toEqual({ [id(1)]: form });
  });
  it("matches exactly distinct pointer IDs without deduplicating people by forms", () => {
    expect(
      parseCeremonyEnteredForms({ [id(1)]: settings }, ids(1)),
    ).not.toBeNull();
    expect(
      parseCeremonyEnteredForms({ [id(1)]: settings }, ids(1, 2)),
    ).toBeNull();
    expect(
      parseCeremonyEnteredForms(
        { [id(1)]: settings, [id(2)]: settings },
        ids(1),
      ),
    ).toBeNull();
    expect(
      parseCeremonyEnteredForms(
        { [id(1)]: settings, [id(2)]: settings },
        ids(1, 2),
      ),
    ).not.toBeNull();
  });
  it.each([null, undefined, [], "{}", new Map(), Object.create({})])(
    "rejects non-map input %s",
    (input) => {
      expect(parseCeremonyEnteredForms(input, new Set())).toBeNull();
    },
  );
  it("refuses invalid/case-variant keys, symbols and nonenumerable fields", () => {
    for (const key of [
      "__proto__",
      "constructor",
      "legacy-entry",
      id(1).toUpperCase(),
      "019b0850-0000-4000-8000-000000000001",
    ])
      expect(
        parseCeremonyEnteredForms(
          Object.fromEntries([[key, settings]]),
          new Set([key]),
        ),
      ).toBeNull();
    expect(
      parseCeremonyEnteredForms(
        { [id(1)]: settings, [Symbol("extra")]: true },
        ids(1),
      ),
    ).toBeNull();
    expect(
      parseCeremonyEnteredForms(
        Object.defineProperty({}, id(1), { value: settings }),
        ids(1),
      ),
    ).toBeNull();
  });
  it("never invokes map or nested settings accessors", () => {
    let reads = 0;
    const accessor = () => {
      reads++;
      throw new Error("Must not invoke");
    };
    expect(
      parseCeremonyEnteredForms(
        Object.defineProperty({}, id(1), { enumerable: true, get: accessor }),
        ids(1),
      ),
    ).toBeNull();
    expect(
      parseCeremonyEnteredForms(
        {
          [id(1)]: Object.defineProperty({ pronouns: null }, "title", {
            enumerable: true,
            get: accessor,
          }),
        },
        ids(1),
      ),
    ).toBeNull();
    expect(reads).toBe(0);
  });
  it("rejects incomplete, extra and malformed settings rather than merging forms", () => {
    for (const form of [
      { title },
      { title, pronouns, memberId: id(2) },
      { title: " ", pronouns },
      { title, pronouns: { subject: "she" } },
      { title: undefined, pronouns: null },
    ])
      expect(parseCeremonyEnteredForms({ [id(1)]: form }, ids(1))).toBeNull();
  });
  it("accepts all64 maximal owned entries beyond the small-DTO sixteen-key limit", () => {
    const max = "界".repeat(256),
      value = {
        title: max,
        pronouns: {
          subject: max,
          object: max,
          possessiveDeterminer: max,
          possessivePronoun: max,
          reflexive: max,
          verbAgreement: "plural-verb",
        },
      };
    const input = Object.fromEntries(
      Array.from({ length: 64 }, (_, i) => [id(i + 1), value]),
    );
    const owned = parseCeremonyEnteredForms(
      input,
      ids(...Array.from({ length: 64 }, (_, i) => i + 1)),
    );
    expect(owned).not.toBeNull();
    expect(
      new TextEncoder().encode(JSON.stringify(owned)).byteLength,
    ).toBeLessThan(CEREMONY_ENTERED_FORMS_MAX_BYTES);
    expect(
      parseCeremonyEnteredForms(
        { ...input, [id(65)]: value },
        ids(...Array.from({ length: 65 }, (_, i) => i + 1)),
      ),
    ).toBeNull();
  });
  it("compares owned component values independent of key order", () => {
    const a = parseCeremonyEnteredForms(
      { [id(1)]: settings, [id(2)]: { title: null, pronouns: null } },
      ids(1, 2),
    )!;
    const b = parseCeremonyEnteredForms(
      {
        [id(2)]: { pronouns: null, title: null },
        [id(1)]: {
          pronouns: Object.fromEntries(Object.entries(pronouns).reverse()),
          title,
        },
      },
      ids(1, 2),
    )!;
    expect(equalCeremonyEnteredForms(a, b)).toBe(true);
    expect(equalCeremonyEnteredForms(a, {})).toBe(false);
    expect(
      equalCeremonyEnteredForms(a, {
        ...b,
        [id(1)]: { ...settings, title: "Frater" },
      }),
    ).toBe(false);
    expect(
      equalCeremonyEnteredForms(a, {
        ...b,
        [id(1)]: {
          ...settings,
          pronouns: { ...pronouns, verbAgreement: "plural-verb" },
        },
      }),
    ).toBe(false);
  });
});

describe("head capacity reserved for privacy", () => {
  it.each([
    [1, 64, true],
    [CEREMONY_MAX_REVISION - 65, 64, true],
    [CEREMONY_MAX_REVISION - 64, 64, false],
    [CEREMONY_MAX_REVISION - 2, 1, true],
    [CEREMONY_MAX_REVISION - 1, 1, false],
    [CEREMONY_MAX_REVISION - 1, 0, true],
    [CEREMONY_MAX_REVISION, 0, false],
  ] as const)("advance %i with %i entries: %s", (head, count, expected) => {
    expect(canAdvanceCeremonyHead(head, count, false)).toBe(expected);
  });
  it.each([
    [0, 0],
    [-1, 0],
    [1.5, 0],
    [NaN, 0],
    [Infinity, 0],
    [1, -1],
    [1, 0.5],
    [1, 65],
    [1, Infinity],
  ])("rejects invalid count/counter %s %s", (head, count) => {
    expect(canAdvanceCeremonyHead(head, count, false)).toBe(false);
  });
});
