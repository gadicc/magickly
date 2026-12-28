/** What the ask command knows about the books beyond searching them: which page follows which, and their names. */
import { researchBookSummary } from "../../../src/chat-research/AnswerView";
import {
  inspectPreparedResearchEvidence,
  inspectResearchCatalogUnit,
  prepareResearchEvidence,
  type ResearchCatalog,
  researchCatalogUnitIds,
  ungrantedResearchCatalogPolicy,
} from "../../../src/chat-research/answerProvenance";
import {
  createResearchDenseSearch,
  type ResearchQueryEmbedder,
} from "../../../src/chat-research/dense";
import { createUuidV7 } from "../../../src/lib/ids";

const MISMATCH = "The dataset and the books do not match";
/** Vector search that pays for a question's vector once, though comparing two books searches twice. */
export function librarySearch(
  catalog: ResearchCatalog,
  vectorFile: Buffer,
  embed: ResearchQueryEmbedder,
) {
  const paid = new Map<string, ReturnType<ResearchQueryEmbedder>>();
  return createResearchDenseSearch(catalog, vectorFile, (query, signal) => {
    const vector = paid.get(query) ?? embed(query, signal);
    paid.set(query, vector);
    return vector;
  });
}
/**
 * The passage just before one that starts its page, and just after one that ends its page, because an entry
 * often runs over the page. The catalog doesn't record reading order, so it comes from the dataset the
 * catalog was made from: one JSON line a passage. That must hold exactly the catalog's passages.
 */
export function pageNeighbours(dataset: string, catalog: ResearchCatalog) {
  const units = dataset
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          const { id } = JSON.parse(line) as { id: string };
          return { id, ...inspectResearchCatalogUnit(catalog, id) };
        } catch {
          // A JSON error quotes the line, which is book text.
          throw Error(MISMATCH);
        }
      }),
    place = new Map(units.map((unit, i) => [unit.id, i]));
  if (
    place.size !== units.length ||
    units.length !== researchCatalogUnitIds(catalog).length ||
    units.some(
      (unit, i) =>
        i > 0 &&
        units[i - 1].source_id === unit.source_id &&
        units[i - 1].page_start > unit.page_start,
    )
  )
    throw Error(MISMATCH);
  return (id: string): string[] => {
    const i = place.get(id)!;
    return [units[i - 1], units[i + 1]]
      .filter(
        (unit) =>
          unit?.source_id === units[i].source_id &&
          unit.page_start !== units[i].page_start,
      )
      .map((unit) => unit.id);
  };
}

export interface LibraryBook {
  readonly source_id: string;
  readonly label: string;
  readonly title: string;
  /** Of authors, editors and translators. */
  readonly surnames: readonly string[];
}
export function libraryBooks(catalog: ResearchCatalog): LibraryBook[] {
  return inspectPreparedResearchEvidence(
    prepareResearchEvidence(catalog, {
      subject: {
        kind: "user",
        user_id: createUuidV7(),
        session_id: createUuidV7(),
      },
      expires_at_ms: Date.now() + 60_000,
      question: "Which books are here?",
      outcome: "needs_source_clarification",
      inspected_source_ids: ungrantedResearchCatalogPolicy(catalog).sources.map(
        (source) => source.source_id,
      ),
      selected: [],
    }),
  ).inspected_books.map(({ binding, book }) => ({
    source_id: binding.source_id,
    label: researchBookSummary(book),
    title: book.title,
    surnames: book.contributors
      .filter(({ role }) => /^(author|editor|translator)$/.test(role))
      .map(({ name }) => name.split(" ").at(-1)!),
  }));
}
const fold = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
/** Each name is words from one book's label, in any order. Throws unless it fits exactly one book. */
export function findBooks(
  books: readonly LibraryBook[],
  names: readonly string[],
): LibraryBook[] {
  if (names.length > 2) throw Error("Name one book, or two to compare");
  const found = names.map((name) => {
    const words = fold(name).match(/[\p{L}\p{N}]+/gu) ?? [],
      fits = books.filter((book) =>
        words.every((word) => fold(book.label).includes(word)),
      );
    if (!words.length || !fits.length)
      throw Error(`No book fits “${name}”. --books lists them.`);
    if (fits.length > 1)
      throw Error(
        [
          `“${name}” fits ${fits.length} books. Add a word, such as the publisher or year:`,
          ...fits.map((book) => `  ${book.label}`),
        ].join("\n"),
      );
    return fits[0];
  });
  if (new Set(found).size !== found.length)
    throw Error("Both names fit the same book");
  return found;
}

