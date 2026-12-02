import { pronounce } from "../pronunciation/pronounce.ts";
import type { StyleId } from "../pronunciation/rules.ts";
import { LABELS } from "./labels.ts";
import type { ToEnglish } from "./lookup.ts";
import type { Run } from "./speak/run.ts";
import { letterWords } from "./spoken.ts";
import { readingGloss } from "./toEnglish.ts";
import { deaccent } from "./tokens.ts";

/**
 * What the translator's boxes show besides the tiles: the English of
 * Enochian into English as one line, and respellings in the speaker's
 * style. Pure, apart from a cache of respelled words.
 */

/** Respellings already made, by style and word. */
const respellings = new Map<string, string>();

/**
 * A word's respelling in `style`: each run of A–Z in it (`letterWords`)
 * respelled and joined by spaces, a piece with no reading kept in lower
 * case. Empty for a word with no letter.
 */
export function respellWord(word: string, style: StyleId): string {
  const key = `${style}|${word}`;
  let out = respellings.get(key);
  if (out === undefined) {
    out = letterWords(word)
      .map(
        (piece) => pronounce(piece, style)?.respelling || piece.toLowerCase(),
      )
      .join(" ");
    if (respellings.size > 5_000) respellings.clear();
    respellings.set(key, out);
  }
  return out;
}

/**
 * A speaker's run respelled in `style`: each word's respelling, joined by
 * the run's own marks, so the line pauses where the voice does.
 */
export function respellRun(run: Run, style: StyleId): string {
  return run.words
    .map((word, at) => (at ? run.marks[at - 1] : "") + respellWord(word, style))
    .join("")
    .trim();
}

/** The punctuation a reader typed between two words, as shown. */
const marksIn = (between: string) =>
  between.match(/[.,;:!?…]/g)?.join("") ?? "";

/**
 * Each token's English, by `wordOf`, joined with the punctuation the
 * reader typed between the words (and after the last). A token `wordOf`
 * gives nothing for is left out, its marks kept on the word before.
 */
function englishLine(
  result: ToEnglish,
  text: string,
  wordOf: (token: ToEnglish["tokens"][number]) => string,
): string {
  // The typed words' places, found as `enochianWords` finds them.
  const words = [...deaccent(text).matchAll(/\p{L}+(?:['-]\p{L}+)*/gu)].map(
    (match) => ({ from: match.index, to: match.index + match[0].length }),
  );
  const plain = deaccent(text);
  let out = "";
  for (const token of result.tokens) {
    const [, to] = token.span;
    const english = wordOf(token);
    const end = words[to - 1]?.to ?? plain.length;
    const marks = marksIn(plain.slice(end, words[to]?.from ?? plain.length));
    if (english) out += `${out ? " " : ""}${english}${marks}`;
    else if (out) out += marks;
  }
  return out;
}

/**
 * Enochian into English as the output box shows it: each word's first
 * reading's English in order, a word not in our data as `[AS TYPED?]`
 * and one with no known meaning as "(meaning unknown)", joined with the
 * punctuation the reader typed between the words (and after the last).
 * `text` is what the lookup read.
 */
export function shownEnglish(result: ToEnglish, text: string): string {
  return englishLine(result, text, (token) => {
    const [reading] = token.readings;
    return reading
      ? readingGloss(reading) || `(${LABELS.unknown})`
      : `[${token.input}?]`;
  });
}

/**
 * Enochian into English as the swap moves it into the box: as
 * `shownEnglish`, but clean text to read the other way. A word not in our
 * data stays the reader's own word, and one with no known meaning is left
 * out; no placeholder is moved.
 */
export function movedEnglish(result: ToEnglish, text: string): string {
  return englishLine(result, text, (token) => {
    const [reading] = token.readings;
    return reading ? readingGloss(reading) : token.input;
  });
}

/**
 * How many words a text has as `firstWords` counts them against the cap
 * (runs of letters, digits and apostrophes that hold a letter): the input
 * box's count. A test keeps the two in step.
 */
export function cappedCount(text: string): number {
  let seen = 0;
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}']+/gu))
    if (/\p{L}/u.test(match[0])) seen++;
  return seen;
}
