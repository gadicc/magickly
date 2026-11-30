import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIGURES, type Figure } from "./agreement";
import sets from "./data/figureWords.json";
import crowley from "./golden/gd-crowley.json";
import regardie from "./golden/gd-regardie.json";
import { pronounce, type Step } from "./pronounce";
import { GD } from "./rules";

const wordsOf = (set: string) => [
  ...new Set(
    set.split("+").flatMap((name) => (sets as Record<string, string[]>)[name]),
  ),
];
const GOLDEN: Record<string, Record<string, string>> = {
  "gd-regardie": regardie,
  "gd-crowley": crowley,
};

/** A trace's steps as the scripts read them: kind, place, rule and sound. */
const steps = (trace: readonly Step[] = []) =>
  trace
    .map((step) =>
      [
        step.kind,
        "at" in step ? step.at : "",
        step.rule,
        "sound" in step ? step.sound : "",
      ].join(":"),
    )
    .join(" ");

/**
 * The figure's words read in its styles, one sorted "word\tstyle\tipa"
 * line each (with the trace's steps after a tab when it `covers` them),
 * then the GD tables as JSON when it covers those, hashed.
 */
function hash({ set, styles, covers = [] }: NonNullable<Figure["words"]>) {
  const lines = wordsOf(set).flatMap((word) =>
    styles.map((style) => {
      const reading = pronounce(word, style);
      const line = `${word}\t${style}\t${reading?.ipa}`;
      return covers.includes("trace")
        ? `${line}\t${steps(reading?.trace)}`
        : line;
    }),
  );
  const tables = covers.includes("gd-tables")
    ? [
        `gd-tables\t${JSON.stringify({ gdConsonants: GD.consonants, gdHebrew: GD.hebrew })}`,
      ]
    : [];
  return createHash("sha256")
    .update([...lines.sort(), ...tables].join("\n"))
    .digest("hex");
}

const RESULTS = new URL(
  "../../../../scripts/enochian-pronunciation/results/",
  import.meta.url,
);

/** The value at a dotted path of a results file ("readers.regardie.final.d.voiced"). */
const at = (data: unknown, path: string) =>
  path
    .split(".")
    .reduce<unknown>(
      (node, key) => (node as Record<string, unknown> | undefined)?.[key],
      data,
    );

describe("the published figures", () => {
  it.each(Object.entries(FIGURES) as [string, Figure][])(
    "%s rests on the readings it was measured on",
    (id, figure) => {
      // The scripts' figures quote their results, so the two cannot drift.
      if (id.startsWith("gd.")) expect(figure.results).toBeTruthy();
      expect(figure.value).toBeTruthy();
      expect(figure.date).toMatch(/^2026-\d\d-\d\d$/);
      expect(
        Boolean(figure.words) ||
          Boolean(figure.unhashed) ||
          Boolean(figure.dee),
      ).toBe(true);
      if (figure.results) {
        const data = JSON.parse(
          readFileSync(new URL(figure.results.file, RESULTS), "utf8"),
        );
        for (const [quote, ...paths] of figure.results.quotes) {
          expect(figure.value).toContain(quote);
          const numbers = (quote.match(/\d+/g) ?? []).map(Number);
          expect(numbers, quote).toEqual(paths.map((path) => at(data, path)));
        }
      }
      if (!figure.words) return;
      expect(hash(figure.words)).toBe(figure.words.sha256);
      const { set, styles, measuredOn, changed } = figure.words;
      // Measured by the scripts on the engine's readings, which the hash
      // pins: nothing has changed since.
      if (measuredOn === "engine") return expect(changed).toEqual([]);
      const now = wordsOf(set).filter((word) =>
        styles.some(
          (style) => pronounce(word, style)?.ipa !== GOLDEN[style][word],
        ),
      );
      expect(now.sort()).toEqual([...changed]);
    },
  );
});
