import type {
  EnochianToken,
  GapToken,
  ToEnglish,
  ToEnochian,
} from "./lookup.ts";
import {
  MAX_LETTERS,
  MAX_WORDS,
  type Mark,
  type Run,
  runText,
  speakUnits,
} from "./speak/run.ts";
import type { Pause } from "./toEnochian.ts";
import { deaccent } from "./tokens.ts";

/**
 * What the translator's speaker says (plan 116, §2): the Enochian of a
 * result, in order, as words of A–Z and the pauses between them. Pure.
 */

/** A result's run, ready to send (`SpeakBody.text`). */
export interface Spoken {
  run: Run;
  /** `runText(run)`: what is sent, and the page's copies' key. */
  text: string;
  /** Its words: at most the cap. */
  words: number;
  /** Words past the cap were left out. */
  cut: boolean;
  /** The units it uses (`speakUnits`). */
  units: number;
  /**
   * The dictionary key, when the run is one word spelled as one (case
   * aside): it plays the say route's stored clip, free (§4).
   */
  key?: string;
}

/**
 * A word's letters as the route reads them: accents off, split at
 * anything outside A–Z (`Z-OL` is Z and OL), in capitals, and cut into
 * pieces of `MAX_LETTERS`. A word with no letter gives none.
 */
export function letterWords(typed: string): string[] {
  const out: string[] = [];
  for (const piece of deaccent(typed).split(/[^A-Za-z]+/))
    for (let at = 0; at < piece.length; at += MAX_LETTERS)
      out.push(piece.slice(at, at + MAX_LETTERS).toUpperCase());
  return out;
}

/** The pause typed between two Enochian words, if any. */
const pauseIn = (between: string): Pause | undefined =>
  /[.!?\n]/.test(between) ? "." : /[,;:]/.test(between) ? "," : undefined;

const MARK: Record<Pause | " ", Mark> = { ".": ". ", ",": ", ", " ": " " };
/** The stronger of two pauses: a full stop over a comma over a space. */
const stronger = (a: Pause | " ", b: Pause | " " | undefined) =>
  b === "." || (b === "," && a === " ") ? b : a;

/** Builds a run word by word, each with the pause before it. */
function runBuilder(cap: number) {
  const run: Run = { words: [], marks: [] };
  let pause: Pause | " " = " ";
  let cut = false;
  return {
    run,
    /** A pause the text has here; kept until the next word. */
    pause(one: Pause | undefined) {
      pause = stronger(pause, one);
    },
    /** A typed word's letters, each a word of the run. */
    add(typed: string) {
      for (const word of letterWords(typed)) {
        if (run.words.length === cap) {
          cut = true;
          return;
        }
        if (run.words.length) run.marks.push(MARK[pause]);
        run.words.push(word);
        pause = " ";
      }
    },
    get cut() {
      return cut;
    },
  };
}

/** A tile, with the pause the text has before it, if any (`pausedTiles`). */
export interface PausedTile {
  token: EnochianToken;
  pause?: Pause;
}

/**
 * English into Enochian's tiles in order, each with the text's own pause
 * before it, taken at the edge of what has been said: a tile that starts
 * at or past every word before it takes the pause after the last of
 * them, and one moved back by a note (a possessive) takes none, so no
 * comma comes from inside a reordered group. Shared by the speaker and
 * the output box, so what is shown and what is heard pause alike.
 */
export function pausedTiles(result: ToEnochian): PausedTile[] {
  const after = new Map<number, Pause>();
  for (const token of result.tokens)
    if (token.pause) after.set(token.span[1], token.pause);
  let reached = 0;
  return result.tokens.map((token) => {
    const [from, to] = token.span;
    const pause = from >= reached ? after.get(reached) : undefined;
    reached = Math.max(reached, to);
    return pause ? { token, pause } : { token };
  });
}

/** What a gap shows in the output box's script line. */
export const GAP_SHOWN = "…";

/**
 * Old elisions written with a leading apostrophe, as the tokenizer's
 * `ELISION` (`tokens.ts`, whose bytes the reading store pins): there the
 * apostrophe is the word's, not a quote opening.
 */
const ELISION =
  /^'(?:tis|twas|twere|twill|twould|em|gainst|neath|tween|twixt|mid|midst|round|til|cause)$/i;

/**
 * A gap's word as the Latin line quotes it: the English the tokenizer
 * kept (accents off, "’" as "'", a contraction's expanded piece), less a
 * quote mark the reader typed around it, so it is not quoted twice
 * (`'master'` and `‘master’` are both `master`). A possessive's "s'"
 * keeps its apostrophe, as does an elision's ("'neath").
 */
