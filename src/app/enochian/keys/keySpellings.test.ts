import dictionary from "magick-data/enochian/dictionary";
import {
  KEY_SPELLINGS,
  SPELLING_HEADWORDS,
} from "magick-data/enochian/keySpellings";
import keys, { aethyrs, keyVersion } from "magick-data/enochian/keys";
import { describe, expect, it } from "vitest";
import { findParts, findWord, unhyphenated } from "./dictionaryKeys";
import { keyReasons, keyWords } from "./keyEntries";

const NO_TABLE = new Map<string, readonly string[]>();
const stripped = unhyphenated(dictionary);
/** A word's headwords by the rules alone. */
const byRules = (word: string) =>
  findParts(dictionary, word, stripped, NO_TABLE);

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

/**
 * The table's own checks (each form once, its headwords in the dictionary,
 * the counts) are the package's (`magick-data/enochian/keySpellings`);
 * these hold it to the app's lookup rules.
 */
describe("the Keys' spellings against the lookup's rules (plan 114, D1)", () => {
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

  it("is needed where the rules alone go wrong or find nothing", () => {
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
  });
});
