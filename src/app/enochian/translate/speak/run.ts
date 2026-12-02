/**
 * What the translator's speaker sends and gets back (plan 116, §3 to §5):
 * shared by the page, which makes a run (`spoken.ts`), and the route,
 * which reads it (`parseRun`) and answers with a sound or a refusal. Pure,
 * so both sides and their tests import it.
 */
import type { AllowanceScope } from "../reading/allowance.ts";

/** The most words a press voices (§5, answer E). */
export const MAX_WORDS = 200;
/** The most letters a word may have: longer ones are cut by the page (§2). */
export const MAX_LETTERS = 24;
/** The most words rendered in one call; longer runs go in parts (§5). */
export const PART_WORDS = 60;
/** One unit, plus one for every this many words (§4, Q1). */
export const WORDS_PER_UNIT = 25;
/**
 * The most characters a unit sends the voice (§4): about $0.09 at
 * $0.00004 a character, whatever the words. Real text, about 50
 * characters a word, never reaches it.
 */
export const CHARS_PER_UNIT = 2_250;
/**
 * The largest body the route reads, in bytes (§3): a legal run is up to
 * 5,198 characters (200 words of 24 letters and their marks), plus JSON.
 */
export const MAX_BODY_BYTES = 8 * 1024;

/** What goes between two words: a pause the text has (§2). */
export const MARKS = [" ", ", ", ". "] as const;
export type Mark = (typeof MARKS)[number];

/** A run's words (A–Z, upper case) and the mark after each but the last. */
export interface Run {
  words: string[];
  marks: Mark[];
}

/** The units a run of `words` words uses (§4): 1 + 1 per 25. */
export function speakUnits(words: number): number {
  return 1 + Math.floor(words / WORDS_PER_UNIT);
}

/**
 * The units a run uses once the route knows the characters it sends the
 * voice (§4): `speakUnits`, or one per `CHARS_PER_UNIT` when that is more,
 * so a run of unusual words can't buy more voicing a unit.
 */
export function chargedUnits(words: number, chars: number): number {
  return Math.max(speakUnits(words), Math.ceil(chars / CHARS_PER_UNIT));
}

/** The text a run is sent as: its words joined by their marks. */
export function runText(run: Run): string {
  let text = run.words[0] ?? "";
  for (let i = 1; i < run.words.length; i++)
    text += run.marks[i - 1] + run.words[i];
  return text;
}

const WORD = new RegExp(`^[A-Za-z]{1,${MAX_LETTERS}}$`);

/**
 * Reads a run's text as the route takes it (§3): words of A–Z (either
 * case, at most `MAX_LETTERS`), joined by exactly one mark, at most
 * `MAX_WORDS`. Anything else (IPA, SSML, other marks, spaces at the ends)
 * is `undefined`.
 */
export function parseRun(text: string): Run | undefined {
  if (typeof text !== "string" || text.length === 0) return undefined;
  const words: string[] = [];
  const marks: Mark[] = [];
  const pieces = text.split(/(, |\. | )/);
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (i % 2 === 1) {
      marks.push(piece as Mark);
      continue;
    }
    if (!WORD.test(piece)) return undefined;
    words.push(piece.toUpperCase());
    if (words.length > MAX_WORDS) return undefined;
  }
  return { words, marks };
}

/** The request's JSON body. */
export interface SpeakBody {
  /** A voice's id (`VOICES`). */
  voice: string;
  /** A style's name (the dictionary's four). */
  style: string;
  /** The run (`runText`). */
  text: string;
}

/** The route's path. */
export const SPEAK_PATH = "/api/enochian/speak";

/** The header naming the units a sound used. */
export const UNITS_HEADER = "X-Speak-Units";

/**
 * Why the route answered without a sound: the JSON body of every answer
 * but a 200, each a state the page words (§7).
 */
export type SpeakRefusal =
  /** 403: not from this site's own pages. */
  | { state: "forbidden" }
  /** 400: not a JSON body of a known voice, style and a run. */
  | { state: "invalid" }
  /** 503: hearing is turned off by hand (§4's switch). */
  | { state: "off" }
  /** 503: the site's day of voicing is used up, until `resetAt` (§4). */
  | { state: "ceiling"; resetAt: string }
  /** 429: too little of the reader's allowance is left (§4). */
  | {
      state: "allowance";
      scope: AllowanceScope;
      /** Units the run needs. */
      units: number;
      /** Units left today. */
      left: number;
      limit: number;
      resetAt: string;
    }
  /** 503: nothing was generated, and nothing is counted: try later (§3). */
  | { state: "unavailable" }
  /** 502: the voice failed after it may have cost; it stays counted (§3). */
  | { state: "failed"; units: number };

/** The HTTP status of each refusal. */
export const REFUSAL_STATUS: Record<SpeakRefusal["state"], number> = {
  forbidden: 403,
  invalid: 400,
  off: 503,
  ceiling: 503,
  allowance: 429,
  unavailable: 503,
  failed: 502,
};
