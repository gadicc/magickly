/** Answers each question with both setups under one spending cap. No files or ambient keys; the caller supplies every port. */
import {
  RESEARCH_PASSAGE_LIMIT,
  type ResearchAnswer,
  researchQueryOutcomeAnswer,
} from "../../../src/chat-research/answer";
import {
  prepareResearchEvidence,
  type ResearchCatalog,
  ungrantedResearchCatalogPolicy,
} from "../../../src/chat-research/answerProvenance";
import { RESEARCH_OPERATION_TIMEOUT_MS } from "../../../src/chat-research/boundedWork";
import { projectResearchGatewayCandidate } from "../../../src/chat-research/gatewayResponse";
import { formatResearchHistoryCandidate } from "../../../src/chat-research/historyCandidate";
import {
  type FrozenResearchModelRequest,
  freezeResearchModelRequest,
  inspectFrozenResearchModelRequest,
  RESEARCH_OUTPUT_TOKEN_LIMIT,
} from "../../../src/chat-research/modelRequest";
import {
  RESEARCH_INPUT_PICO_PER_TOKEN,
  RESEARCH_INPUT_TOKEN_OVERHEAD,
  RESEARCH_OUTPUT_PICO_PER_TOKEN,
} from "../../../src/chat-research/pricing";
import { prepareResearchQuery } from "../../../src/chat-research/query";
import type { ResearchRetrievalOptions } from "../../../src/chat-research/retrieval";
import { createUuidV7 } from "../../../src/lib/ids";
import { SETUPS, type Setup, type TrialAnswer } from "./review.mts";

export interface TrialQuestion {
  readonly id: string;
  readonly question: string;
}
export interface LedgerRow {
  readonly question_id: string;
  readonly setup: Setup;
  readonly outcome:
    | "planned"
    | "answered"
    | "found nothing"
    | "search or request failed"
    | "no usable answer; cost unknown"
    | "excluded: spending cap";
  readonly most_usd?: number;
  readonly usd?: number;
  /** False when the engine would decline a follow-up because this answer is too long to quote. */
  readonly follow_up_possible?: boolean;
}
export interface TrialOptions {
  readonly catalog: ResearchCatalog;
  readonly search: Readonly<Record<Setup, ResearchRetrievalOptions["search"]>>;
  readonly materialize: ResearchRetrievalOptions["materialize"];
  readonly describe: (unitId: string) => { book: string; pages: string };
  readonly questions: readonly TrialQuestion[];
  /** Absent for a plan: only the keyword setup is prepared, because vectors need a paid search. */
  readonly live?: {
    readonly capPico: number;
    /** One paid attempt. Must save the bytes before returning them. */
    readonly send: (
      name: string,
      body: string,
      signal: AbortSignal,
    ) => Promise<Uint8Array>;
  };
}
type Prepared =
  | {
      kind: "request";
      request: FrozenResearchModelRequest;
      body: string;
      most: number;
      passages: TrialAnswer["passages"];
    }
  | { kind: "nothing" }
  | { kind: "failed" };
const usd = (pico: number) => pico / 1e12;

