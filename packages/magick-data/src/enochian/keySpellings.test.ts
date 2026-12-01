import { describe, expect, it } from "vitest";
import dictionary from "./Dictionary.ts";
import { KEY_SPELLINGS, SPELLING_HEADWORDS } from "./KeySpellings.ts";
import keys, { aethyrs, keyVersion } from "./Keys.ts";

/** As the letters compare: U is V, I is J and Y, no hyphens. */
const fold = (text: string) =>
  text.replace(/-/g, "").replace(/V/g, "U").replace(/[JY]/g, "I");

/**
 * Whether the letters alone explain a reading: one headword with the same
 * consonants, vowels and doubled letters set aside; or two, run together.
 */
const byLetters = (form: string, headwords: readonly string[]) => {
  const bare = (text: string) =>
    fold(text)
      .replace(/[AEIOU]/g, "")
      .replace(/(.)\1+/g, "$1");
  return headwords.length === 1
    ? bare(form) === bare(headwords[0])
    : fold(form) === fold(headwords.join(""));
};

describe("the Keys' spellings (plan 114, D1; plan 115)", () => {
  it("lists each form once and names only headwords the dictionary has", () => {
    const forms = KEY_SPELLINGS.map((one) => one.form);
    expect(new Set(forms).size).toBe(forms.length);
    for (const { form, headwords, kind, reason } of KEY_SPELLINGS) {
      expect(headwords.length, form).toBeLessThanOrEqual(2);
      expect(kind === "absent", form).toBe(
        headwords.length === 0 && kind !== "crowley",
      );
      // A reading the letters don't explain says what it rests on.
      if (headwords.length && !byLetters(form, headwords))
        expect(reason, form).toMatch(/\S/);
      for (const headword of headwords)
        expect(
          Object.hasOwn(dictionary, headword),
          `${form}: ${headword}`,
        ).toBe(true);
    }
    expect(byLetters("ZOMDUX", ["ZOMD"])).toBe(false);
    expect(byLetters("DUIV", ["D", "VIV"])).toBe(true);
  });

  it("lists only words the Keys say", () => {
    const words = new Set<string>();
    for (const key of keys)
      for (const n of key.key === 19 ? aethyrs.map((one) => one.n) : [1])
        for (const version of ["dee", "gd"])
          for (const word of keyVersion(key, version, n) ?? [])
            if (word.lookup) words.add(word.lookup);
    for (const { form } of KEY_SPELLINGS) expect(words, form).toContain(form);
  });

  it("leaves these without a headword, and reads the rest as one or two", () => {
    // Pinned: a change of reading shows here, and in the plan.
    const counts = { spelling: 0, crowley: 0, absent: 0, joins: 0, none: 0 };
    for (const one of KEY_SPELLINGS) {
      counts[one.kind]++;
      if (one.headwords.length === 2) counts.joins++;
      if (!one.headwords.length) counts.none++;
    }
    expect(counts).toEqual({
      spelling: 49,
      crowley: 36,
      absent: 19,
      joins: 20,
      none: 25,
    });
    expect(SPELLING_HEADWORDS.get("DSONF")).toEqual(["DS", "SONF"]);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(KEY_SPELLINGS)).toBe(true);
    expect(Object.isFrozen(KEY_SPELLINGS[0])).toBe(true);
  });
});
