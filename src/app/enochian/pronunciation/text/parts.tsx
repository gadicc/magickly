import dictionary from "magick-data/enochian/dictionary";
import type { ReactNode } from "react";
import { H2, H3 } from "@/app/PageText";
import Cite from "@/sources/Cite";
import type { WorkId } from "@/sources/works";
import Link from "@/ui/Link";
import { FIGURES, type FigureId } from "../agreement";
import { pronounce } from "../pronounce";
import { type Evidence, RULES, type RuleId, type StyleId } from "../rules";
import css from "./text.module.css";

/**
 * The pronunciation pages' parts (plan 110, D3): server components only,
 * so the prose the pages pass them as children is what search reads.
 */

/**
 * A page's text: its heading, its contents (a rail beside the column from
 * 1,200 px, above it on a phone), then the column. Each rendered once and
 * placed by the grid.
 */
export function Layout(props: {
  id: string;
  title: string;
  /** Each part's heading id and its name in the contents. */
  contents: readonly (readonly [id: string, name: string])[];
  children: ReactNode;
}) {
  const { id, title, contents, children } = props;
  return (
    <section className={css.layout} aria-labelledby={id}>
      <div className={css.head}>
        <H2 id={id}>{title}</H2>
      </div>
      <nav className={css.toc} aria-label="Contents">
        <ol>
          {contents.map(([at, name]) => (
            <li key={at}>
              <a href={`#${at}`}>{name}</a>
            </li>
          ))}
        </ol>
      </nav>
      <div className={css.text}>{children}</div>
    </section>
  );
}

/** The styles an example may name, as its one attribute. */
export const EX_STYLES = {
  regardie: "gd-regardie",
  crowley: "gd-crowley",
  dee: "dee-modern",
  early: "dee-1580s",
} as const satisfies Record<string, StyleId>;

/**
 * A word's reading in a style, linked to its entry where the dictionary
 * has one: `<Ex early="TELOCH">tay-LOTCH</Ex>`. The respelling is written
 * out as the children, so that search indexes it, and a test holds it to
 * the engine's. One attribute, so that the formatter keeps it on a line.
 */
export function Ex({
  children,
  ...one
}: Partial<Record<keyof typeof EX_STYLES, string>> & { children: string }) {
  const [key, word = ""] = Object.entries(one)[0] ?? [];
  const style = EX_STYLES[key as keyof typeof EX_STYLES];
  const say = style === "gd-regardie" ? "" : `&say=${style}`;
  return (
    <span className={css.example}>
      {word in dictionary ? (
        <Link href={`/enochian/dictionary?w=${word}${say}`}>{word}</Link>
      ) : (
        word
      )}{" "}
      <b>{children}</b>{" "}
      <span className={css.ipa}>/{pronounce(word, style)?.ipa}/</span>
    </span>
  );
}

const WORK_NAMES: Partial<Record<WorkId, string>> = {
  casaubon1659: "Casaubon 1659",
  equinox1912no8: "The Equinox I(8)",
  jespersen1907: "Hart, in Jespersen 1907",
  plessow1906: "Bullokar, in Plessow 1906",
  regardie1940: "Regardie, The Golden Dawn, vol. 4",
};

/** A page of a work, cited by its scan. */
export function Page(at: { work: WorkId; page: number; leaf: number }) {
  return (
    <Cite work={at.work} leaf={at.leaf} plain rel="noreferrer">
      {`${WORK_NAMES[at.work] ?? at.work}, p. ${at.page}`}
    </Cite>
  );
}

const evidenceOf = (one: Evidence) =>
  one === "convention" ? (
    "our own convention, which no source gives"
  ) : "figure" in one ? (
    <a href={`#figure-${one.figure}`}>{FIGURES[one.figure].value}</a>
  ) : (
    <Page {...one} />
  );

/**
 * One rule (anchored by its id, which the entries' derivations link): its
 * name and evidence from `rules.ts`, so page and data cannot disagree, and
 * the page's words and examples between.
 */
export function Rule({ id, children }: { id: RuleId; children: ReactNode }) {
  return (
    <section id={id} data-rule className={css.rule}>
      <H3>{RULES[id].name}</H3>
      <p>{children}</p>
      <p className={css.evidence}>
        Evidence:{" "}
        {RULES[id].evidence.map((one, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the rule's own order
          <span key={i}>
            {i ? "; " : ""}
            {evidenceOf(one)}
          </span>
        ))}
        .
      </p>
    </section>
  );
}

/** The page's figures, each with how and when it was measured. */
export function Figures({ ids }: { ids: readonly FigureId[] }) {
  return (
    <ul className={css.figures}>
      {ids.map((id) => {
        const figure = FIGURES[id];
        const changed = "words" in figure ? figure.words.changed : [];
        return (
          <li key={id} id={`figure-${id}`}>
            {figure.value}.{" "}
            <span className={css.evidence}>
              {figure.method}; {figure.date}.
              {changed.length > 0 &&
                ` Measured before the rules changed their reading of ${changed.join(", ")}, so to be measured again.`}
              {"unhashed" in figure && ` Not rebuilt here: ${figure.unhashed}.`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A table that scrolls inside its own box on a narrow screen. */
export function Table({ children }: { children: ReactNode }) {
  return (
    <div className={css.table}>
      <table>{children}</table>
    </div>
  );
}
