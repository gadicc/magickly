import type { EnochianKey } from "magick-data/enochian/keys";

/**
 * Where the witnesses disagree about a word itself (plan 115, D5), from
 * `keys.json5` alone. A category is a disagreement between prints, never
 * a difference of division (Casaubon's run-together words, the Golden
 * Dawn's joins, splits and overlaps) nor our own readings (the spelling
 * map), which stay unmarked.
 */

/**
 * The categories, in precedence: the first a row has is the line under
 * its word.
 * - `crowley`: Casaubon's print lost the word; Crowley's form stands in.
 * - `damaged`: damaged or misprinted in Casaubon: the letters differ.
 * - `uncertain`: an uncertain reading.
 * - `absent`: left out by the Golden Dawn.
 */
export const DIFF_CATEGORIES = [
  "crowley",
  "damaged",
  "uncertain",
  "absent",
] as const;
export type DiffCategory = (typeof DIFF_CATEGORIES)[number];

/** A row's categories, and Casaubon's print where it is damaged. */
export interface RowDifference {
  of: DiffCategory[];
  printed?: string;
}

/** A Key's rows that differ, by row from 1. */
export type PageDifferences = Readonly<Record<number, RowDifference>>;

/**
 * The print alone: `printed` as Casaubon's page has it, without the notes
 * in brackets that are our own ("TELOC.. (damaged)" is "TELOC..").
 */
export const printedReading = (printed: string) =>
  printed.replace(/\s*\([^)]*\)/g, "").trim();

/**
 * The letters alone, in capitals, U and V as one letter, and Dee's Δ, his
 * siglum, as the D it stands for ("ΔS" is DS).
 */
const letters = (text: string) =>
  text
    .toUpperCase()
    .replace(/Δ/g, "D")
    .replace(/V/g, "U")
    .replace(/[^A-Z]/g, "");

/** The fewest letters changed, added or dropped to make one word the other. */
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}

/**
 * What one of Casaubon's `printed` values is (D5), our bracketed notes
 * set aside: `stray`, the word's own letters with a stray mark, a space
 * or a stray letter or two beside it ("DS.", "V ML", "QZ MOZ", "S,
 * FETHARZI"); `runTogether`, the word printed run into the next
 * ("ODCHIF", "IVONPH (one entry)"), a division and ours to make; or
 * `damaged`, letters lost, blotted or misprinted, shown by a mark of
 * damage, a reading of alternatives, or a letter or two changed. Any
 * other kind fails the build, so a new one is looked at.
 */
export function printedKind(
  word: string,
  printed: string,
): "stray" | "runTogether" | "damaged" {
  const print = printedReading(printed);
  const is = letters(word);
  const tokens = print.split(/[\s,]+/).filter(Boolean);
  if (
    letters(print) === is ||
    (tokens.length > 1 && tokens.some((token) => letters(token) === is))
  )
    return "stray";
  if (
    /one entry/.test(printed) ||
    (/^[A-Z]+$/.test(print) && letters(print).includes(is))
  )
    return "runTogether";
  if (/[^A-Za-z ]|\bor\b/.test(print) || distance(letters(print), is) <= 2)
    return "damaged";
  throw new Error(`An unknown kind of print: ${word} printed "${printed}"`);
}

/** Each of a Key's rows whose witnesses disagree about the word. */
export function keyDifferences(
  key: EnochianKey,
): Record<number, RowDifference> {
  const out: Record<number, RowDifference> = {};
  key.rows.forEach((row, index) => {
    const casaubon = row.readings.casaubon1659;
    const damaged =
      casaubon?.printed &&
      printedKind(casaubon.word, casaubon.printed) === "damaged";
    const has: Record<DiffCategory, unknown> = {
      crowley: row.notInCasaubon,
      damaged,
      uncertain: row.uncertain,
      absent: row.readings.equinox1912no8?.marker === "absent",
    };
    const of = DIFF_CATEGORIES.filter((category) => has[category]);
    if (!of.length) return;
    out[index + 1] = damaged
      ? { of, printed: printedReading(casaubon.printed!) }
      : { of };
  });
  return out;
}