export function checkQuestions(questions: readonly TrialQuestion[]) {
  if (
    !questions.length ||
    new Set(questions.map((q) => q.id)).size !== questions.length ||
    // IDs become file names after a paid call.
    questions.some(
      (q) =>
        typeof q.id !== "string" ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(q.id) ||
        !q.question?.trim(),
    )
  )
    throw Error(
      "Each question needs text and a unique ID of letters, digits, _ or -",
    );
}
export async function runTrial(options: TrialOptions) {
  const { catalog, live } = options;
  checkQuestions(options.questions);
  if (live && !(live.capPico > 0 && live.capPico <= 10e12))
    throw Error("A spending cap of $10 or less is required");
  const source_ids = ungrantedResearchCatalogPolicy(catalog).sources.map(
      (source) => source.source_id,
    ),
    subject = {
      kind: "user" as const,
      user_id: createUuidV7(),
      session_id: createUuidV7(),
    },
    answers: TrialAnswer[] = [],
    ledger: LedgerRow[] = [];
  /** `reserved` is the most that unsettled calls could cost; `spent` is what the Gateway reported. */
  let reserved = 0,
    spent = 0,
    stopped = false;
  // Both setups get the same number of passages, so only the search differs.
  const prepare = async (q: TrialQuestion, setup: Setup): Promise<Prepared> => {
    try {
      const signal = AbortSignal.timeout(RESEARCH_OPERATION_TIMEOUT_MS),
        hits = await options.search[setup](
          {
            catalog_revision: catalog.revision,
            query: q.question,
            source_ids,
            limit: 32,
          },
          signal,
        );
      if (!hits.length) return { kind: "nothing" };
      const selected = await options.materialize(
          {
            catalog_revision: catalog.revision,
            unit_ids: hits
              .slice(0, RESEARCH_PASSAGE_LIMIT)
              .map((hit) => hit.unit_id),
          },
          signal,
        ),
        request = freezeResearchModelRequest(
          prepareResearchQuery(
            prepareResearchEvidence(catalog, {
              subject,
              expires_at_ms: Date.now() + 3_600_000,
              question: q.question,
              outcome: "ready",
              inspected_source_ids: source_ids,
              selected: [...selected],
            }),
            { mode: "passage" },
          ),
          createUuidV7(),
        ),
        body = inspectFrozenResearchModelRequest(request).body_json;
      return {
        kind: "request",
        request,
        body,
        // A token is at least a byte, so a call cannot exceed this at the checked prices.
        most:
          (Buffer.byteLength(body) + RESEARCH_INPUT_TOKEN_OVERHEAD) *
            RESEARCH_INPUT_PICO_PER_TOKEN +
          RESEARCH_OUTPUT_TOKEN_LIMIT * RESEARCH_OUTPUT_PICO_PER_TOKEN,
        passages: selected.map((unit) => ({
          ...options.describe(unit.unit_id),
          ...unit,
        })),
      };
    } catch {
      return { kind: "failed" };
    }
  };
  const settle = async (q: TrialQuestion, setup: Setup, item: Prepared) => {
    const row = { question_id: q.id, setup },
      record = (
        answer: ResearchAnswer | null,
        passages: TrialAnswer["passages"] = [],
      ) =>
        answers.push({
          question_id: q.id,
          question: q.question,
          setup,
          passages,
          answer,
        });
    if (item.kind === "nothing") {
      // What the engine tells a reader when it finds nothing. Free, and may be the right answer.
      ledger.push({ ...row, outcome: "found nothing" });
      record(researchQueryOutcomeAnswer(createUuidV7(), "no_evidence"));
      return;
    }
    if (item.kind === "failed") {
      // A reader would get an error, so it counts against this setup rather than vanishing.
      ledger.push({ ...row, outcome: "search or request failed" });
      record(null);
      return;
    }
    const most_usd = usd(item.most);
    try {
      const bytes = await live!.send(
          `${q.id}-${setup}`,
          item.body,
          AbortSignal.timeout(180_000),
        ),
        { envelope, bound } = projectResearchGatewayCandidate(
          bytes,
          item.request,
        );
      reserved -= item.most;
      spent += envelope.reported_pico_usd;
      ledger.push({
        ...row,
        outcome: "answered",
        most_usd,
        usd: usd(envelope.reported_pico_usd),
        follow_up_possible:
          formatResearchHistoryCandidate(q.question, bound.payload) !== null,
      });
      record(bound.payload, item.passages);
    } catch {
      // Its cost is unknown, so the whole reservation stays counted. No retry.
      ledger.push({
        ...row,
        outcome: "no usable answer; cost unknown",
        most_usd,
      });
      record(null, item.passages);
    }
  };
  const ask = async (q: TrialQuestion) => {
    if (!live) {
      const item = await prepare(q, "keyword");
      ledger.push({
        question_id: q.id,
        setup: "keyword",
        ...(item.kind === "request"
          ? { outcome: "planned", most_usd: usd(item.most) }
          : {
              outcome:
                item.kind === "nothing"
                  ? "found nothing"
                  : "search or request failed",
            }),
      });
      return;
    }
    const exclude = () => {
      stopped = true;
      for (const setup of SETUPS)
        ledger.push({
          question_id: q.id,
          setup,
          outcome: "excluded: spending cap",
        });
    };
    // Checked before the paid search too, so nothing more leaves once the cap is reached.
    if (stopped) return exclude();
    const items = await Promise.all(SETUPS.map((setup) => prepare(q, setup))),
      most = items.reduce(
        (sum, item) => sum + (item.kind === "request" ? item.most : 0),
        0,
      );
    // Both or neither: a question is never answered by one setup only.
    if (stopped || spent + reserved + most > live.capPico) return exclude();
    reserved += most;
    await Promise.all(SETUPS.map((setup, i) => settle(q, setup, items[i])));
  };
  const queue = [...options.questions];
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift())
        await ask(next);
    }),
  );
  return {
    answers,
    ledger,
    spentUsd: usd(spent),
    unknownUpToUsd: usd(reserved),
    stoppedAtCap: stopped,
  };
}
/** What happened to every question, by setup, so exclusions and failures are never hidden. */
export function countOutcomes(ledger: readonly LedgerRow[]) {
  const counts: Record<string, Partial<Record<Setup, number>>> = {};
  for (const { outcome, setup, follow_up_possible } of ledger) {
    const add = (name: string) => {
      counts[name] ??= {};
      counts[name][setup] = (counts[name][setup] ?? 0) + 1;
    };
    add(outcome);
    if (follow_up_possible === false) add("answered, too long for a follow-up");
  }
  return counts;
}
