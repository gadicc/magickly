import dictionary from "magick-data/enochian/dictionary";
import { KEY_SPELLINGS } from "magick-data/enochian/keySpellings";
import keys, {
  type Aethyr,
  aethyrs,
  type EnochianKey,
  type KeyRow,
  keyVersion,
} from "magick-data/enochian/keys";
import {
  findParts,
  type Headwords,
  unhyphenated,
} from "../keys/dictionaryKeys";
import { LEITCH_SPELLINGS } from "../translate/leitchSpellings";
import { sourceOf } from "./attested";
import type { KeyPlace } from "./entryHref";
import type { SpelledAs } from "./search";

/**
 * Each headword's other spellings (plan 114, D2), for the entry's "Other
 * spellings": the Keys' forms the table reads as the headword (Casaubon's
 * print, or Crowley's where the print lost the word), the letters as
 * dictated where they are not the word backwards, and Leitch's spellings
 * (plan 081). Only spellings: Crowley's forms of words the print has are
 * respellings of the sound, under "Attested" (plan 111).
 */

/** One form of a headword, where it is found and why it is read so. */
export interface Spelling {
  form: string;
  /** Casaubon's print, Crowley's form, the letters as dictated, or Leitch. */
  from: "casaubon1659" | "equinox1912no8" | "dictated" | "leitch";
  /** The printed page of its first place; Leitch's is worked out. */
  page?: number;
  /** The scan's leaf, where there is a scan. */
  leaf?: number;
  places: KeyPlace[];
  /** What our reading of it rests on, or the row's note. */
  reason?: string;
  /** Written as one with the word beside it. */
  joined?: true;
}

/** Every headword's other spellings, in the Keys' order. */
export function buildSpellings(
  from: readonly EnochianKey[] = keys,
  table: readonly Aethyr[] = aethyrs,
  source: Headwords = dictionary,
): Record<string, Spelling[]> {
  const stripped = unhyphenated(source);
  const out: Record<string, Spelling[]> = {};
  const add = (
    headwords: readonly string[],
    one: Omit<Spelling, "places">,
    place: KeyPlace,
    row?: Pick<KeyRow, "sources">,
  ) => {
    // Casaubon's (and the dictation's) page for the Enochian, Crowley's
    // for his form: a row's sources also cite the English's page.
    const work = one.from === "equinox1912no8" ? one.from : "casaubon1659";
    const field = work === "casaubon1659" ? "enochian" : "gd";
    const at = row && sourceOf(row, work, field);
    for (const headword of headwords) {
      if (one.form === headword) continue;
      const list = (out[headword] ??= []);
      let found = list.find((s) => s.form === one.form && s.from === one.from);
      // Undefined fields drop out of the JSON.
      if (!found)
        list.push(
          (found = {
            ...one,
            page: one.page ?? at?.page,
            leaf: at?.leaf,
            places: [],
          }),
        );
      if (headwords.length > 1) found.joined = true;
      const key = JSON.stringify(place);
      if (!found.places.some((each) => JSON.stringify(each) === key))
        found.places.push(place);
    }
  };
  const listed = new Map(KEY_SPELLINGS.map((one) => [one.form, one]));
  for (const key of from) {
    // Key 19 once, and its Aethyr's slot for each Aethyr.
    for (const n of key.key === 19 ? table.map((one) => one.n) : [1])
      for (const word of keyVersion(key, "dee", n, table) ?? []) {
        const slot = word.slot === "aethyr";
        const entry = word.lookup ? listed.get(word.lookup) : undefined;
        if ((n > 1 && !slot) || !entry?.headwords.length) continue;
        add(
          entry.headwords,
          {
            form: entry.form,
            from: entry.kind === "crowley" ? "equinox1912no8" : "casaubon1659",
            reason: entry.reason,
          },
          { key: key.key, row: word.row, ...(slot && { aethyr: n }) },
          slot ? table.find((one) => one.n === n) : key.rows[word.row - 1],
        );
      }
    key.rows.forEach((row, index) => {
      const { word, dictated } = row.readings.casaubon1659 ?? {};
      const upper = dictated?.toUpperCase() ?? "";
      if (!word || !dictated || upper === word) return;
      if ([...upper].reverse().join("") === word) return;
      const shared = key.rows.filter(
        (other) => other.readings.casaubon1659?.dictated === dictated,
      );
      add(
        findParts(source, word, stripped) ?? [],
        {
          form: dictated,
          from: "dictated",
          ...(row.note && { reason: row.note }),
          ...(shared.length > 1 && { joined: true as const }),
        },
        { key: key.key, row: index + 1 },
        row,
      );
    });
  }
  for (const one of LEITCH_SPELLINGS) {
    if (one.kind !== "spelling") continue;
    const key = from.find((each) => each.key === one.key);
    const row = one.rows[0];
    const lookup = key && keyVersion(key, "dee", 1, table)?.[row - 1]?.lookup;
    if (!lookup) continue;
    add(
      findParts(source, lookup, stripped) ?? [],
      { form: one.word, from: "leitch", page: one.page },
      { key: one.key, row },
    );
  }
  return out;
}

/** Each form's headwords and whose it is, for the dictionary's search. */
export function spelledAs(
  map: Readonly<Record<string, readonly Spelling[]>> = buildSpellings(),
): SpelledAs {
  const out: Record<string, { by: Spelling["from"]; to: string[] }> = {};
  for (const [headword, list] of Object.entries(map))
    for (const one of list)
      (out[one.form] ??= { by: one.from, to: [] }).to.push(headword);
  return out;
}