export function gapWord(token: GapToken): string {
  let word = token.english;
  if (!ELISION.test(word.replace(/['’]+$/, "")))
    word = word.replace(/^['‘]+/, "");
  if (!token.possessive) word = word.replace(/['’]+$/, "");
  return word || token.english;
}

/**
 * A gap in the output box's Latin line and its copy (plan 117, §1): the
 * reader's word (`gapWord`) in quotes, so the line reads whole.
 */
export const quotedGap = (english: string) => `‘${english}’`;

/** How a line shows a gap: quoted, as "…", or left out. */
type GapAs = "quoted" | "dots" | "out";

/**
 * A piece of a shown line: the pause mark before it (none for the first)
 * and its word, a form's spelling or a gap as the line shows it.
 */
export interface LinePart {
  mark: string;
  word: string;
  /** A gap: a word with no form. */
  gap?: true;
}

/**
 * English into Enochian as the output box shows it in Latin letters and
 * copies it: each form tile's spelling in order, joined by the pauses the
 * speaker sends (`pausedTiles`), a gap as its English in quotes
 * (`quotedGap`) and a chip left out. Empty when there is no form or gap.
 */
export function shownLatin(result: ToEnochian): string {
  return lineText(latinParts(result));
}

/**
 * `shownLatin` in pieces, so the box can tell a screen reader which words
 * are gaps; joined (`lineText`) it is the line.
 */
export function latinParts(result: ToEnochian): LinePart[] {
  return lineParts(result, "quoted");
}

/** A line's pieces joined, as shown and copied. */
export const lineText = (parts: readonly LinePart[]) =>
  parts.map((part) => part.mark + part.word).join("");

/**
 * The same line for the box's script, which can't draw English: each gap
 * shown as `GAP_SHOWN`, and a full stop right after one as a space, as
 * "…" already ends one.
 */
export function shownScript(result: ToEnochian): string {
  return lineText(lineParts(result, "dots"));
}

/**
 * English into Enochian as the swap moves it into the box: as
 * `shownLatin`, but with each gap left out, its pause kept for the next
 * form, so the box holds only Enochian to read the other way.
 */
export function movedLatin(result: ToEnochian): string {
  return lineText(lineParts(result, "out"));
}

function lineParts(result: ToEnochian, gaps: GapAs): LinePart[] {
  const out: LinePart[] = [];
  let pause: Pause | " " = " ";
  let afterDots = false;
  for (const { token, pause: before } of pausedTiles(result)) {
    pause = stronger(pause, before);
    if (token.kind === "chip" || (token.kind === "gap" && gaps === "out"))
      continue;
    const word =
      token.kind === "form"
        ? token.form
        : gaps === "quoted"
          ? quotedGap(gapWord(token))
          : GAP_SHOWN;
    const mark = !out.length
      ? ""
      : afterDots && pause === "."
        ? MARK[" "]
        : MARK[pause];
    out.push(token.kind === "gap" ? { mark, word, gap: true } : { mark, word });
    pause = " ";
    afterDots = token.kind === "gap" && gaps === "dots";
  }
  return out;
}

/**
 * English into Enochian (§2): each form tile's shown spelling, in the
 * tiles' order; a chip is silent and a gap is a comma, the text's own
 * pauses as `pausedTiles` takes them.
 */
function fromTiles(result: ToEnochian, cap: number) {
  const builder = runBuilder(cap);
  for (const { token, pause } of pausedTiles(result)) {
    builder.pause(pause);
    if (token.kind === "gap") builder.pause(",");
    else if (token.kind === "form") builder.add(token.form);
  }
  const forms = result.tokens.filter((token) => token.kind === "form");
  return {
    builder,
    keys: forms.length === 1 ? forms[0].entries : [],
  };
}

/**
 * Enochian into English (§2): the reader's own words as typed, each
 * pause the text has between two of them a full stop (`.`, `!`, `?`, a
 * line break) or a comma (`,`, `;`, `:`).
 */
function fromText(result: ToEnglish, text: string, cap: number) {
  const builder = runBuilder(cap);
  const pieces = deaccent(text).split(/([A-Za-z]+)/);
  for (let at = 0; at < pieces.length; at++)
    if (at % 2) builder.add(pieces[at]);
    else builder.pause(pauseIn(pieces[at]));
  return {
    builder,
    keys: result.tokens.flatMap((token) =>
      token.readings.flatMap((reading) =>
        reading.words.flatMap((word) => word.entries),
      ),
    ),
  };
}

/**
 * The run a result is heard as, at most `cap` words, or `undefined` when
 * it has no word of A–Z to say. `text` is what the lookup read, which
 * Enochian into English takes its words and pauses from.
 */
export function spokenRun(
  result: ToEnochian | ToEnglish,
  text: string,
  cap = MAX_WORDS,
): Spoken | undefined {
  const { builder, keys } =
    result.input === "english"
      ? fromTiles(result, cap)
      : fromText(result, text, cap);
  const { run } = builder;
  if (!run.words.length) return undefined;
  const [only] = run.words;
  const key =
    run.words.length === 1
      ? keys.find((one) => one.toUpperCase() === only)
      : undefined;
  return {
    run,
    text: runText(run),
    words: run.words.length,
    cut: builder.cut,
    units: speakUnits(run.words.length),
    ...(key ? { key } : {}),
  };
}
