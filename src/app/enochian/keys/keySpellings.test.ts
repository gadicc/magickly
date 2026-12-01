import dictionary from "magick-data/enochian/dictionary";
import keys, { aethyrs, keyVersion } from "magick-data/enochian/keys";
import { describe, expect, it } from "vitest";
import { findParts, findWord, unhyphenated } from "./dictionaryKeys";
import { keyReasons, keyWords } from "./keyEntries";
import { KEY_SPELLINGS, SPELLING_HEADWORDS } from "./keySpellings";

const NO_TABLE = new Map<string, readonly string[]>();
const stripped = unhyphenated(dictionary);
/** A word's headwords by the rules alone. */
const byRules = (word: string) =>
  findParts(dictionary, word, stripped, NO_TABLE);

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

/** Whether each Keys word's rows all lack Casaubon's word, by lookup. */
function lostOnly() {
  const lost = new Map<string, boolean>();
  for (const key of keys)
    for (const n of key.key === 19 ? aethyrs.map((one) => one.n) : [1])
      for (const word of keyVersion(key, "dee", n) ?? []) {
        if (!word.lookup) continue;
        const crowley = word.from === "equinox1912no8";
        lost.set(word.lookup, (lost.get(word.lookup) ?? true) && crowley);
      }
  return lost;
}

describe("the Keys' spellings (plan 114, D1)", () => {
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
  });

  it("holds only words the rules do not resolve, and every one they do not", () => {
    const words = keyWords();
    for (const { form, headwords } of KEY_SPELLINGS) {
      expect(words, form).toContain(form);
      expect(findWord(dictionary, form, stripped), form).toBeUndefined();
      expect(byRules(form), form).not.toEqual(headwords);
    }
    const unresolved = words.filter((word) => !byRules(word));
    const listed = [...SPELLING_HEADWORDS.keys()];
    // Listed though the split finds parts: wrong ones, which the table stops.
    expect(listed.filter((form) => !unresolved.includes(form)).sort()).toEqual([
      "GMICALZOMA",
      "OMAXA",
      "RESTIL",
    ]);
    for (const word of unresolved) expect(listed, word).toContain(word);
  });

  it("calls a form Crowley's exactly where every row with it lacks Casaubon's word", () => {
    const lost = lostOnly();
    for (const { form, kind } of KEY_SPELLINGS)
      expect(kind === "crowley", form).toBe(lost.get(form) === true);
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
    expect(byRules("ZOMDV")).toBeUndefined();
    expect(findParts(dictionary, "ZOMDV")).toEqual(["ZOMD"]);
    expect(findParts(dictionary, "CAOSAGO")).toEqual(["CAOSGO"]);
    expect(findParts(dictionary, "DSONF")).toEqual(["DS", "SONF"]);
    expect(findParts(dictionary, "SOBHAATH")).toBeUndefined();
    // The Keys page is sent the reasons of those with none, where any.
    expect(Object.keys(keyReasons()).sort()).toEqual(
      KEY_SPELLINGS.filter((one) => !one.headwords.length && one.reason)
        .map((one) => one.form)
        .sort(),
    );
    expect(byLetters("ZOMDUX", ["ZOMD"])).toBe(false);
    expect(byLetters("DUIV", ["D", "VIV"])).toBe(true);
  });
});
