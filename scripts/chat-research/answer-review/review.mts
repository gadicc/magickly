/** Blind judging and owner review for a private answer trial. Pure data in, data or HTML out; no network, files or model calls. */
import { createHash } from "node:crypto";
import * as v from "valibot";
import type { ResearchAnswer } from "../../../src/chat-research/answer";

/** The two ways of answering being compared. Names never reach the judge. */
export const SETUPS = ["keyword", "vector"] as const;
export type Setup = (typeof SETUPS)[number];
/** One setup's outcome for one question. `passages` are what the model was given, in order (`passage1`…). */
export interface TrialAnswer {
  readonly question_id: string;
  readonly question: string;
  readonly setup: Setup;
  readonly passages: readonly {
    readonly unit_id: string;
    readonly book: string;
    readonly pages: string;
    readonly text: string;
  }[];
  /** Null when no usable answer came back. */
  readonly answer: Pick<ResearchAnswer, "status" | "statements"> | null;
}
export interface BlindPacket {
  readonly question_id: string;
  readonly question: string;
  /** Every passage either answer was given, in an order that favours neither. */
  readonly passages: readonly {
    readonly id: string;
    readonly book: string;
    readonly pages: string;
    readonly text: string;
  }[];
  readonly answers: readonly {
    readonly label: "A" | "B";
    readonly status: string;
    readonly statements: readonly {
      readonly kind: string;
      readonly text: string;
      readonly cites: readonly string[];
    }[];
  }[];
}
const text = (max: number) =>
  v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(max));
const judgment = v.strictObject({
  question_id: text(64),
  label: v.picklist(["A", "B"]),
  /** Refusals are judged separately: "the books don't say" can be the right answer. */
  verdict: v.picklist([
    "supported",
    "partly_supported",
    "not_supported",
    "right_to_decline",
    "wrong_to_decline",
    "no_answer",
  ]),
  confidence: v.picklist(["high", "medium", "low"]),
  /** Two or three plain sentences for someone who has not read the passages. */
  reason: text(800),
  /** Passage IDs the judge relied on. */
  passages: v.pipe(v.array(text(16)), v.maxLength(20)),
  /** One thing the owner could check to settle it, when the judge is unsure. */
  ask_owner: v.nullable(text(300)),
});
export type Judgment = v.InferOutput<typeof judgment>;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
/** Fixed by the seed and question, so a rebuilt packet matches its judgments. Keep the seed from the judge. */
export function setupFor(
  seed: string,
  questionId: string,
  label: "A" | "B",
): Setup {
  const swap = Number.parseInt(digest(`${seed}:${questionId}`)[0], 16) % 2;
  return SETUPS[(label === "A" ? 0 : 1) ^ swap];
}
/** Pairs each question's two answers without setup names, passage counts or retrieval order. */
export function blindPackets(
  answers: readonly TrialAnswer[],
  seed: string,
): BlindPacket[] {
  if (seed.length < 16) throw Error("Seed of 16 or more characters required");
  const byQuestion = Map.groupBy(answers, (answer) => answer.question_id);
  return [...byQuestion].map(([question_id, pair]) => {
    if (
      pair.length !== SETUPS.length ||
      SETUPS.some((setup) => !pair.some((answer) => answer.setup === setup)) ||
      pair[0].question !== pair[1].question
    )
      throw Error(`Both setups must answer the same question: ${question_id}`);
    const pool = new Map(
        pair.flatMap((answer) => answer.passages.map((p) => [p.unit_id, p])),
      ),
      ordered = [...pool.values()].sort((a, b) =>
        digest(seed + a.unit_id) < digest(seed + b.unit_id) ? -1 : 1,
      ),
      idOf = new Map(ordered.map((p, i) => [p.unit_id, `p${i + 1}`]));
    return {
      question_id,
      question: pair[0].question,
      passages: ordered.map(({ unit_id, book, pages, text }) => ({
        id: idOf.get(unit_id)!,
        book,
        pages,
        text,
      })),
      answers: (["A", "B"] as const).map((label) => {
        const setup = setupFor(seed, question_id, label),
          item = pair.find((answer) => answer.setup === setup)!;
        return {
          label,
          status: item.answer?.status ?? "no usable answer",
          statements: (item.answer?.statements ?? []).map((statement) => ({
            kind: statement.kind,
            // The model's own numbering would hint at the setup and mismatch the judge's.
            text: statement.text.replace(
              /\bpassage\s?(10|[1-9])\b/gi,
              (name, n) => {
                const passage = item.passages[Number(n) - 1];
                return passage ? idOf.get(passage.unit_id)! : name;
              },
            ),
            cites: statement.evidence_ids.map((id) => {
              const passage =
                item.passages[Number(id.replace("passage", "")) - 1];
              if (!passage) throw Error(`Unknown citation: ${question_id}`);
              return idOf.get(passage.unit_id)!;
            }),
          })),
        };
      }),
    };
  });
}
/** Every answer judged exactly once, citing only passages the judge was shown. */
export function parseJudgments(
  value: unknown,
  packets: readonly BlindPacket[],
): Judgment[] {
  const parsed = v.parse(v.array(judgment), value),
    wanted = new Set(
      packets.flatMap((p) =>
        p.answers.map((a) => `${p.question_id}:${a.label}`),
      ),
    );
  for (const item of parsed) {
    const packet = packets.find((p) => p.question_id === item.question_id);
    if (
      !wanted.delete(`${item.question_id}:${item.label}`) ||
      item.passages.some((id) => !packet?.passages.some((p) => p.id === id))
    )
      throw Error(`Unexpected judgment: ${item.question_id} ${item.label}`);
    if (item.confidence === "low" && !item.ask_owner)
      throw Error(
        `Unsure without a question for the owner: ${item.question_id}`,
      );
  }
  if (wanted.size) throw Error(`Not judged: ${[...wanted].join(", ")}`);
  return parsed;
}
/** The owner's word on one judgment. Undecided ones are absent. */
export type Decisions = Readonly<
  Record<
    string,
    { readonly decision: "approve" | "dispute"; readonly note?: string }
  >
