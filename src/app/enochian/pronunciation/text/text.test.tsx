import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ruleHref } from "../links";
import { pronounce } from "../pronounce";
import { RESPELLING } from "../respell";
import { RULES } from "../rules";
import DeeText from "./DeeText";
import GoldenDawnText from "./GoldenDawnText";
import OverviewText from "./OverviewText";
import { EX_STYLES } from "./parts";

const PAGES = {
  "/enochian/pronunciation": OverviewText,
  "/enochian/pronunciation/golden-dawn": GoldenDawnText,
  "/enochian/pronunciation/dee": DeeText,
};
const html = Object.fromEntries(
  Object.entries(PAGES).map(([path, Text]) => [path, renderToString(<Text />)]),
);
const all = (source: string, pattern: RegExp) =>
  [...source.matchAll(pattern)].map((match) => match.slice(1));

describe("the pronunciation pages", () => {
  it("give every rule one section, on its page, under its id (D3)", () => {
    const sections = Object.entries(html).flatMap(([path, page]) =>
      all(page, /<section id="([^"]+)" data-rule/g).map(([id]) => [id, path]),
    );
    expect(sections.map(([id]) => id).sort()).toEqual(
      Object.keys(RULES).sort(),
    );
    for (const [id, path] of sections)
      expect(ruleHref(id as keyof typeof RULES).split("#")[0], id).toBe(path);
  });

  it("write each example as the engine reads it (M2)", () => {
    for (const file of ["OverviewText", "GoldenDawnText", "DeeText"]) {
      const source = readFileSync(join(__dirname, `${file}.tsx`), "utf8");
      const examples = all(
        source,
        /<Ex (regardie|crowley|dee|early)>\s*([A-Za-z]+)\s+([^<{\s]+)\s*<\/Ex>/g,
      );
      // Every example literal, so search reads it.
      expect(examples.length, file).toBe(source.split("<Ex ").length - 1);
      for (const [style, word, text] of examples) {
        const reading = pronounce(word, EX_STYLES[style as "dee"]);
        expect(text, `${word} ${style}`).toBe(reading?.respelling);
      }
    }
  });

  it("key every sound the respelling spells", () => {
    const keyed = all(html["/enochian/pronunciation"], /data-ipa="([^"]+)"/g);
    expect(keyed.flatMap(([ipa]) => ipa.split(" ")).sort()).toEqual(
      Object.keys(RESPELLING).sort(),
    );
  });

  it("link only anchors that exist", () => {
    for (const [path, page] of Object.entries(html)) {
      const ids = new Set(all(page, /\sid="([^"]+)"/g).flat());
      for (const [href] of all(page, /href="#([^"]+)"/g))
        expect(ids.has(href), `${path}#${href}`).toBe(true);
    }
  });
});
