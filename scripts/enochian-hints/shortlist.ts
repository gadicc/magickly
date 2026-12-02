/**
 * Shortlists for the translator's gaps (plan 117, §1 and §2): a hint
 * word's glosses nearest in meaning, best first, at most `LIST_SIZE`,
 * each with a z-score (as `bestGloss` scores the best) at or above a
 * cut-off. No table is written yet: `shortlist report` measures each
 * cut-off on plan 077's task 3 against a hand reading (`task3-right.tsv`).
 */
import type { HintGloss } from "./glosses.ts";
import { servedBytes } from "./table.ts";

export const LIST_SIZE = 8;
/** The cut-offs the report compares, lowest first. */
export const REPORT_CUTOFFS: readonly number[] = [3, 3.5, 4, 4.5, 5];

/** A gloss on a shortlist, by index, with its z for the word. */
export type Listed = { gloss: number; z: number };
/** A word and its list at the lowest cut-off. */
export type WordList = { word: string; list: readonly Listed[] };

/**
 * A unit query's list from `matrix` (unit gloss vectors end to end): each
 * gloss's cosine less the mean of all, over their standard deviation;
 * those at or above `cutoff` and not `skipped`, best first.
 */
export function shortlist(
  query: Float32Array,
  matrix: Float32Array,
  dimensions: number,
  cutoff: number,
  skipped: (gloss: number) => boolean = () => false,
): Listed[] {
  const dots = new Float64Array(matrix.length / dimensions);
  for (let row = 0; row < dots.length; row++)
    for (let i = 0; i < dimensions; i++)
      dots[row] += query[i] * matrix[row * dimensions + i];
  const mean = dots.reduce((a, b) => a + b, 0) / dots.length;
  const variance = dots.reduce((a, b) => a + b * b, 0) / dots.length;
  const sd = Math.sqrt(Math.max(0, variance - mean * mean)) || 1;
  return [...dots]
    .map((dot, gloss) => ({ gloss, z: (dot - mean) / sd }))
    .filter((one) => one.z >= cutoff && !skipped(one.gloss))
    .sort((a, b) => b.z - a.z || a.gloss - b.gloss)
    .slice(0, LIST_SIZE);
}

/** A list at a higher cut-off: the top 8's head, so still the top 8. */
const listAt = (list: readonly Listed[], cutoff: number) =>
  list.filter((one) => one.z >= cutoff);

/**
 * Words `isContent` passes that are grammar all the same (question
 * words, quantifiers, conjunctions and adverbs of that kind): the report
 * counts their gaps apart, since §2 gives a grammar word no shortlist.
 */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  "who",
  "whoever",
  "whom",
  "whose",
  "what",
  "whatever",
  "which",
  "when",
  "whenever",
  "where",
  "wherever",
  "why",
  "how",
  "so",
  "since",
  "some",
  "every",
  "much",
  "many",
  "more",
  "now",
  "still",
  "off",
]);

/** A line of `task3-right.tsv`, split, less a `\r` and trailing blanks. */
const fields = (line: string) => line.replace(/\s+$/, "").split("\t");

/**
 * `task3-right.tsv` (`#` lines its header): a word, a headword and a
 * verdict (right, loose or wrong) a line, keyed "word headword", then
 * what the verdict was made against: the z-scores and glosses
 * (`handColumns`), or neither.
 */
export function readHandReading(text: string): Map<string, string> {
  const reading = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [word, form, verdict, ...rest] = fields(line);
    if (
      !/^(right|loose|wrong)$/.test(verdict ?? "") ||
      (rest.length !== 0 && rest.length !== 2) ||
      (rest.length === 2 && !/^\d+\.\d\d( \| \d+\.\d\d)*$/.test(rest[0]))
    )
      throw new Error(
        `Not a word, headword and verdict (with its z and gloss): ${line}`,
      );
    if (reading.has(`${word} ${form}`)) throw new Error(`Twice: ${line}`);
    reading.set(`${word} ${form}`, verdict);
  }
  return reading;
}

/**
 * The hand reading with its last two columns written from the lists:
 * for a word and headword, each of the word's listed glosses with that
 * headword first (or, failing one, among its forms), best first, its z
 * to two places and its gloss as shown, each joined by " | ". Verdicts,
 * order and the header are kept; a pair on no list stops it.
 */
export function handColumns(
  text: string,
  listOf: (word: string) => readonly Listed[],
  glosses: readonly HintGloss[],
): string {
  return text
    .split("\n")
    .map((line) => {
      if (!line.trim() || line.startsWith("#")) return line;
      const [word, form, verdict] = fields(line);
      const list = listOf(word);
      let on = list.filter((one) => glosses[one.gloss].forms[0] === form);
      if (!on.length)
        on = list.filter((one) => glosses[one.gloss].forms.includes(form));
      if (!on.length) throw new Error(`Not on ${word}'s list: ${form}`);
      const shown = on.map((one) => glosses[one.gloss].shown);
      if (shown.some((one) => one.includes("|") || one.includes("\t")))
        throw new Error(`A gloss with "|" or a tab: ${shown.join(", ")}`);
      const z = on.map((one) => one.z.toFixed(2)).join(" | ");
      return [word, form, verdict, z, shown.join(" | ")].join("\t");
    })
    .join("\n");
}

/** A listed gloss's verdicts for a word, one per form judged. */
export const verdicts = (
  reading: ReadonlyMap<string, string>,
  word: string,
  gloss: HintGloss,
) => gloss.forms.map((form) => reading.get(`${word} ${form}`));

/**
 * Per cut-off: the gaps with a list, those keeping a gloss with a form
 * judged right (and right or loose) for the word, and the mean length.
 */
export function cutRows(
  gaps: readonly WordList[],
  glosses: readonly HintGloss[],
  reading: ReadonlyMap<string, string>,
  cutoffs = REPORT_CUTOFFS,
) {
  const keeps = (gap: WordList, ok: readonly string[]) =>
    gap.list.some((one) =>
      verdicts(reading, gap.word, glosses[one.gloss]).some(
        (verdict) => verdict && ok.includes(verdict),
      ),
    );
  return cutoffs.map((cutoff) => {
    const lists = gaps
      .map((gap) => ({ ...gap, list: listAt(gap.list, cutoff) }))
      .filter((gap) => gap.list.length);
    return {
      cutoff,
      listed: lists.length,
      right: lists.filter((gap) => keeps(gap, ["right"])).length,
      near: lists.filter((gap) => keeps(gap, ["right", "loose"])).length,
      meanLength:
        lists.reduce((n, gap) => n + gap.list.length, 0) / (lists.length || 1),
    };
  });
}

/**
 * The whole table at a cut-off as the hints' route would serve it
 * (`servedBytes`): each gloss once, as shown with its forms, and each
 * word with a list, its glosses by number.
 */
export function tableAt(
  lists: readonly WordList[],
  glosses: readonly HintGloss[],
  cutoff: number,
) {
  const used = new Map<number, number>();
  const words: Record<string, number[]> = {};
  for (const { word, list } of lists) {
    const kept = listAt(list, cutoff);
    for (const { gloss } of kept)
      if (!used.has(gloss)) used.set(gloss, used.size);
    if (kept.length)
      words[word] = kept.map(({ gloss }) => used.get(gloss) ?? 0);
  }
  const rows = [...used.keys()].map((at) => [
    glosses[at].shown,
    glosses[at].forms,
  ]);
  return { words: Object.keys(words).length, ...servedBytes({ rows, words }) };
}
