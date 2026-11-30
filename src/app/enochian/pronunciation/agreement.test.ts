import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FIGURES, type Figure } from "./agreement";
import sets from "./data/figureWords.json";
import crowley from "./golden/gd-crowley.json";
import regardie from "./golden/gd-regardie.json";
import { pronounce } from "./pronounce";

const wordsOf = (set: string) => [
  ...new Set(
    set.split("+").flatMap((name) => (sets as Record<string, string[]>)[name]),
  ),
];
const GOLDEN: Record<string, Record<string, string>> = {
  "gd-regardie": regardie,
  "gd-crowley": crowley,
};

/** The figure's words read in its styles, one sorted "word\tstyle\tipa" line each, hashed. */
function hash({ set, styles }: NonNullable<Figure["words"]>): string {
  const lines = wordsOf(set).flatMap((word) =>
    styles.map((style) => `${word}\t${style}\t${pronounce(word, style)?.ipa}`),
  );
  return createHash("sha256").update(lines.sort().join("\n")).digest("hex");
}

describe("the published figures", () => {
  it.each(Object.entries(FIGURES) as [string, Figure][])(
    "%s rests on the readings it was measured on",
    (_, figure) => {
      expect(figure.value).toBeTruthy();
      expect(figure.date).toMatch(/^2026-\d\d-\d\d$/);
      expect(
        Boolean(figure.words) ||
          Boolean(figure.unhashed) ||
          Boolean(figure.dee),
      ).toBe(true);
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
