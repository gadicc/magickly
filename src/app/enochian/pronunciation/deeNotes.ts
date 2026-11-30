import notes from "./data/deeNotes.json";
import { pronounce } from "./pronounce";

/**
 * Dee's notes beside the Keys (Casaubon 1659, `keys.json5`'s
 * `readings.casaubon1659.pronunciation`), each read once by us (plan 111,
 * H2) for what it implies about one word, in `data/deeNotes.json`:
 *
 * - `stress`: the letter Dee accents (á, é…, or "the first syllable
 *   accented", "accent ad", "accent on the last A");
 * - `syllables`: a count he states ("Three syllables", "one Syllable");
 * - `sound`: the sound of the letter at `at`, as his comparison or
 *   respelling gives it ("as Yad", "as Malpurg", "Kis"), in modern IPA
 *   and, where it differs, in the 1580s style's (`early`).
 *
 * Split-only notes ("Fa á ip" without its accent) are not judged
 * (decision 15). Not judged either: notes that read C as S ("Ca. / Sa.",
 * "Sanal. / Canal.", "Nonsf", "sa / Nonca"), which give the letter two
 * ways rather than a sound; "Mi 'calp", whose mark is not an accent;
 * "Id ůi-go"; and notes whose word is unclear ("lotch, or loch" beside
 * Telocvovim, "gt, or dgt", "Chose"). Where the general rules give
 * something else, `miss` names why (`MISSES`), and `missIn` the one Dee
 * style it misses in; a note the rules miss without a `miss` fails the
 * test, so a rule change cannot lose one silently.
 */
export interface DeeNote {
  word: string;
  /** The Key row the note is printed in, when not the word's own (Vgeg's note sits on OD's). */
  row?: string;
  /** Casaubon's pronunciation column, as `keys.json5` has it. */
  note: string;
  page: number;
  leaf: number;
  stress?: number;
  syllables?: number;
  sound?: { at: number; modern: readonly string[]; early?: readonly string[] };
  miss?: keyof typeof MISSES;
  missIn?: "dee-modern" | "dee-1580s";
}

/** Why the general rules miss a note. */
export const MISSES = {
  "word-rule": "a rule for that word alone carries Dee's note (decision 12)",
  stress: "the stress rule picks another syllable",
  count: "Dee counts the syllables otherwise",
  "q-qua":
    "Dee writes this Q alone as qua; the rules give quu, as his other four",
  "z-zod": "Dee says Z as zod where a vowel could carry it",
  "long-vowel": "Dee draws out a vowel the rules make short",
  "u-vowel": "Dee reads a V before a vowel as the vowel U",
  "i-consonant":
    "Dee reads an I or Y as the consonant y where the rules make it a vowel",
  "g-after-vowel": "Dee softens a final G after a vowel",
  "qu-k": "Dee reads QU as k",
  "letter-name":
    "Dee says a letter by its name where the rules join it to a syllable",
  "early-r":
    "Dee writes this R's vowel as e or i, where the 1580s style says u",
} as const;

export const DEE_NOTES = notes as readonly DeeNote[];

export type DeeStyle = "dee-modern" | "dee-1580s";

/** Whether the rules (without Dee's word rules, or with them) agree with a note. */
export function agrees(
  note: DeeNote,
  style: DeeStyle,
  wordRules = false,
): boolean {
  const reading = pronounce(note.word, style, { wordRules });
  if (!reading?.syllables || reading.stress === undefined) return false;
  const soundAt = (at: number) =>
    reading.trace
      .flatMap((step) => ("at" in step && step.at === at ? [step.sound] : []))
      .join("");
  if (note.syllables) return reading.syllables.length === note.syllables;
  if (note.sound) {
    const want =
      style === "dee-1580s"
        ? (note.sound.early ?? note.sound.modern)
        : note.sound.modern;
    return want.includes(soundAt(note.sound.at));
  }
  const stressed = reading.syllables[reading.stress];
  const at = note.stress ?? -1;
  return (
    at >= stressed.at &&
    at < stressed.at + stressed.letters.length &&
    soundAt(at) !== ""
  );
}

/** A figure: how many notes of a kind the rules agree with, per Dee style. */
export function deeFigure(
  kind: "stress" | "syllables" | "sound",
  style: DeeStyle,
) {
  const judged = DEE_NOTES.filter((note) => note[kind] !== undefined);
  return {
    agree: judged.filter((note) => agrees(note, style)).length,
    of: judged.length,
  };
}
