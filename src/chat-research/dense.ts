/** Inactive local vector search over exact registered text. The question leaves this process only through the supplied embedder. */
import "server-only";
import { setImmediate } from "node:timers/promises";
import { createGateway, embed } from "ai";
import { parseVectorArtifact } from "@/search/embeddings/artifact";
import { unitVector } from "@/search/embeddings/profiles";
import {
  inspectResearchCatalogUnit,
  type ResearchCatalog,
  researchCatalogUnitIds,
  ungrantedResearchCatalogPolicy,
} from "./answerProvenance";
import {
  RESEARCH_RETRIEVAL_ERROR,
  RESEARCH_RETRIEVAL_LIMIT,
  type ResearchRetrievalHit,
  type ResearchSearchRequest,
} from "./retrieval";

/**
 * One embedding space. Passage vectors were requested at 3,072 dimensions and shortened, which this
 * model is trained to allow; a question must use the same model, prefix and length.
 */
export const RESEARCH_EMBEDDING_PROFILE = Object.freeze({
  key: "gemini-embedding-2-768-research-v1",
  model: "google/gemini-embedding-2",
  provider: "google",
  dimensions: 768,
  queryPrefix: "task: search result | query: ",
  documentPrefix: "title: none | text: ",
});
const fail = (): never => {
  throw Error(RESEARCH_RETRIEVAL_ERROR);
};
/** Returns the question's vector in the profile's space. A paid port must reserve its own budget. */
export type ResearchQueryEmbedder = (
  query: string,
  signal: AbortSignal,
) => Promise<readonly number[]>;

/** One paid Gateway call for each question, pinned to the provider that made the passage vectors. No retry, cache or ambient key. */
export function createResearchQueryEmbedder(options: {
  readonly apiKey: string;
  readonly fetch?: typeof fetch;
}): ResearchQueryEmbedder {
  if (!options.apiKey) fail();
  const profile = RESEARCH_EMBEDDING_PROFILE,
    gateway = createGateway({ apiKey: options.apiKey, fetch: options.fetch });
  return async (query, signal) => {
    try {
      const { embedding } = await embed({
        model: gateway.embeddingModel(profile.model),
        value: profile.queryPrefix + query,
        dimensions: profile.dimensions,
        maxRetries: 0,
        abortSignal: signal,
        providerOptions: {
          gateway: { only: [profile.provider] },
        },
      });
      return embedding;
    } catch {
      // Provider errors can quote the question.
      return fail();
    }
  };
}

/**
 * Exhaustive cosine search. Artifact rows are keyed by the SHA-256 of each unit's registered text, so a
 * row can never score a different text; a missing or unused row refuses the whole artifact. Scores are
 * `1 + cosine`, kept positive for the retrieval contract. They are not confidence.
 */
export function createResearchDenseSearch(
  catalog: ResearchCatalog,
  artifactBytes: Buffer,
  embedQuery: ResearchQueryEmbedder,
) {
  try {
    const { dimensions, key } = RESEARCH_EMBEDDING_PROFILE,
      artifact = parseVectorArtifact(artifactBytes),
      policy = ungrantedResearchCatalogPolicy(catalog),
      sources = new Set(policy.sources.map((source) => source.source_id));
    if (
      artifact.profile !== key ||
      artifact.dimensions !== dimensions ||
      typeof embedQuery !== "function"
    )
      fail();
    // Own an aligned copy: callers cannot change it, and a Buffer slice may start at any byte.
    const matrix = new Float32Array(artifact.keys.length * dimensions),
      view = new DataView(
        artifact.matrix.buffer,
        artifact.matrix.byteOffset,
        artifact.matrix.byteLength,
      );
    for (let i = 0; i < matrix.length; i++)
      matrix[i] = view.getFloat32(i * 4, true);
    for (let start = 0; start < matrix.length; start += dimensions) {
      let square = 0;
      for (let d = 0; d < dimensions; d++) square += matrix[start + d] ** 2;
      // Also rejects NaN and infinities.
      if (!(Math.abs(square - 1) < 1e-3)) fail();
    }
    const rowOf = new Map(artifact.keys.map((hash, i) => [hash, i])),
      used = new Set<number>(),
      units = researchCatalogUnitIds(catalog).map((unit_id) => {
        const unit = inspectResearchCatalogUnit(catalog, unit_id),
          row = rowOf.get(unit.text_sha256);
        if (row === undefined) return fail();
        used.add(row);
        return { unit_id, source_id: unit.source_id, row };
      });
    if (units.length !== catalog.unitCount || used.size !== rowOf.size) fail();
    return async (
      request: ResearchSearchRequest,
      signal: AbortSignal,
    ): Promise<ResearchRetrievalHit[]> => {
      const check = () => {
        signal.throwIfAborted();
        if (request.catalog_revision !== catalog.revision) fail();
      };
      check();
      if (
        request.limit !== RESEARCH_RETRIEVAL_LIMIT ||
        typeof request.query !== "string" ||
        request.query.length > 4000 ||
        !request.query.trim() ||
        !request.query.isWellFormed() ||
        !Array.isArray(request.source_ids) ||
        !request.source_ids.length ||
        new Set(request.source_ids).size !== request.source_ids.length ||
        request.source_ids.some((id) => !sources.has(id))
      )
        fail();
      const allowed = new Set(request.source_ids),
        query = Float32Array.from(
          unitVector(await embedQuery(request.query, signal), dimensions),
        ),
        hits: ResearchRetrievalHit[] = [];
      for (const [i, unit] of units.entries()) {
        if (i % 2048 === 0) {
          await setImmediate();
          check();
        }
        if (!allowed.has(unit.source_id)) continue;
        const start = unit.row * dimensions;
        let cosine = 0;
        for (let d = 0; d < dimensions; d++)
          cosine += matrix[start + d] * query[d];
        hits.push({
          unit_id: unit.unit_id,
          score: Math.max(Number.MIN_VALUE, 1 + cosine),
        });
      }
      hits.sort(
        (a, b) =>
          b.score - a.score ||
          (a.unit_id < b.unit_id ? -1 : a.unit_id > b.unit_id ? 1 : 0),
      );
      check();
      return hits.slice(0, RESEARCH_RETRIEVAL_LIMIT);
    };
  } catch {
    return fail();
  }
}
