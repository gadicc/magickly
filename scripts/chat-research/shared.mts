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
import type { ResearchRetrievalOptions } from "../../src/chat-research/retrieval";
import { createUuidV7 } from "../../src/lib/ids";

/** A token is at least a byte, so a request of this many bytes cannot cost more at the checked prices. */
export const mostPico = (requestBytes: number) =>
  (requestBytes + RESEARCH_INPUT_TOKEN_OVERHEAD) *
    RESEARCH_INPUT_PICO_PER_TOKEN +
  RESEARCH_OUTPUT_TOKEN_LIMIT * RESEARCH_OUTPUT_PICO_PER_TOKEN;
/** The most any answer can cost: the engine refuses a longer request. */
export const LARGEST_ANSWER_PICO = mostPico(RESEARCH_REQUEST_BYTE_LIMIT);

export interface PreparedAnswer {
  readonly request: FrozenResearchModelRequest;
  readonly body: string;
  readonly mostPico: number;
  readonly passages: readonly {
    readonly unit_id: string;
    readonly text: string;
  }[];
}
/** Finds up to ten passages and builds the engine's own request. Null when the search finds nothing. */
export async function prepareAnswer(options: {
  readonly catalog: ResearchCatalog;
  readonly search: ResearchRetrievalOptions["search"];
  readonly materialize: ResearchRetrievalOptions["materialize"];
  readonly question: string;
}): Promise<PreparedAnswer | null> {
  const { catalog, question } = options,
    source_ids = ungrantedResearchCatalogPolicy(catalog).sources.map(
      (source) => source.source_id,
    ),
    signal = AbortSignal.timeout(RESEARCH_OPERATION_TIMEOUT_MS),
    hits = await options.search(
      {
        catalog_revision: catalog.revision,
        query: question,
        source_ids,
        limit: 32,
      },
      signal,
    );
  if (!hits.length) return null;
  const passages = await options.materialize(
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
          subject: {
            kind: "user",
            user_id: createUuidV7(),
            session_id: createUuidV7(),
          },
          expires_at_ms: Date.now() + 3_600_000,
          question,
          outcome: "ready",
          inspected_source_ids: source_ids,
          selected: [...passages],
        }),
        { mode: "passage" },
      ),
      createUuidV7(),
    ),
    body = inspectFrozenResearchModelRequest(request).body_json;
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
