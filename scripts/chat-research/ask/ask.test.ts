import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  parseResearchAnswer,
  type ResearchAnswer,
} from "@/chat-research/answer";
import { answerFixture } from "@/chat-research/answer.fixture";
import { gatewayResponseFixture } from "@/chat-research/gatewayResponse.fixture";
import { queryFixture } from "@/chat-research/query.fixture";
import {
  type AskOptions,
  ask,
  EMBEDDING_MOST_USD,
  formatAnswer,
  QUESTION_MOST_USD,
} from "./engine.mts";
import { readLimit, reserve, spentOn } from "./spending.mts";

vi.mock("server-only", () => ({}));
const now = new Date(2026, 11, 26, 12);
let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "ask-"));
});
afterEach(() => rmSync(directory, { recursive: true }));
const approve = (usd_per_day: unknown) =>
    writeFileSync(
      join(directory, "limit.json"),
      JSON.stringify({ usd_per_day }),
    ),
  ledger = () => join(directory, "spending-2026-12-26.jsonl"),
  texts = ["Synthetic one.", "Synthetic two.", "Synthetic three."];
function setup(over: Partial<AskOptions> = {}) {
  const calls: string[] = [],
    search = vi.fn(async () => {
      calls.push("search");
      return [
        { unit_id: "unit2", score: 2 },
        { unit_id: "unit1", score: 1 },
      ];
    }),
    send = vi.fn(async (_body: string) => {
      calls.push("send");
      return new TextEncoder().encode(JSON.stringify(gatewayResponseFixture()));
    }),
    keepUnusable = vi.fn(),
    options: AskOptions = {
      question: "  Synthetic question?  ",
      catalog: queryFixture({ texts }).catalog,
      search,
      materialize: async ({ unit_ids }) =>
        unit_ids.map((unit_id) => ({
          unit_id,
          text: texts[Number(unit_id.slice(4)) - 1],
        })),
      reserve: (id, most) => {
        calls.push("reserve");
        return reserve(directory, id, most, now);
      },
      send,
      keepUnusable,
      ...over,
    };
  return { options, calls, search, send, keepUnusable };
}

