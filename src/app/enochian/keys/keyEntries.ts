import dictionary from "magick-data/enochian/dictionary";
import keys, {
  type Aethyr,
  aethyrs,
  type EnochianKey,
  KEY_VERSIONS,
  keyVersion,
} from "magick-data/enochian/keys";
import { findParts, type Headwords, unhyphenated } from "./dictionaryKeys";
import { KEY_SPELLINGS } from "./keySpellings";

export { findParts, findWord, spellings } from "./dictionaryKeys";

/**
 * Which dictionary entries the Keys' words are filed under, resolved on the
 * server, so that the Keys page sends the browser a small map of word to
 * headwords and not the dictionary (243 KB of client chunk once, when the
 * lookup happened in the component) nor the entries themselves, which its
 * popup fetches when first asked (plan 114, D3).
 *
 * The lookup is not exact-only. The Keys and the dictionary are
 * transcriptions of the same manuscripts by different hands, so a word can be
 * filed under a spelling the Keys do not use: `URBS` is `VRBS`, `GIUI` is
 * `GIVI`, `GRSAM` is `G-RSAM` (plan 032, data fixes). U and V are one letter
 * in the sources, and a hyphen in a dictionary key is a reading aid rather
 * than part of the word, so both are tried after the exact key fails.
 *
 * Dee's words are often two that the dictionary holds apart (`NORMOLAP` is
 * `NOR` and `MOLAP`), so a word found no other way is tried as two entries,
 * a first part and the rest, and both are given (plan 073, decision 9). A
 * word is always looked up by Dee's spelling, whatever the version shows.
 * Those rules live in `dictionaryKeys.ts`, without the dictionary, so the
 * translator can share them in the browser.
 */

/**
 * Every word the Keys look up, in the order the Keys say them: Dee's, in
 * every version, and on Key 19 for every Aethyr in `table`.
 */
export function keyWords(
  from: readonly EnochianKey[] = keys,
  table: readonly Aethyr[] = aethyrs,
): string[] {
  const words = new Set<string>();
  for (const key of from) {
    const calls = key.key === 19 ? table.map((one) => one.n) : [];
    for (const version of KEY_VERSIONS)
      for (const n of calls.length ? calls : [1])
        for (const word of keyVersion(key, version, n, table) ?? [])
          if (word.lookup) words.add(word.lookup);
  }
  return [...words];
}

/**
 * The headwords of each Keys word that is not its own headword: one (a
 * spelling the dictionary files otherwise, `URBS` under `VRBS`), two (a
 * word found as two parts), or none (not in the dictionary). A word
 * missing from the map is its own headword. The Keys page sends it to the
 * browser in place of the entries, which its popup fetches on demand
 * (plan 114, D3).
 */
export function keyHeadwords(
  words: Iterable<string> = keyWords(),
  source: Headwords = dictionary,
): Record<string, string[]> {
  const stripped = unhyphenated(source);
  const out: Record<string, string[]> = {};
  for (const word of words) {
    const parts = findParts(source, word, stripped) ?? [];
    if (parts.length !== 1 || parts[0] !== word) out[word] = parts;
  }
  return out;
}

/**
 * Why each word with no headword has none, where the table
 * (`keySpellings.ts`) says more than that, for the popup's "Not in the
 * dictionary".
 */
export function keyReasons(
  words: Iterable<string> = keyWords(),
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const word of words) {
    const listed = KEY_SPELLINGS.find((one) => one.form === word);
    if (listed?.reason && !listed.headwords.length) out[word] = listed.reason;
  }
  return out;
}
