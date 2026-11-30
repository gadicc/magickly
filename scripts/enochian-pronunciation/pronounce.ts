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

/**
 * The GD styles' tables a figure varies a reading with: each consonant's
 * sound and the vowel of its Hebrew name. The figure test hashes them
 * into the figures that use them.
 */
export function gdTables() {
  return { gdConsonants: GD.consonants, gdHebrew: GD.hebrew };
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

const USAGE = `usage: pnpm -s enochian:pronounce [--json] WORD ...
       pnpm -s enochian:pronounce --json --keys
       pnpm -s enochian:pronounce --json --tables`;

const FLAGS = ["--json", "--keys", "--tables"];

/** Arguments the command cannot run: the message ends with the usage. */
export class UsageError extends Error {
  constructor(problem: string) {
    super(`${problem}\n${USAGE}`);
  }
}

/** What the command prints for its arguments. */
export function run(args: readonly string[]): string {
  const flags = args.filter((arg) => arg.startsWith("-"));
  const words = args.filter((arg) => !arg.startsWith("-"));
  const unknown = flags.filter((flag) => !FLAGS.includes(flag));
  if (unknown.length) throw new UsageError(`unknown: ${unknown.join(" ")}`);
  const json = flags.includes("--json");
  const keys = flags.includes("--keys");
  const tables = flags.includes("--tables");
  if (keys && tables) throw new UsageError("--keys or --tables, not both");
  if (keys || tables) {
    if (!json) throw new UsageError("--keys and --tables print JSON only");
    if (words.length) throw new UsageError("no words with --keys or --tables");
    // The GD styles' sound for a consonant and the vowel of its Hebrew
    // name, which they add before another consonant: a figure that tries a
    // final with and without its vowel takes both from here, not a copy.
    if (tables) return JSON.stringify(gdTables());
    return JSON.stringify(keyRows());
  }
  if (!words.length) throw new UsageError("no words given");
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
  // A reader that stops early (| head) closes the pipe: not an error.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0);
    throw error;
  });
  try {
    process.stdout.write(`${run(process.argv.slice(2))}\n`);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exit(2);
  }
}
