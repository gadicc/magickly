import { expect, it, vi } from "vitest";
import { encodeVectorArtifact } from "@/search/embeddings/artifact";
import { compileResearchCatalog } from "./answerProvenance";
import {
  createResearchDenseSearch,
  createResearchQueryEmbedder,
  RESEARCH_EMBEDDING_PROFILE,
} from "./dense";
import { queryFixture, querySha } from "./query.fixture";
import {
  RESEARCH_RETRIEVAL_ERROR,
  type ResearchSearchRequest,
} from "./retrieval";

vi.mock("server-only", () => ({}));
const { dimensions, key } = RESEARCH_EMBEDDING_PROFILE,
  texts = ["Synthetic dawn.", "Synthetic dusk.", "Synthetic noon."],
  f = queryFixture({ texts }),
  active = () => new AbortController().signal;
/** A unit vector whose first two values are the cosine and sine of `degrees`. */
const at = (degrees: number) => {
  const vector = new Array<number>(dimensions).fill(0);
  vector[0] = Math.cos((degrees * Math.PI) / 180);
  vector[1] = Math.sin((degrees * Math.PI) / 180);
  return vector;
};
const bytes = (vector: readonly number[]) => {
  const buffer = Buffer.alloc(vector.length * 4);
  vector.forEach((value, i) => {
    buffer.writeFloatLE(value, i * 4);
  });
  return buffer;
};
const rows = (angles = [60, 10, 180]) =>
  texts.map((text, i) => [querySha(text), bytes(at(angles[i]))] as const);
const artifact = (entries = rows(), profile: string = key) =>
  encodeVectorArtifact(profile, dimensions, entries);
const request = (
  overrides: Partial<ResearchSearchRequest> = {},
): ResearchSearchRequest => ({
  catalog_revision: f.catalog.revision,
  source_ids: ["source1", "source2", "source3"],
  query: "When is it dark?",
  limit: 32,
  ...overrides,
});
const denied = (work: () => unknown) =>
  expect(async () => work()).rejects.toThrow(RESEARCH_RETRIEVAL_ERROR);

it("ranks every allowed unit by cosine, with scores the retrieval contract accepts", async () => {
  const embedQuery = vi.fn(async () => at(0)),
    search = createResearchDenseSearch(f.catalog, artifact(), embedQuery),
    hits = await search(request(), active());
  expect(hits.map((hit) => hit.unit_id)).toEqual(["unit2", "unit1", "unit3"]);
  expect(hits[1].score).toBeCloseTo(1.5, 5);
  expect(hits[2].score).toBeGreaterThan(0);
  expect(embedQuery).toHaveBeenCalledExactlyOnceWith(
    "When is it dark?",
    expect.any(AbortSignal),
  );
  expect(
    (await search(request({ source_ids: ["source1"] }), active())).map(
      (hit) => hit.unit_id,
    ),
  ).toEqual(["unit1"]);
});
it("finds rows by text hash, not position, and owns its bytes", async () => {
  const shifted = Buffer.concat([
      Buffer.alloc(1),
      artifact([...rows()].reverse()),
    ]).subarray(1),
    search = createResearchDenseSearch(f.catalog, shifted, async () => at(0));
  shifted.fill(0);
  expect((await search(request(), active()))[0].unit_id).toBe("unit2");
});
it("normalizes the question's vector and breaks ties by unit ID", async () => {
  // The catalog sorts by source, so the first source gets the last unit ID.
  const input = structuredClone(f.input);
  input.sources[0].units[0].id = "unit3";
  input.sources[2].units[0].id = "unit1";
  const catalog = compileResearchCatalog(input),
    search = createResearchDenseSearch(
      catalog,
      artifact(rows([20, 20, 20])),
      async () => at(0).map((value) => value * 7),
    ),
    hits = await search(
      request({ catalog_revision: catalog.revision }),
      active(),
    );
  expect(hits.map((hit) => hit.unit_id)).toEqual(["unit1", "unit2", "unit3"]);
  expect(hits[0].score).toBeCloseTo(1 + Math.cos(Math.PI / 9), 5);
});
it("refuses vectors that do not cover the catalog exactly", async () => {
  const build = (value: Buffer) => () =>
      createResearchDenseSearch(f.catalog, value, async () => at(0)),
    extra = [querySha("Unregistered"), bytes(at(0))] as const,
    changed = (vector: number[]) => [
      ...rows().slice(1),
      [querySha(texts[0]), bytes(vector)] as const,
    ];
  await denied(build(artifact(rows().slice(1))));
  await denied(build(artifact([...rows(), extra])));
  await denied(build(artifact(rows(), "gemini-embedding-2-768-search-v1")));
  await denied(build(artifact(changed(at(0).map((value) => value * 2)))));
  await denied(build(artifact(changed(at(0).map(() => Number.NaN)))));
  await denied(build(Buffer.from("not an artifact")));
});
it("refuses an unusable request before sending the question anywhere", async () => {
  const embedQuery = vi.fn(async () => at(0)),
    search = createResearchDenseSearch(f.catalog, artifact(), embedQuery);
  for (const change of [
    { catalog_revision: "a".repeat(64) },
    { source_ids: ["unknown"] },
    { source_ids: [] },
    { source_ids: ["source1", "source1"] },
    { query: "   " },
    { query: "x".repeat(4001) },
  ])
    await denied(() => search(request(change), active()));
  await expect(search(request(), AbortSignal.abort())).rejects.toThrow();
  expect(embedQuery).not.toHaveBeenCalled();
});
it("stops when cancelled while the question is being embedded", async () => {
  const controller = new AbortController(),
    search = createResearchDenseSearch(f.catalog, artifact(), async () => {
      controller.abort();
      return at(0);
    });
  await expect(search(request(), controller.signal)).rejects.toThrow();
});
it("rejects a question vector from another space", async () => {
  for (const vector of [[1, 0], at(0).map(() => 0), at(0).map(() => Infinity)])
    await expect(
      createResearchDenseSearch(
        f.catalog,
        artifact(),
        async () => vector,
      )(request(), active()),
    ).rejects.toThrow();
});
it("sends one prefixed question to the pinned provider and hides provider errors", async () => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  let status = 200;
  const fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json(
      status === 200
        ? { embeddings: [at(0)], usage: { tokens: 9 } }
        : { error: { message: "Bad question: When is it dark?" } },
      { status },
    );
  });
  const embedQuery = createResearchQueryEmbedder({
    apiKey: "synthetic-key",
    fetch: fetch as typeof globalThis.fetch,
  });
  expect(await embedQuery("When is it dark?", active())).toEqual(at(0));
  expect(JSON.stringify(sent[0].body)).toContain(
    "task: search result | query: When is it dark?",
  );
  expect(sent[0].body.providerOptions).toMatchObject({
    gateway: { only: ["google"] },
  });
  expect(JSON.stringify(sent[0].body)).toContain("768");
  status = 500;
  await expect(embedQuery("When is it dark?", active())).rejects.toThrow(
    /^Private research retrieval unavailable$/,
  );
  // One request each: no retry of a paid call.
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(() => createResearchQueryEmbedder({ apiKey: "" })).toThrow(
    RESEARCH_RETRIEVAL_ERROR,
  );
});
