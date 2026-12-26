/** One question to the private books: vector search, one answer, a daily limit. The caller supplies every port. */
import { researchBookSummary } from "../../../src/chat-research/AnswerView";
import type { ResearchAnswer } from "../../../src/chat-research/answer";
import type { ResearchCatalog } from "../../../src/chat-research/answerProvenance";
import { projectResearchGatewayCandidate } from "../../../src/chat-research/gatewayResponse";
import type { ResearchRetrievalOptions } from "../../../src/chat-research/retrieval";
import { createUuidV7 } from "../../../src/lib/ids";
import { LARGEST_ANSWER_PICO, prepareAnswer } from "../shared.mts";

/** 4,000 characters are at most 12,000 bytes, so tokens: $0.0024 at the $0.20 a million seen in November 2026. */
export const EMBEDDING_MOST_USD = 0.004;
/** Reserved for every question before anything is sent. */
export const QUESTION_MOST_USD =
  LARGEST_ANSWER_PICO / 1e12 + EMBEDDING_MOST_USD;

export interface AskOptions {
  readonly question: string;
  readonly catalog: ResearchCatalog;
  readonly search: ResearchRetrievalOptions["search"];
  readonly materialize: ResearchRetrievalOptions["materialize"];
  /** Null refuses the question. Called before the first paid call. */
  readonly reserve: (
    id: string,
    most_usd: number,
  ) => { readonly settle: (usd: number) => void } | null;
  readonly send: (body: string, signal: AbortSignal) => Promise<Uint8Array>;
  /** Keeps a paid response that could not be used. */
  readonly keepUnusable: (id: string, bytes: Uint8Array) => void;
}
export type AskResult =
  | { readonly kind: "refused" }
  | {
      readonly kind: "failed";
      readonly id: string;
      readonly stage: "search" | "answer";
      readonly most_usd: number;
    }
  | {
      readonly kind: "answered";
      readonly id: string;
      readonly answer: ResearchAnswer;
      readonly usd: number;
    };

/** Throws before anything is reserved or sent. */
export function cleanQuestion(text: string): string {
  const question = text.trim();
  if (!question || question.length > 4000 || !question.isWellFormed())
    throw Error("Ask one question of up to 4,000 characters");
  return question;
}
export async function ask(options: AskOptions): Promise<AskResult> {
  const question = cleanQuestion(options.question);
  const id = createUuidV7(),
    reservation = options.reserve(id, QUESTION_MOST_USD);
  if (!reservation) return { kind: "refused" };
  const prepared = await prepareAnswer({ ...options, question }).catch(
    () => null,
  );
  if (!prepared) {
    // Vector search always finds something, so finding nothing is a fault too.
    reservation.settle(EMBEDDING_MOST_USD);
    return {
      kind: "failed",
      id,
      stage: "search",
      most_usd: EMBEDDING_MOST_USD,
    };
  }
  let bytes: Uint8Array | undefined;
  try {
    bytes = await options.send(prepared.body, AbortSignal.timeout(180_000));
    const { envelope, bound } = projectResearchGatewayCandidate(
        bytes,
        prepared.request,
      ),
      usd = envelope.reported_pico_usd / 1e12 + EMBEDDING_MOST_USD;
    reservation.settle(usd);
    return { kind: "answered", id, answer: bound.payload, usd };
  } catch {
    // Its cost is unknown, so the whole reservation stays counted. No retry.
    if (bytes) options.keepUnusable(id, bytes);
    return { kind: "failed", id, stage: "answer", most_usd: QUESTION_MOST_USD };
  }
}

const STATUS: Record<ResearchAnswer["status"], string> = {
  supported: "Answer",
  partial: "Partial answer",
  insufficient: "The passages found don’t answer this",
};
/** Plain text for a terminal: the answer, then each source with its author, publisher and year, so editions differ. */
export function formatAnswer(answer: ResearchAnswer): string {
  const passages = answer.citations.filter((c) => c.kind === "pdf_passage"),
    order: string[] = [],
    // Numbered as the reader meets them.
    number = (id: string) => {
      if (!order.includes(id)) order.push(id);
      return `[${order.indexOf(id) + 1}]`;
    },
    // Book text and model output are untrusted: no escape codes reach the terminal.
    plain = (text: string) => text.replace(/(?!\n)\p{Cc}/gu, ""),
    statements = answer.statements.map((statement) => {
      // The model sometimes writes its own labels for passages and books.
      const text = statement.text
          .replace(
            /\bpassages? ?((?:10|[1-9])\b(?:(?:, and |, | and | or )(?:10|[1-9])\b)*)/gi,
            (_, list: string) =>
              list.replace(/\d+/g, (n) =>
                passages.some((c) => c.id === `passage${n}`)
                  ? number(`passage${n}`)
                  : `passage ${n}`,
              ),
          )
          // Without a space: "book 4" is a real part of a work, "book4" is the engine's own label.
          .replace(/\bbook(3[0-2]|[12]\d|[1-9])\b/gi, (name, n) => {
            const cited = passages.find((c) => c.book_handle === `book${n}`);
            return cited ? `“${researchBookSummary(cited.book)}”` : name;
          }),
        cites = statement.evidence_ids
          .filter((id) => passages.some((c) => c.id === id))
          .map(number);
      return plain([text, ...cites].join(" "));
    }),
    sources = order.map((id, i) => {
      const { book, extraction, ...c } = passages.find((p) => p.id === id)!,
        start = c.physical_pdf_page_start,
        end = c.physical_pdf_page_end;
      return plain(
        `[${i + 1}] ${researchBookSummary(book)}, PDF ${start === end ? `page ${start}` : `pages ${start}–${end}`}${extraction === "unverified_ocr" ? " (scanned text, may contain errors)" : ""}`,
      );
    });
  return [
    `${STATUS[answer.status]}:`,
    ...statements,
    ...(answer.issues.some((issue) => issue.kind === "conflict")
      ? ["The model reports that these sources disagree."]
      : []),
    ...(sources.length ? [`Sources:\n${sources.join("\n")}`] : []),
    "Written by an AI from the passages it was given. No expert has checked it, so look at the pages it cites.",
  ].join("\n\n");
}
