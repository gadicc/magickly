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
import { createUuidV7 } from "../../../src/lib/ids";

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
        const { id } = JSON.parse(line) as { id: string };
        return { id, ...inspectResearchCatalogUnit(catalog, id) };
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
    throw Error("The dataset and the books do not match");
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
