import dictionary from "magick-data/enochian/dictionary";
import { KEY_SPELLINGS } from "magick-data/enochian/keySpellings";
import keys, {
  type Aethyr,
  aethyrs,
  type EnochianKey,
  KEY_VERSIONS,
  keyVersion,
} from "magick-data/enochian/keys";
import { findParts, type Headwords, unhyphenated } from "./dictionaryKeys";
import { keyDifferences } from "./differences";
import { pageAethyrs, pageKey } from "./keyPage";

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
 * (`magick-data/enochian/keySpellings`) says more than that, for the
 * popup's "Not in the dictionary".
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

/**
 * Where each of `words` is said in the Keys, for the popup's "Elsewhere in
 * the Keys": every place in Dee's version, Key 19 once, as its first
 * Aethyr's Call. The page sends this for its own words with no headword,
 * rather than every Key (plan 115, invariant 5).
 */
export function keyElsewhere(
  words: Iterable<string>,
  from: readonly EnochianKey[] = keys,
): Record<string, { key: number; row: number }[]> {
  const wanted = new Set(words);
  const out: Record<string, { key: number; row: number }[]> = {};
  for (const key of from)
    (keyVersion(key, "dee") ?? []).forEach((word, index) => {
      if (word.lookup && wanted.has(word.lookup))
        (out[word.lookup] ??= []).push({ key: key.key, row: index + 1 });
    });
  return out;
}

/**
 * What one Key's page sends the browser (plan 115, invariant 5): that Key,
 * the headwords and reasons of its own words, and where those with no
 * headword are said elsewhere; never all nineteen Keys.
 */
export function keyView(key: EnochianKey, table: readonly Aethyr[] = aethyrs) {
  const words = keyWords([key], table);
  const headwords = keyHeadwords(words);
  return {
    pageKey: pageKey(key, table),
    differences: keyDifferences(key),
    aethyrs: key.key === 19 ? pageAethyrs(table) : [],
    headwords,
    reasons: keyReasons(words),
    elsewhere: keyElsewhere(
      words.filter((word) => headwords[word]?.length === 0),
    ),
  };
}
