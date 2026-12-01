"use client";
import { DARK_SELECTOR } from "@/colorScheme";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  DIFF_CATEGORIES,
  type DiffCategory,
  type PageDifferences,
} from "./differences";

/**
 * Each category in one place: its legend label, the line style that marks
 * it, and the plain sentence the word's popup gives (`{printed}`, the
 * damaged print as printed, without our notes).
 */
export const CATEGORY: Record<
  DiffCategory,
  { label: string; line: string; popup: string }
> = {
  crowley: {
    label: /*i18n*/ "Crowley's form: Casaubon's print lost the word",
    line: "double",
    popup:
      /*i18n*/ "Crowley's form, from The Equinox: not in Casaubon's print.",
  },
  damaged: {
    label: /*i18n*/ "Damaged or misprinted in Casaubon",
    line: "wavy",
    popup:
      /*i18n*/ "Damaged or misprinted in Casaubon's print, which reads “{printed}”.",
  },
  uncertain: {
    label: /*i18n*/ "Uncertain reading",
    line: "dotted",
    popup: /*i18n*/ "Uncertain reading.",
  },
  absent: {
    label: /*i18n*/ "Left out by the Golden Dawn",
    line: "dashed",
    popup: /*i18n*/ "Left out by the Golden Dawn.",
  },
};

/** A category's legend item, which a marked word names (`aria-describedby`). */
export const legendId = (category: DiffCategory) => `key-diff-${category}`;

/**
 * The marks (D5): each category its own line style as well as its colour,
 * so colour is never the only sign, set as tokens for light and dark; a
 * 2 px line (3 px for the double) 4 px below the word. With the
 * differences on, a category's line replaces the uncertain word's dotted
 * one, and Crowley's form keeps its italics.
 */
export const DIFF_SX = {
  "--key-diff-crowley": "#7b1fa2",
  "--key-diff-damaged": "#c62828",
  "--key-diff-uncertain": "#b45309",
  "--key-diff-absent": "#1565c0",
  [DARK_SELECTOR]: {
    "--key-diff-crowley": "#ce93d8",
    "--key-diff-damaged": "#f87171",
    "--key-diff-uncertain": "#fbbf24",
    "--key-diff-absent": "#64b5f6",
  },
  ...Object.fromEntries(
    DIFF_CATEGORIES.map((category) => [
      `&.key-differences .key-word[data-diff="${category}"], & .key-diff-sample[data-diff="${category}"]`,
      {
        textDecorationLine: "underline",
        textDecorationStyle: CATEGORY[category].line,
        textDecorationColor: `var(--key-diff-${category})`,
        textDecorationThickness: category === "crowley" ? "3px" : "2px",
        textUnderlineOffset: "4px",
        textDecorationSkipInk: "none",
      },
    ]),
  ),
  // Room under a marked word for its line, above its respelling.
  "&.key-differences .key-said": { paddingBlockStart: "7px" },
  "& .key-legend": { fontSize: 14, paddingBlock: 1.5 },
  "& .key-legend p": { m: 0, mb: 1, color: "text.secondary" },
  "& .key-legend ul": {
    listStyle: "none",
    m: 0,
    p: 0,
    display: "grid",
    gap: 0.75,
  },
  "& .key-legend li": {
    display: "grid",
    gridTemplateColumns: "3.2em minmax(0, 1fr) auto",
    columnGap: 1,
    alignItems: "baseline",
  },
  "& .key-diff-sample": { fontWeight: 500 },
  "& .key-diff-count": {
    color: "text.secondary",
    fontVariantNumeric: "tabular-nums",
  },
} as const;

/**
 * The legend for the Key shown (D5): each category with its line and how
 * many of the Key's rows have it, a row counted in each of its
 * categories; a category the Key lacks is left out.
 */
export default function KeyLegend({
  differences,
  rows,
}: {
  differences: PageDifferences;
  /** How many rows the Key has. */
  rows: number;
}) {
  const { t } = useUiLanguage();
  const all = Object.values(differences);
  const counts = DIFF_CATEGORIES.map(
    (category) =>
      [
        category,
        all.filter((row) => row.of.includes(category)).length,
      ] as const,
  ).filter(([, count]) => count);
  return (
    <aside className="key-legend" aria-label={t(/*i18n*/ "Differences")}>
      <p>
        {t(
          /*i18n*/ "{marked} of {rows} words: the witnesses differ. Press a word for its readings.",
          { marked: all.length, rows },
        )}
      </p>
      <ul>
        {counts.map(([category, count]) => (
          <li key={category}>
            <span className="key-diff-sample" data-diff={category} aria-hidden>
              ABC
            </span>
            <span id={legendId(category)}>{t(CATEGORY[category].label)}</span>
            <span className="key-diff-count">{count}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
