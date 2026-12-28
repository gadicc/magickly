/** What the answer trial and the local ask command have in common: the books, one request, one paid call. */

import { RESEARCH_PASSAGE_LIMIT } from "../../src/chat-research/answer";
import type { ResearchCatalog } from "../../src/chat-research/answerProvenance";
import {
  prepareResearchEvidence,
  ungrantedResearchCatalogPolicy,
} from "../../src/chat-research/answerProvenance";
import { RESEARCH_OPERATION_TIMEOUT_MS } from "../../src/chat-research/boundedWork";
import { RESEARCH_GATEWAY_ENDPOINT } from "../../src/chat-research/gatewayCapture";
import {
  type FrozenResearchModelRequest,
  freezeResearchModelRequest,
  inspectFrozenResearchModelRequest,
  RESEARCH_OUTPUT_TOKEN_LIMIT,
  RESEARCH_REQUEST_BYTE_LIMIT,
} from "../../src/chat-research/modelRequest";
import {
  parseResearchPriceCatalog,
  RESEARCH_INPUT_PICO_PER_TOKEN,
  RESEARCH_INPUT_TOKEN_OVERHEAD,
  RESEARCH_OUTPUT_PICO_PER_TOKEN,
  RESEARCH_PRICE_CATALOG_URL,
} from "../../src/chat-research/pricing";
import { prepareResearchQuery } from "../../src/chat-research/query";
import {
  RESEARCH_SEARCH_PASSAGES,
  type ResearchRetrievalOptions,
} from "../../src/chat-research/retrieval";
import { createUuidV7 } from "../../src/lib/ids";

/** A token is at least a byte, so a request of this many bytes cannot cost more at the checked prices. */
export const mostPico = (requestBytes: number) =>
  (requestBytes + RESEARCH_INPUT_TOKEN_OVERHEAD) *
    RESEARCH_INPUT_PICO_PER_TOKEN +
  RESEARCH_OUTPUT_TOKEN_LIMIT * RESEARCH_OUTPUT_PICO_PER_TOKEN;
/** The most any answer can cost: the engine refuses a longer request. */
export const LARGEST_ANSWER_PICO = mostPico(RESEARCH_REQUEST_BYTE_LIMIT);

/**
 * Of the ten passages found, how many come from books the question names. The rest come from every book,
 * because the question may be about more than it names, or the name may have been misread.
 */
const MENTIONED_PASSAGES = 7;

export interface PreparedAnswer {
  readonly request: FrozenResearchModelRequest;
  readonly body: string;
  readonly mostPico: number;
  readonly passages: readonly {
    readonly unit_id: string;
    readonly text: string;
  }[];
}
/**
 * Finds ten passages and builds the engine's own request. Null when the search finds nothing.
 * `books` searches one or two books by source ID, taking the ten equally from each. `mentioned` takes most
 * of the ten from the books a question names, one group for each name. `neighbours` adds up
 * to ten passages beside those found, best first, and leaves out the last of them if the request is too long.
 */
export async function prepareAnswer(options: {
  readonly catalog: ResearchCatalog;
  readonly search: ResearchRetrievalOptions["search"];
  readonly materialize: ResearchRetrievalOptions["materialize"];
  readonly question: string;
  readonly books?: readonly string[];
  readonly mentioned?: readonly (readonly string[])[];
  readonly neighbours?: (unitId: string) => readonly string[];
}): Promise<PreparedAnswer | null> {
  const {
      catalog,
      question,
      books = [],
      mentioned = [],
      neighbours = () => [],
    } = options,
    source_ids = ungrantedResearchCatalogPolicy(catalog).sources.map(
      (source) => source.source_id,
    ),
    signal = AbortSignal.timeout(RESEARCH_OPERATION_TIMEOUT_MS),
    /** Searches each group of books, then lets the groups take turns. */
    best = async (groups: readonly (readonly string[])[], count: number) => {
      const ranked: string[][] = [];
      for (const sources of groups) {
        const hits = await options.search(
          {
            catalog_revision: catalog.revision,
            query: question,
            source_ids: sources,
            limit: 32,
          },
          signal,
        );
        ranked.push(hits.slice(0, count).map((hit) => hit.unit_id));
      }
      return [
        ...new Set(
          Array.from({ length: count }, (_, i) =>
            ranked.flatMap((ids) => ids.slice(i, i + 1)),
          ).flat(),
        ),
      ].slice(0, count);
    },
    found = books.length
      ? await best(
          books.map((id) => [id]),
          RESEARCH_SEARCH_PASSAGES,
        )
      : [
          ...new Set([
            ...(await best(mentioned, MENTIONED_PASSAGES)),
            ...(await best([source_ids], RESEARCH_SEARCH_PASSAGES)),
          ]),
        ].slice(0, RESEARCH_SEARCH_PASSAGES);
  if (!found.length) return null;
  const unit_ids = [
    ...new Set([...found, ...found.flatMap((id) => neighbours(id))]),
  ].slice(0, RESEARCH_PASSAGE_LIMIT);
  let passages = [
    ...(await options.materialize(
      { catalog_revision: catalog.revision, unit_ids },
      signal,
    )),
  ];
  const build = () =>
    freezeResearchModelRequest(
      prepareResearchQuery(
        prepareResearchEvidence(catalog, {
          subject: {
            kind: "user",
            user_id: createUuidV7(),
            session_id: createUuidV7(),
          },
          expires_at_ms: Date.now() + 3_600_000,
          question,
          outcome: "ready",
          inspected_source_ids: source_ids,
          selected: passages,
        }),
        { mode: "passage" },
      ),
      createUuidV7(),
    );
  let request: FrozenResearchModelRequest | undefined;
  while (!request)
    try {
      request = build();
    } catch (error) {
      if (passages.length <= found.length) throw error;
      passages = passages.slice(0, -1);
    }
  const body = inspectFrozenResearchModelRequest(request).body_json;
  return {
    request,
    body,
    mostPico: mostPico(Buffer.byteLength(body)),
    passages,
  };
}
/** Spending limits rest on the recorded prices: this throws if the Gateway now lists others for the answer model. Sends nothing private. */
export async function checkPrices() {
  parseResearchPriceCatalog(
    new Uint8Array(
      await (
        await fetch(RESEARCH_PRICE_CATALOG_URL, {
          signal: AbortSignal.timeout(20_000),
        })
      ).arrayBuffer(),
    ),
  );
}
/** One paid attempt, never retried. */
export async function sendRequest(
  apiKey: string,
  body: string,
  signal: AbortSignal,
) {
  const response = await fetch(RESEARCH_GATEWAY_ENDPOINT, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body,
    signal,
    redirect: "error",
  });
  return new Uint8Array(await response.arrayBuffer());
}