/** Well-known names of works whose title here is another. */
const ALSO_CALLED = [
  ["Goetia", "Lesser Key"],
  ["Lemegeton", "Lesser Key"],
  ["Corpus Hermeticum", "Hermetica"],
  ["Kabbalah Unveiled", "Kabbala Denudata"],
] as const;
const SMALL = /^(?:a|an|and|for|from|in|into|of|on|or|the|to|with)$/i;
/** Words with accents and possessives removed, capitals kept. */
const wordsOf = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[’']s?(?![\p{L}\p{N}])/gu, "")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
const has = (text: readonly string[], phrase: readonly string[]) =>
  text.some((_, i) => phrase.every((word, j) => text[i + j] === word));
/** Every run of a title's words that could stand for it: two or more real words, or its only one. */
function shortTitles(title: string): string[][] {
  const words = wordsOf(title),
    real = words.filter((word) => !SMALL.test(word)).length;
  return words.flatMap((_, start) =>
    words
      .map((_, end) => words.slice(start, end + 1))
      .filter(
        (run) =>
          run.length > 0 &&
          !SMALL.test(run[0]) &&
          !SMALL.test(run.at(-1)!) &&
          run.filter((word) => !SMALL.test(word)).length >= Math.min(2, real),
      ),
  );
}
/**
 * The books a question names, one group for each author or title. Names need their capitals, unless the
 * question has none at all, since "fortune" and "alchemy" are also ordinary words. Words that also stand in
 * another work's label, such as "Golden Dawn", are a topic and name nothing. "Peterson's Lesser Key" is
 * Peterson's alone. A miss only means an ordinary search.
 */
export function mentionedBooks(
  books: readonly LibraryBook[],
  question: string,
): LibraryBook[][] {
  const lower = question === question.toLowerCase(),
    cased = (words: string[]) =>
      lower ? words.map((word) => word.toLowerCase()) : words,
    // The tarot card is not Dion Fortune.
    asked = cased(wordsOf(question.replace(/wheel of fortune/gi, " "))),
    named = (phrase: string[]) => has(asked, cased(phrase)),
    folded = (text: string) => wordsOf(text).map((word) => word.toLowerCase()),
    labels = new Map(books.map((book) => [book, folded(book.label)])),
    titles = Map.groupBy(
      books.filter(({ title }) =>
        shortTitles(title).some(
          (run) =>
            named(run) &&
            books.every(
              (other) =>
                other.title === title ||
                !has(labels.get(other)!, folded(run.join(" "))),
            ),
        ),
      ),
      ({ title }) => title,
    ),
    aliased = ALSO_CALLED.filter(([alias]) =>
      has(folded(question), folded(alias)),
    ).map(([, title]) =>
      books.filter((book) => has(wordsOf(book.title), wordsOf(title))),
    ),
    works = [...titles.values(), ...aliased],
    authors = [...new Set(books.flatMap((book) => book.surnames))]
      .filter((surname) =>
        [surname, `${surname}s`].some((name) => named(wordsOf(name))),
      )
      .map((surname) =>
        books.filter((book) => book.surnames.includes(surname)),
      ),
    both = (work: LibraryBook[], author: LibraryBook[]) =>
      work.filter((book) => author.includes(book)),
    groups = [
      ...authors.flatMap((author) => {
        const own = works
          .map((work) => both(work, author))
          .filter((shared) => shared.length);
        return own.length ? own : [author];
      }),
      ...works.filter((work) =>
        authors.every((author) => !both(work, author).length),
      ),
    ].filter((group) => group.length);
  return [
    ...new Map(
      groups.map((group) => [
        group.map((book) => book.source_id).join(" "),
        group,
      ]),
    ).values(),
  ];
}
