import { expect, it, vi } from "vitest";
import { compileResearchCatalog } from "@/chat-research/answerProvenance";
import { RESEARCH_EMBEDDING_PROFILE } from "@/chat-research/dense";
import { gatewayResponseFixture } from "@/chat-research/gatewayResponse.fixture";
import { queryFixture, querySha } from "@/chat-research/query.fixture";
import { encodeVectorArtifact } from "@/search/embeddings/artifact";
import { type AskOptions, ask } from "./engine.mts";
import {
  findBooks,
  libraryBooks,
  librarySearch,
  mentionedBooks,
  pageNeighbours,
} from "./library.mts";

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

const book = (
    source_id: string,
    surnames: string[],
    title: string,
    rest: string,
  ) => ({
    source_id,
    surnames,
    title,
    label: `${surnames.join("; ")} · ${title} · ${rest}`,
  }),
  books = [
    book("k1", ["Fortune"], "The Mystical Qabalah", "Weiser"),
    book("k2", ["Fortune"], "The Mystical Qabalah", "1935"),
    book("k3", ["Lévi"], "Transcendental Magic", "Éliphas"),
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
const shelf = [
    ...books,
    book("k4", ["Peterson"], "The Lesser Key of Solomon", "2001"),
    book("k5", ["Mathers", "Crowley"], "The Lesser Key of Solomon", "1904"),
    book("k6", ["Mathers"], "The Key of Solomon the King", "1889"),
    book("k7", ["Regardie"], "The Golden Dawn", "The Order"),
    book("k8", ["Cicero"], "Golden Dawn Magic", "A Guide"),
    book("k9", ["Gilchrist"], "Alchemy", "The Great Work"),
    book("k10", ["Regardie"], "The Philosopher’s Stone", "Spiritual Alchemy"),
    book("k11", ["Copenhaver"], "Hermetica", "Cambridge"),
  ],
  mentioned = (question: string) =>
    mentionedBooks(shelf, question).map((group) =>
      group.map((found) => found.source_id).join(" "),
    );
it.each([
  // An author's books are one group; two authors are two.
  ["How does Fortune describe the Four Worlds?", ["k1 k2"]],
  ["Do Fortune’s editions agree with Levi's?", ["k1 k2", "k3"]],
  ["What do the Ciceros say?", ["k8"]],
  // A title or a short form of it, but only the part that tells it apart.
  ["Who is Bael in the Lesser Key?", ["k4 k5"]],
  ["What is the Key of Solomon?", []],
  ["Is Transcendental Meditation magic?", []],
  ["Is Hermetica a translation?", ["k11"]],
  ["What does Golden Dawn Magic say of robes?", ["k8"]],
  // An author narrows a title.
  ["In Peterson's Lesser Key, who is Bael?", ["k4"]],
  ["In the Mathers/Crowley Lesser Key, who is Bael?", ["k5"]],
  // Only the title beside the name: elsewhere the author's other books still count.
  [
    "How does Mathers's view differ from Peterson's Lesser Key?",
    ["k4", "k5 k6"],
  ],
  [
    "Compare Mathers' Key of Solomon with Peterson's Lesser Key.",
    ["k4", "k5 k6"],
  ],
  ["What does Mathers say of Bael in the Lesser Key?", ["k5"]],
  ["What does Fortune say in Transcendental Magic?", ["k3", "k1 k2"]],
  // Names a work is also known by.
  ["How do the two Goetia editions describe Bael?", ["k4 k5"]],
  ["What does the corpus hermeticum say of mind?", ["k11"]],
  // Topics and ordinary words.
  ["The Golden Dawn taught what?", []],
  ["What was a Philosopher's robe?", []],
  ["What did the Golden Dawn teach about robes?", []],
  ["Alchemy: what is it?", []],
  ["Is good fortune a matter of alchemy? I ask.", []],
  ["What did the philosopher's stone mean to Jung?", []],
  ["What does the Wheel of Fortune card mean?", []],
  // Someone who types no capitals at all still gets their author.
  ["how does fortune's mystical qabalah start", ["k1 k2"]],
  ["what does the wheel of fortune card mean", []],
])("reads the books a question names: %s", (question, expected) => {
  expect(mentioned(question)).toEqual(expected);
});
it("lists the catalog's own books, with the names a question may use", () => {
  const { input } = queryFixture(),
    [first] = input.sources,
    listed = libraryBooks(
      compileResearchCatalog({
        ...input,
        sources: [
          {
            ...first,
            book: {
              ...(first.book as object),
              contributors: [
                { name: "Ann B. Author", role: "author" },
                { name: "Ed Itor", role: "editor" },
                { name: "Tim Lator", role: "translator" },
                { name: "Flo Reword", role: "foreword" },
              ],
            },
          },
        ],
      }),
    );
  expect(listed).toMatchObject([
    {
      source_id: "source1",
      title: "Synthetic source title 1",
      surnames: ["Author", "Itor", "Lator"],
    },
  ]);
  expect(listed[0].label).toContain("Synthetic source title 1");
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
  const result = await ask({
    question: "Synthetic question?",
    catalog,
    search,
    materialize: async ({ unit_ids }) => {
      // As the real library does.
      if (unit_ids.length > 20) throw Error("Too many passages");
      return unit_ids.map((unit_id) => ({ unit_id, text: text(unit_id) }));
    },
    neighbours: pageNeighbours(dataset(ids), catalog),
    reserve: () => ({ settle: () => {} }),
    keepUnusable: () => {},
    send,
    ...over,
  });
  const body = send.mock.calls[0]?.[0];
  return {
    result,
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
it("takes seven from the books a question names, in turn, and three from all", async () => {
  const { texts, search } = await sent(
    [...spread, "b3", "b9", "b12", "b15", "b18", "b21", "b24", "b27"],
    { mentioned: [["source2"]], neighbours: undefined },
    undefined,
    inOrder,
  );
  expect(search.mock.calls.map(([request]) => request.source_ids)).toEqual([
    ["source2"],
    ["source1", "source2"],
  ]);
  expect(texts).toEqual(
    ["b3", "b9", "b12", "b15", "b18", "b21", "b24", "a2", "a5", "a8"].map(
      (id) => `Text of ${id}.`,
    ),
  );
  const shared = await sent(
    [...spread, "b3", "b9", "b12", "b15"],
    { mentioned: [["source1", "source2"], ["source2"]], neighbours: undefined },
    undefined,
    inOrder,
  );
  expect(shared.texts).toEqual(
    ["a2", "b3", "a5", "b9", "a8", "b12", "a11", "a14", "a17", "a20"].map(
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
it("accepts an answer that cites all twenty passages", async () => {
  const response = gatewayResponseFixture(),
    content = response.output[1].content![0],
    draft = JSON.parse(content.text);
  draft.statements = Array.from({ length: 5 }, (_, i) => ({
    ...draft.statements[0],
    id: `s${i + 1}`,
    evidence_ids: Array.from(
      { length: 4 },
      (_, j) => `passage${i * 4 + j + 1}`,
    ),
  }));
  draft.status = "supported";
  content.text = JSON.stringify(draft);
  const { result } = await sent(
    spread,
    { send: async () => new TextEncoder().encode(JSON.stringify(response)) },
    undefined,
    inOrder,
  );
  expect(result).toMatchObject({ kind: "answered" });
  if (result.kind === "answered")
    expect(result.answer.citations.map((c) => c.id)).toHaveLength(20);
});
it("does not quote a damaged dataset", () => {
  expect(() => pageNeighbours("private words", library())).toThrow(
    "The dataset and the books do not match",
  );
});
it("pays for a question's vector once when it searches two books", async () => {
  const { key, dimensions } = RESEARCH_EMBEDDING_PROFILE,
    vector = [1, ...Array<number>(dimensions - 1).fill(0)],
    row = Buffer.alloc(dimensions * 4);
  row.writeFloatLE(1, 0);
  const embed = vi.fn(async () => vector),
    search = librarySearch(
      library(),
      encodeVectorArtifact(
        key,
        dimensions,
        reading.map((id) => [querySha(`Text of ${id}.`), row] as const),
      ),
      embed,
    ),
    { texts } = await sent([], { search, books: ["source1", "source2"] });
  expect(texts).toHaveLength(9);
  expect(embed).toHaveBeenCalledTimes(1);
});
