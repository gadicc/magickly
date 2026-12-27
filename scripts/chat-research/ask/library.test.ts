import { expect, it, vi } from "vitest";
import { compileResearchCatalog } from "@/chat-research/answerProvenance";
import { queryFixture, querySha } from "@/chat-research/query.fixture";
import { type AskOptions, ask, embedOnce } from "./engine.mts";
import { findBooks, libraryBooks, pageNeighbours } from "./library.mts";

vi.mock("server-only", () => ({}));
/** Unit IDs say their book and page. Page 2 of book a has three passages. IDs don't sort in reading order. */
const reading = [
  ...["a1z", "a2y", "a2x", "a2w", "a3v", "a5u"],
  ...["b4t", "b6s", "b6r"],
];
function library(text = (id: string) => `Text of ${id}.`, ids = reading) {
  const { input } = queryFixture(),
    [first, second] = input.sources,
    books = [
      { letter: "a", ...first },
      { letter: "b", ...second },
    ];
  return compileResearchCatalog({
    ...input,
    sources: books.map(({ letter, ...source }) => ({
      ...source,
      pdf_pages: 99,
      units: ids
        .filter((id) => id.startsWith(letter))
        .map((id) => ({
          id,
          page_start: Number.parseInt(id.slice(1), 10),
          page_end: Number.parseInt(id.slice(1), 10),
          extraction: "native_text" as const,
          text_sha256: querySha(text(id)),
        }))
        .sort((x, y) => (x.id < y.id ? -1 : 1)),
    })),
  });
}
const dataset = (ids: string[]) =>
  `${ids.map((id) => JSON.stringify({ id, text: "unused" })).join("\n")}\n`;

it("finds the passage over the page, and only there", () => {
  const near = pageNeighbours(dataset(reading), library());
  expect(near("a2y")).toEqual(["a1z"]);
  expect(near("a2x")).toEqual([]);
  expect(near("a2w")).toEqual(["a3v"]);
  // A page alone has both, and an empty page is passed over.
  expect(near("a3v")).toEqual(["a2w", "a5u"]);
  // Never into another book.
  expect(near("a5u")).toEqual(["a3v"]);
  expect(near("b4t")).toEqual(["b6s"]);
  expect(near("a1z")).toEqual(["a2y"]);
});
it.each([
  ["missing", reading.slice(1)],
  ["repeated", [...reading.slice(1), "a2y"]],
  ["unknown", [...reading.slice(1), "a9q"]],
  ["out of order", ["a2y", "a1z", ...reading.slice(2)]],
])("refuses a dataset with a passage %s", (_, ids) => {
  expect(() => pageNeighbours(dataset(ids), library())).toThrow();
});

const books = [
  { source_id: "k1", label: "Dion Fortune · The Mystical Qabalah · Weiser" },
  { source_id: "k2", label: "Dion Fortune · The Mystical Qabalah · 1935" },
  { source_id: "k3", label: "Éliphas Lévi · Transcendental Magic" },
];
it("names books by words of their label", () => {
  expect(findBooks(books, [])).toEqual([]);
  expect(findBooks(books, ["levi MAGIC"])).toEqual([books[2]]);
  expect(findBooks(books, ["qabalah weiser", "1935, Fortune"])).toEqual([
    books[0],
    books[1],
  ]);
  expect(() => findBooks(books, ["fortune"])).toThrow(/fits 2 books[^]*1935/);
  expect(() => findBooks(books, ["crowley"])).toThrow(/No book fits/);
  expect(() => findBooks(books, [" · "])).toThrow(/No book fits/);
  expect(() => findBooks(books, ["levi", "eliphas"])).toThrow(/same book/);
  expect(() => findBooks(books, ["levi", "weiser", "1935"])).toThrow(/two/);
});
it("lists the catalog's own books", () => {
  expect(libraryBooks(library()).map((book) => book.source_id)).toEqual([
    "source1",
    "source2",
  ]);
  expect(libraryBooks(library())[1].label).toContain(
    "Synthetic source title 2",
  );
});