it("sends nothing until a daily limit is approved", async () => {
  const { options, search, send } = setup();
  expect(readLimit(directory)).toBeNull();
  expect(await ask(options)).toEqual({ kind: "refused" });
  expect(existsSync(ledger())).toBe(false);
  expect(search).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
it("reserves the most it could cost first, then counts the real cost", async () => {
  approve(1);
  const { options, calls, send } = setup(),
    result = await ask(options);
  expect(calls).toEqual(["reserve", "search", "send"]);
  expect(result).toMatchObject({ kind: "answered" });
  expect(spentOn(directory, now)).toBeCloseTo(0.003 + EMBEDDING_MOST_USD, 9);
  expect(
    JSON.parse(readFileSync(ledger(), "utf8").split("\n")[0]),
  ).toMatchObject({ state: "reserved", usd: QUESTION_MOST_USD });
  const { input } = JSON.parse(send.mock.calls[0][0]);
  expect(JSON.parse(input)).toMatchObject({
    question: "Synthetic question?",
    passages: [{ text: "Synthetic two." }, { text: "Synthetic one." }],
  });
});
it("refuses a question that could pass the limit, without searching", async () => {
  approve(QUESTION_MOST_USD * 1.5);
  const first = setup({ send: () => Promise.reject(Error("lost")) });
  // The answer was lost, so its cost is unknown and stays counted in full.
  expect(await ask(first.options)).toMatchObject({
    kind: "failed",
    stage: "answer",
  });
  expect(spentOn(directory, now)).toBe(QUESTION_MOST_USD);
  const second = setup();
  expect(await ask(second.options)).toEqual({ kind: "refused" });
  expect(second.search).not.toHaveBeenCalled();
});
it("counts only the search when it fails or finds nothing", async () => {
  approve(1);
  const failed = setup({ search: () => Promise.reject(Error("offline")) });
  expect(await ask(failed.options)).toMatchObject({
    kind: "failed",
    stage: "search",
  });
  const empty = setup({ search: async () => [] }),
    result = await ask(empty.options);
  expect(result).toMatchObject({ answer: { outcome: "no_evidence" } });
  expect(failed.send).not.toHaveBeenCalled();
  expect(empty.send).not.toHaveBeenCalled();
  expect(spentOn(directory, now)).toBeCloseTo(2 * EMBEDDING_MOST_USD, 9);
});
it("keeps a paid response it cannot use", async () => {
  approve(1);
  const bytes = new TextEncoder().encode("{}"),
    { options, keepUnusable } = setup({ send: async () => bytes });
  expect(await ask(options)).toMatchObject({ kind: "failed", stage: "answer" });
  expect(keepUnusable).toHaveBeenCalledWith(expect.any(String), bytes);
});
it.each(["", "   ", "x".repeat(4001), "\ud800"])(
  "rejects an unusable question before reserving anything",
  async (question) => {
    approve(1);
    const { options, calls } = setup({ question });
    await expect(ask(options)).rejects.toThrow("4,000 characters");
    expect(calls).toEqual([]);
  },
);
it("refuses limits and spending records it cannot trust", () => {
  for (const bad of [0, -1, 10.01, "5", null]) {
    approve(bad);
    expect(() => readLimit(directory)).toThrow();
  }
  approve(1);
  reserve(directory, "a", 0.1, now);
  const good = readFileSync(ledger(), "utf8");
  for (const bad of [`${good}{"id":"b"`, `${good}{"id":"b"}\n`]) {
    writeFileSync(ledger(), bad);
    expect(() => reserve(directory, "c", 0.1, now)).toThrow();
  }
});
it("starts each day at zero and keeps a settled question on its own day", () => {
  approve(1);
  const late = reserve(directory, "a", 0.9, now)!,
    tomorrow = new Date(2026, 11, 27, 0, 1);
  expect(reserve(directory, "b", 0.9, now)).toBeNull();
  expect(reserve(directory, "c", 0.9, tomorrow)).not.toBeNull();
  late.settle(0.2);
  expect(spentOn(directory, now)).toBeCloseTo(0.2, 9);
  expect(spentOn(directory, tomorrow)).toBeCloseTo(0.9, 9);
});

function answered(text: string, over: object = {}): ResearchAnswer {
  const base = answerFixture(),
    passage = base.citations.find((c) => c.kind === "pdf_passage")!,
    book = (name: string, publisher: string) => ({
      ...passage.book,
      title: "One Title",
      subtitle: null,
      contributors: [{ name, role: "editor" as const }],
      publisher,
    });
  return parseResearchAnswer({
    ...base,
    status: "supported",
    issues: [],
    statements: [
      {
        id: "s1",
        kind: "answer",
        basis: "passage",
        text,
        evidence_ids: ["passage7", "passage2"],
        book_handles: [],
      },
    ],
    citations: [
      {
        ...passage,
        id: "passage2",
        book_handle: "book3",
        book: book("Ann Editor", "First Press"),
        physical_pdf_page_start: 4,
        physical_pdf_page_end: 5,
        extraction: "unverified_ocr",
        ...over,
      },
      {
        ...passage,
        id: "passage7",
        book_handle: "book4",
        book: book("Bob Editor", "Second Press"),
        physical_pdf_page_start: 9,
        physical_pdf_page_end: 9,
        extraction: "native_text",
      },
    ],
  });
}
it("tells two editions with one title apart, in the text and the sources", () => {
  const out = formatAnswer(
    answered("book4 differs from passage 2. passage 9 and book 5 stay."),
  );
  expect(out).toContain("“Bob Editor (ed.) · One Title · Second Press");
  expect(out).toContain("differs from [1].");
  expect(out).toContain("passage 9 and book 5 stay. [2] [1]");
  expect(out).toMatch(
    /\[1\] Ann Editor \(ed\.\) · One Title · First Press.*, PDF pages 4–5 \(scanned text, may contain errors\)/,
  );
  expect(out).toMatch(/\[2\] Bob Editor.*, PDF page 9\n/);
  expect(out.match(/^\[\d+\]/gm)).toEqual(["[1]", "[2]"]);
});
it("lets no terminal codes through", () => {
  const out = formatAnswer(
    answered("Red \u001b[31mtext\u009b2J\r and\nnew line."),
  );
  expect(out).toContain("Red [31mtext2J and\nnew line.");
  expect(out).not.toMatch(/(?!\n)\p{Cc}/u);
});
