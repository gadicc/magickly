// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
  blindPackets,
  type Judgment,
  parseJudgments,
  reviewPage,
  SETUPS,
  setupFor,
  type TrialAnswer,
  tally,
} from "./review.mts";

const SEED = "synthetic-seed-0001";
const passage = (n: number) => ({
  unit_id: `unit${n}`,
  book: `Synthetic book ${n}`,
  pages: `PDF page ${n}`,
  text: `Synthetic passage ${n}`,
});
const trial = (question_id = "q1"): TrialAnswer[] =>
  SETUPS.map((setup, i) => ({
    question_id,
    question: "Synthetic <b>question</b>?",
    setup,
    passages: i ? [2, 3, 4, 5].map(passage) : [1, 2].map(passage),
    answer: {
      status: "supported",
      statements: [
        {
          id: "s1",
          kind: "answer",
          basis: "passage",
          text: `Answer from ${i ? "many" : "few"}.`,
          // Both cite unit2, which each setup was given under a different number.
          evidence_ids: [i ? "passage1" : "passage2"],
          book_handles: [],
        },
      ],
    },
  }));
const judged = (label: "A" | "B", extra: Partial<Judgment> = {}): Judgment => ({
  question_id: "q1",
  label,
  verdict: "supported",
  confidence: "high",
  reason: "Synthetic reason.",
  passages: ["p1"],
  ask_owner: null,
  ...extra,
});

it("hides which setup wrote each answer and points equal citations at one passage", () => {
  const [packet] = blindPackets(trial(), SEED),
    json = JSON.stringify(packet);
  for (const setup of SETUPS) expect(json).not.toContain(setup);
  expect(json).not.toMatch(/unit\d|seed/);
  expect(packet.passages).toHaveLength(5);
  const [a, b] = packet.answers.map((answer) => answer.statements[0].cites);
  expect(a).toEqual(b);
  expect(packet.passages.find((p) => p.id === a[0])?.text).toBe(
    "Synthetic passage 2",
  );
});
it("keeps labels matched to setups, and does not always put one setup first", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `q${i}`),
    packets = blindPackets(ids.flatMap(trial), SEED);
  for (const packet of packets)
    for (const answer of packet.answers)
      expect(answer.statements[0].text).toBe(
        setupFor(SEED, packet.question_id, answer.label) === "vector"
          ? "Answer from many."
          : "Answer from few.",
      );
  const first = ids.filter((id) => setupFor(SEED, id, "A") === "keyword");
  expect(first.length).toBeGreaterThan(10);
  expect(first.length).toBeLessThan(30);
});
it("replaces the model's own passage numbers in prose", () => {
  const answers = trial(),
    statement = answers[1].answer!.statements[0];
  (statement as { text: string }).text =
    "See passage1, Passage 4 and passage 9.";
  const [packet] = blindPackets(answers, SEED),
    idOf = (n: number) =>
      packet.passages.find((p) => p.text === `Synthetic passage ${n}`)!.id;
  expect(
    packet.answers.flatMap((a) => a.statements.map((s) => s.text)),
  ).toContain(`See ${idOf(2)}, ${idOf(5)} and passage 9.`);
});
it("refuses an unpaired answer", () => {
  expect(() => blindPackets(trial().slice(1), SEED)).toThrow("Both setups");
});
it("requires one judgment for each answer, with known passages and a question when unsure", () => {
  const packets = blindPackets(trial(), SEED),
    both = [judged("A"), judged("B")];
  expect(parseJudgments(both, packets)).toEqual(both);
  for (const bad of [
    [judged("A")],
    [judged("A"), judged("A")],
    [judged("A"), judged("B", { passages: ["p9"] })],
    [judged("A"), judged("B", { confidence: "low" })],
    [judged("A"), { ...judged("B"), extra: 1 }],
  ])
    expect(() => parseJudgments(bad, packets)).toThrow();
});
it("counts by setup and sets disputed opinions apart", () => {
  const label = setupFor(SEED, "q1", "A") === "vector" ? "A" : "B",
    other = label === "A" ? "B" : "A",
    rows = tally(
      [judged(label), judged(other, { verdict: "wrong_to_decline" })],
      SEED,
      { [`q1:${label}`]: { decision: "dispute" } },
    );
  expect(rows.find((r) => r.setup === "vector")).toMatchObject({
    good: 0,
    disputed: 1,
    undecided: 0,
  });
  expect(rows.find((r) => r.setup === "keyword")).toMatchObject({
    bad: 1,
    failed: 0,
    undecided: 1,
  });
  expect(
    tally([judged(other, { verdict: "no_answer" })], SEED).find(
      (r) => r.setup === "keyword",
    ),
  ).toMatchObject({ bad: 0, failed: 1 });
});
it("shows the least certain first, escapes source text and names no setup", () => {
  const packets = blindPackets(trial(), SEED),
    html = reviewPage(packets, [
      judged("A"),
      judged("B", { confidence: "low", ask_owner: "Is it <i>this</i>?" }),
    ]);
  const page = new DOMParser().parseFromString(html, "text/html"),
    cards = [...page.querySelectorAll("article")];
  expect(cards.map((c) => c.getAttribute("data-key"))).toEqual([
    "q1:B",
    "q1:A",
  ]);
  expect(cards[0].querySelector("h2")?.textContent).toBe(
    "Synthetic <b>question</b>?",
  );
  expect(cards[0].querySelector("i")).toBeNull();
  for (const setup of SETUPS) expect(html).not.toContain(setup);
  expect(html).toContain("default-src 'none'");
});