/** What the model is sent, for a search that ranks `hits` within the books it is asked for. */
async function sent(
  hits: string[],
  over: Partial<AskOptions> = {},
  text = (id: string) => `Text of ${id}.`,
  ids = reading,
) {
  const send = vi.fn(async (_body: string) => new Uint8Array()),
    search = vi.fn(async ({ source_ids }: { source_ids: readonly string[] }) =>
      hits
        .filter((id) =>
          source_ids.includes(id.startsWith("a") ? "source1" : "source2"),
        )
        .map((unit_id, i) => ({ unit_id, score: 50 - i })),
    ),
    catalog = library(text, ids);
  await ask({
    question: "Synthetic question?",
    catalog,
    search,
    materialize: async ({ unit_ids }) =>
      unit_ids.map((unit_id) => ({ unit_id, text: text(unit_id) })),
    neighbours: pageNeighbours(dataset(ids), catalog),
    reserve: () => ({ settle: () => {} }),
    keepUnusable: () => {},
    send,
    ...over,
  });
  const body = send.mock.calls[0]?.[0];
  return {
    search,
    body,
    texts: body
      ? (JSON.parse(JSON.parse(body).input).passages as { text: string }[]).map(
          (p) => p.text,
        )
      : [],
  };
}
it("adds neighbours after what was found, best first, each once", async () => {
  expect((await sent(["a3v", "a2w", "b6s"])).texts).toEqual(
    ["a3v", "a2w", "b6s", "a5u", "b4t"].map((id) => `Text of ${id}.`),
  );
});
const long = Array.from({ length: 30 }, (_, i) => [
    `a${i + 1}`,
    `b${i + 1}`,
  ]).flat(),
  inOrder = [
    ...long.filter((id) => id.startsWith("a")),
    ...long.filter((id) => id.startsWith("b")),
  ],
  spread = ["a2", "a5", "a8", "a11", "a14", "a17", "a20", "a23", "a26", "a29"];
it("sends ten found and at most ten neighbours", async () => {
  const { texts } = await sent([...spread, "b1"], {}, undefined, inOrder);
  expect(texts).toHaveLength(20);
  expect(texts.slice(0, 12)).toEqual(
    [...spread, "a1", "a3"].map((id) => `Text of ${id}.`),
  );
  expect(texts).not.toContain("Text of b1.");
});
it("leaves out the last neighbours when the request would be too long", async () => {
  const text = (id: string) => `${id} ${"x".repeat(4000)}`,
    { texts, body } = await sent(spread, {}, text, inOrder);
  expect(texts.length).toBeGreaterThan(10);
  expect(texts.length).toBeLessThan(20);
  expect(texts.slice(0, 11)).toEqual([...spread, "a1"].map(text));
  expect(Buffer.byteLength(body!)).toBeLessThanOrEqual(64 * 1024);
});
it("never drops what was found: it sends nothing instead", async () => {
  const text = (id: string) => `${id} ${"x".repeat(9000)}`;
  expect((await sent(spread, {}, text, inOrder)).body).toBeUndefined();
});
it("takes five from each of two books in turn, however they rank", async () => {
  const hits = [...spread, "b3", "b9", "b12", "b15", "b18", "b21"],
    { texts, search } = await sent(
      hits,
      { books: ["source2", "source1"], neighbours: undefined },
      undefined,
      inOrder,
    );
  expect(search.mock.calls.map(([request]) => request.source_ids)).toEqual([
    ["source2"],
    ["source1"],
  ]);
  expect(texts).toEqual(
    ["b3", "a2", "b9", "a5", "b12", "a8", "b15", "a11", "b18", "a14"].map(
      (id) => `Text of ${id}.`,
    ),
  );
});
it("takes all ten from one named book", async () => {
  const { texts } = await sent(
    ["b1", ...spread],
    { books: ["source1"], neighbours: undefined },
    undefined,
    inOrder,
  );
  expect(texts).toEqual(spread.map((id) => `Text of ${id}.`));
});
it("pays for the question's vector once", async () => {
  const embed = vi.fn(async () => [1]),
    once = embedOnce(embed),
    { signal } = new AbortController();
  expect(await Promise.all([once("q", signal), once("q", signal)])).toEqual([
    [1],
    [1],
  ]);
  expect(embed).toHaveBeenCalledTimes(1);
});
