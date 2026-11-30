import { fileURLToPath } from "node:url";
import keys, { type EnochianKey } from "magick-data/enochian/keys";
import {
  pronounce,
  type Reading,
} from "../../src/app/enochian/pronunciation/pronounce";
import {
  GD,
  STYLES,
  type StyleId,
} from "../../src/app/enochian/pronunciation/rules";

/**
 * The site's own readings for the measuring scripts (plan 111, I4): the
 * Python beside this file reads every candidate reading from here, never
 * from a copy of the rules.
 *
 *   pnpm -s enochian:pronounce OD SONF           one line per word and style
 *   pnpm -s enochian:pronounce --json OD SONF    the readings, as JSON
 *   pnpm -s enochian:pronounce --json --keys     every Key row, as JSON
 *   pnpm -s enochian:pronounce --json --tables   the GD letter sounds
 */

/** A word's reading in each style; null where the word gets none. */
export type Readings = Record<StyleId, Reading | null>;

/** One row of a Key: Dee's word, Crowley's form and the engine's readings. */
export interface KeyRowReadings {
  key: number;
  /** The row's place in its Key, from 0. */
  row: number;
  /** Dee's word as Casaubon prints it ("" where his print lost it). */
  dee: string;
  /** Crowley's form in *The Equinox* I(8), as printed. */
  print: string | null;
  /** How Crowley's form stands to Dee's word (`joined`, `absent` …). */
  marker: string | null;
  readings: Readings;
}

/** A word read in all four styles. */
export function readAll(word: string): Readings {
  return Object.fromEntries(
    STYLES.map((style) => [style, pronounce(word, style)]),
  ) as Readings;
}

/** Every row of every Key, each Dee word read in all four styles. */
export function keyRows(from: readonly EnochianKey[] = keys): KeyRowReadings[] {
  return from.flatMap((key) =>
    key.rows.map((row, index) => {
      const dee = row.readings.casaubon1659?.word ?? "";
      const gd = row.readings.equinox1912no8;
      return {
        key: key.key,
        row: index,
        dee,
        print: gd?.word ?? null,
        marker: gd?.marker ?? null,
        readings: readAll(dee),
      };
    }),
  );
}

/** What the command prints for its arguments. */
export function run(args: readonly string[]): string {
  const json = args.includes("--json");
  const words = args.filter((arg) => !arg.startsWith("--"));
  if (args.includes("--keys") || args.includes("--tables")) {
    if (!json)
      throw new Error("--keys and --tables print JSON only: add --json");
    // The GD styles' sound for a consonant and the vowel of its Hebrew
    // name, which they add before another consonant: a figure that tries a
    // final with and without its vowel takes both from here, not a copy.
    if (args.includes("--tables"))
      return JSON.stringify({
        gdConsonants: GD.consonants,
        gdHebrew: GD.hebrew,
      });
    return JSON.stringify(keyRows());
  }
  if (json)
    return JSON.stringify(
      Object.fromEntries(words.map((word) => [word, readAll(word)])),
    );
  return words
    .flatMap((word) =>
      STYLES.map((style) => {
        const reading = pronounce(word, style);
        return `${word}\t${style}\t${reading ? `${reading.ipa}\t${reading.respelling}` : "(no reading)"}`;
      }),
    )
    .join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(`${run(process.argv.slice(2))}\n`);
}
