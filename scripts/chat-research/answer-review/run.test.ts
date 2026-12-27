import { expect, it, vi } from "vitest";
import { compileResearchCatalog } from "@/chat-research/answerProvenance";
import { gatewayResponseFixture } from "@/chat-research/gatewayResponse.fixture";
import { queryFixture, querySha } from "@/chat-research/query.fixture";
import { blindPackets } from "./review.mts";
import {
  checkQuestions,
  countOutcomes,
  runTrial,
  type TrialOptions,
} from "./run.mts";

vi.mock("server-only", () => ({}));
const texts = Array.from({ length: 12 }, (_, i) => `Synthetic text ${i + 1}.`),
  input = structuredClone(queryFixture().input);
input.sources = input.sources.slice(0, 1);
input.sources[0].units = texts.map((text, i) => ({
  id: `unit${i + 1}`,
  page_start: 1,
  page_end: 1,
  extraction: "native_text" as const,
  text_sha256: querySha(text),
}));
const catalog = compileResearchCatalog(input),
  bytes = () =>
    new TextEncoder().encode(JSON.stringify(gatewayResponseFixture())),
  hits = (ids: number[]) => async () =>
    ids.map((n, i) => ({ unit_id: `unit${n}`, score: 20 - i })),
  all = texts.map((_, i) => i + 1);
function setup(count: number, over: Partial<TrialOptions> = {}, cap = 10e12) {
  const keyword = vi.fn(hits(all)),
    vector = vi.fn(hits([...all].reverse())),
    send = vi.fn(async (_name: string, _body: string) => bytes());
  const options: TrialOptions = {
    catalog,
    search: { keyword, vector },
    materialize: async ({ unit_ids }) =>
      unit_ids.map((unit_id) => ({
        unit_id,
        text: texts[Number(unit_id.slice(4)) - 1],
      })),
    describe: () => ({ book: "Synthetic book", pages: "PDF page 1" }),
    questions: Array.from({ length: count }, (_, i) => ({
      id: `Q${i + 1}`,
      question: "Synthetic question?",
    })),
    live: { capPico: cap, send },
    ...over,
  };
  return { options, keyword, vector, send };
}

it("sends nothing and never searches by vector in a plan", async () => {
  const { options, vector } = setup(2, { live: undefined }),
    fetch = vi.spyOn(globalThis, "fetch"),
    result = await runTrial(options);
  expect(vector).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(result.answers).toEqual([]);
  expect(result.ledger.map((row) => row.outcome)).toEqual([
    "planned",
    "planned",
  ]);
});
it("gives both setups ten passages and records what they cost", async () => {
  const { options, send } = setup(1),
    result = await runTrial(options);
  expect(send.mock.calls.map(([name]) => name).sort()).toEqual([
    "Q1-keyword",
    "Q1-vector",
  ]);
  expect(result.answers.map((a) => a.passages.length)).toEqual([10, 10]);
  expect(result.answers.every((a) => a.answer?.status === "partial")).toBe(
    true,
  );
  expect(result.spentUsd).toBeCloseTo(0.006, 9);
  expect(result.unknownUpToUsd).toBe(0);
});
it("binds citations to every passage up to the tenth, and none beyond", async () => {
  const cite = async (ids: string[]) => {
    const response = gatewayResponseFixture(),
      content = response.output[1].content![0],
      draft = JSON.parse(content.text);
    draft.statements[0].evidence_ids = ids;
    content.text = JSON.stringify(draft);
    const { options, send } = setup(1);
    send.mockImplementation(async () =>
      new TextEncoder().encode(JSON.stringify(response)),
    );
    const { answers } = await runTrial(options);
    return answers[0].answer?.statements[0].evidence_ids;
  };
  expect(await cite(["passage5", "passage9", "passage10"])).toEqual([
    "passage5",
    "passage9",
    "passage10",
  ]);
  expect(await cite(["passage21"])).toBeUndefined();
});
it("stops before the cap, answers a question with both setups or neither, and then searches no more", async () => {
  const one = await runTrial(setup(1).options),
    pair = one.ledger.reduce((sum, row) => sum + row.most_usd!, 0),
    // Unusable responses keep their full reservation, so exactly two questions fit.
    { options, send, vector } = setup(6, {}, pair * 2.5 * 1e12);
  send.mockImplementation(async () => new TextEncoder().encode("{}"));
  const result = await runTrial(options);
  expect(result.stoppedAtCap).toBe(true);
  expect(send).toHaveBeenCalledTimes(4);
  expect(result.unknownUpToUsd).toBeCloseTo(pair * 2, 9);
  expect(result.answers).toHaveLength(4);
  // Two answered, and at most one a worker that found the cap reached.
  expect(vector.mock.calls.length).toBeLessThanOrEqual(4);
  expect(countOutcomes(result.ledger)).toEqual({
    "no usable answer; cost unknown": { keyword: 2, vector: 2 },
    "excluded: spending cap": { keyword: 4, vector: 4 },
  });
});
it("counts a failed search against its setup and keeps the other answer", async () => {
  const { options, send } = setup(1, {
      search: {
        keyword: hits(all),
        vector: async () => {
          throw Error("Synthetic embedding failure");
        },
      },
    }),
    result = await runTrial(options);
  expect(send).toHaveBeenCalledTimes(1);
  const [packet] = blindPackets(result.answers, "synthetic-seed-0001");
  expect(packet.answers.map((a) => a.status).sort()).toEqual([
    "no usable answer",
    "partial",
  ]);
  expect(countOutcomes(result.ledger)).toEqual({
    answered: { keyword: 1 },
    "search or request failed": { vector: 1 },
  });
});
it("uses the engine's own reply when a search finds nothing", async () => {
  const { options, send } = setup(1, {
      search: { keyword: async () => [], vector: hits(all) },
    }),
    result = await runTrial(options);
  expect(send).toHaveBeenCalledTimes(1);
  expect(
    result.answers.find((a) => a.setup === "keyword")?.answer,
  ).toMatchObject({ status: "insufficient", outcome: "no_evidence" });
});
it("refuses unsafe IDs and caps before any call", async () => {
  for (const id of ["a/b", "", "x".repeat(65), "..", 1, undefined])
    expect(() =>
      checkQuestions([{ id: id as string, question: "Synthetic?" }]),
    ).toThrow();
  const twice = { id: "Q1", question: "Synthetic?" };
  expect(() => checkQuestions([twice, twice])).toThrow();
  for (const cap of [0, -1, Number.NaN, 11e12]) {
    const { options, vector, send } = setup(1, {}, cap);
    await expect(runTrial(options)).rejects.toThrow("cap");
    expect(vector).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  }
});