>;
/** Counts by setup. Undecided judgments count as the judge gave them; disputed ones are only counted apart. */
export function tally(
  judgments: readonly Judgment[],
  seed: string,
  decisions: Decisions = {},
) {
  const rows = SETUPS.map((setup) => ({
    setup,
    good: 0,
    partly: 0,
    bad: 0,
    /** Nothing usable came back: a fault, not a judgment of the answer. */
    failed: 0,
    approved: 0,
    disputed: 0,
    undecided: 0,
  }));
  for (const item of judgments) {
    const row = rows.find(
        (r) => r.setup === setupFor(seed, item.question_id, item.label),
      )!,
      decision = decisions[`${item.question_id}:${item.label}`]?.decision;
    if (decision === "dispute") {
      row.disputed++;
      continue;
    }
    row[decision === "approve" ? "approved" : "undecided"]++;
    if (item.verdict === "supported" || item.verdict === "right_to_decline")
      row.good++;
    else if (item.verdict === "partly_supported") row.partly++;
    else if (item.verdict === "no_answer") row.failed++;
    else row.bad++;
  }
  return rows;
}
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const VERDICTS: Record<Judgment["verdict"], string> = {
  supported: "Backed by the passages",
  partly_supported: "Partly backed",
  not_supported: "Not backed",
  right_to_decline: "Right to say it can’t answer",
  wrong_to_decline: "Could have answered, but didn’t",
  no_answer: "No usable answer",
};
/** Least certain and worst first, so stopping early still covers what matters most. */
function urgency(item: Judgment) {
  const sure = { low: 0, medium: 1, high: 2 }[item.confidence],
    fine = item.verdict === "supported" || item.verdict === "right_to_decline";
  return sure * 2 + Number(fine);
}
/** One self-contained page for the owner's own computer: no requests, and setups stay hidden until the end. */
export function reviewPage(
  packets: readonly BlindPacket[],
  judgments: readonly Judgment[],
): string {
  const nonce = digest(JSON.stringify(judgments)).slice(0, 32),
    cards = [...judgments]
      .sort((a, b) => urgency(a) - urgency(b))
      .map((item) => {
        const packet = packets.find((p) => p.question_id === item.question_id)!,
          answer = packet.answers.find((a) => a.label === item.label)!,
          key = `${item.question_id}:${item.label}`,
          cited = new Set([
            ...answer.statements.flatMap((s) => s.cites),
            ...item.passages,
          ]);
        return `<article data-key="${escape(key)}">
<h2>${escape(packet.question)}</h2>
<div class="answer">${
          answer.statements
            .map(
              (s) =>
                `<p>${escape(s.text)}${s.cites.map((id) => ` <span class="cite">${id}</span>`).join("")}</p>`,
            )
            .join("") || "<p><em>No usable answer came back.</em></p>"
        }</div>
<div class="opinion"><p><strong>${VERDICTS[item.verdict]}</strong> · ${item.confidence} confidence</p>
<p>${escape(item.reason)}</p>${item.ask_owner ? `<p class="ask">${escape(item.ask_owner)}</p>` : ""}</div>
<details><summary>Passages</summary>${packet.passages
          .filter((p) => cited.has(p.id))
          .map(
            (p) =>
              `<section><h3><span class="cite">${p.id}</span> ${escape(p.book)}, ${escape(p.pages)}</h3><p class="passage">${escape(p.text)}</p></section>`,
          )
          .join("")}</details>
<div class="actions"><button type="button" data-decision="approve" aria-pressed="false">Approve</button><button type="button" data-decision="dispute" aria-pressed="false">Dispute</button><input type="text" aria-label="Note" placeholder="Note (optional)" maxlength="500"></div>
</article>`;
      });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>Answer review</title><style nonce="${nonce}">
:root{color-scheme:light dark;font:16px/1.5 Roboto,system-ui,sans-serif}
body{max-width:32rem;margin:0 auto;padding:1rem}
header{position:sticky;top:0;background:Canvas;padding:.5rem 0;display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;border-bottom:1px solid GrayText}
h1{font-size:1.25rem;margin:0}h2{font-size:1.125rem}h3{font-size:1rem}
article{border-bottom:1px solid GrayText;padding:1rem 0}
article[data-decided]{opacity:.65}
.opinion{border-inline-start:3px solid GrayText;padding-inline-start:.75rem}
.ask{font-style:italic}.cite{font-size:.8em;border:1px solid GrayText;border-radius:.25rem;padding:0 .25rem}
.passage{white-space:pre-wrap;overflow-wrap:anywhere}
summary,button,input{min-height:44px;font:inherit}summary{align-content:center;cursor:pointer}
.actions{display:flex;flex-wrap:wrap;gap:.5rem}button{padding:0 1rem}input{flex:1 1 12rem;min-width:0;padding:0 .5rem}
button[aria-pressed=true]{outline:3px solid Highlight}
</style></head><body><header><h1>Answer review</h1><span role="status"></span><button type="button" id="save">Save decisions</button></header>
<p>Each card shows a question, an answer, and an independent opinion of it. The least certain come first. Approve the opinion if it seems right, or dispute it. Skip any you like.</p>
<main>${cards.join("\n")}</main>
<script nonce="${nonce}">
const KEY="answer-review-${nonce}",status=document.querySelector("[role=status]"),cards=[...document.querySelectorAll("article")];
let decisions={};try{decisions=JSON.parse(localStorage.getItem(KEY))||{}}catch{}
function show(){for(const card of cards){const d=decisions[card.dataset.key];card.toggleAttribute("data-decided",!!d);
for(const b of card.querySelectorAll("[data-decision]"))b.setAttribute("aria-pressed",String(d?.decision===b.dataset.decision));}
status.textContent=Object.keys(decisions).length+" of "+cards.length+" decided"}
function keep(){try{localStorage.setItem(KEY,JSON.stringify(decisions))}catch{}show()}
for(const card of cards){const key=card.dataset.key,note=card.querySelector("input");note.value=decisions[key]?.note||"";
for(const b of card.querySelectorAll("[data-decision]"))b.onclick=()=>{if(decisions[key]?.decision===b.dataset.decision)delete decisions[key];else decisions[key]={decision:b.dataset.decision,...(note.value?{note:note.value}:{})};keep()};
note.onchange=()=>{if(decisions[key]){decisions[key]={decision:decisions[key].decision,...(note.value?{note:note.value}:{})};keep()}}}
document.querySelector("#save").onclick=()=>{const a=document.createElement("a");a.href="data:application/json,"+encodeURIComponent(JSON.stringify(decisions,null,1));a.download="decisions.json";a.click()};
show();
</script></body></html>`;
}
