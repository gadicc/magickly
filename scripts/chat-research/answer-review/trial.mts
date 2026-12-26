/** Command line for a private answer trial over local files. Sends nothing without --live. See README.md. */
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { compileResearchCorpusBundle } from "../../../src/chat-research/corpusBundle";
import {
  createResearchDenseSearch,
  createResearchQueryEmbedder,
} from "../../../src/chat-research/dense";
import { RESEARCH_GATEWAY_ENDPOINT } from "../../../src/chat-research/gatewayCapture";
import {
  parseResearchPriceCatalog,
  RESEARCH_PRICE_CATALOG_URL,
} from "../../../src/chat-research/pricing";
import { blindPackets, parseJudgments, reviewPage, tally } from "./review.mts";
import {
  checkQuestions,
  countOutcomes,
  runTrial,
  type TrialQuestion,
} from "./run.mts";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    corpus: { type: "string" },
    vectors: { type: "string" },
    questions: { type: "string" },
    output: { type: "string" },
    "max-usd": { type: "string" },
    live: { type: "boolean", default: false },
  },
});
const need = (name: "corpus" | "vectors" | "questions" | "output") => {
  const value = args[name];
  if (!value) throw Error(`--${name} required`);
  return resolve(value);
};
const output = need("output"),
  read = (name: string) => JSON.parse(readFileSync(join(output, name), "utf8")),
  save = (name: string, value: unknown) =>
    writeFileSync(
      join(output, name),
      typeof value === "string" ? value : `${JSON.stringify(value, null, 1)}\n`,
      { mode: 0o600, flag: "wx" },
    );

async function run() {
  const apiKey = process.env.AI_GATEWAY_API_KEY ?? "";
  if (args.live && !apiKey) throw Error("AI_GATEWAY_API_KEY required");
  const directory = need("corpus"),
    file = (name: string) => readFileSync(join(directory, name), "utf8"),
    corpus = compileResearchCorpusBundle({
      manifestSha256: basename(directory),
      manifest: file("manifest.json"),
      catalog: file("catalog.json"),
      units: file("units.jsonl"),
    }),
    { sources } = JSON.parse(file("catalog.json")) as {
      sources: {
        book: { title: string };
        units: { id: string; page_start: number; page_end: number }[];
      }[];
    },
    described = new Map(
      sources.flatMap(({ book, units }) =>
        units.map(({ id, page_start: start, page_end: end }) => [
          id,
          {
            book: book.title,
            pages:
              start === end ? `PDF page ${start}` : `PDF pages ${start}–${end}`,
          },
        ]),
      ),
    ),
    questions = readFileSync(need("questions"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as TrialQuestion),
    vector = createResearchDenseSearch(
      corpus.catalog,
      readFileSync(need("vectors")),
      // A plan never searches by vector, so this key is never sent.
      createResearchQueryEmbedder({ apiKey: apiKey || "unused-in-a-plan" }),
    );
  checkQuestions(questions);
  if (args.live)
    // The cap rests on these prices: this throws if the Gateway now lists others.
    parseResearchPriceCatalog(
      new Uint8Array(
        await (
          await fetch(RESEARCH_PRICE_CATALOG_URL, {
            signal: AbortSignal.timeout(20_000),
          })
        ).arrayBuffer(),
      ),
    );
  // Before any paid work: an existing directory stops the run, so two trials never mix.
  mkdirSync(output, { mode: 0o700 });
  const result = await runTrial({
    catalog: corpus.catalog,
    search: { keyword: corpus.search, vector },
    materialize: corpus.materialize,
    describe: (id) => described.get(id)!,
    questions,
    live: args.live
      ? {
          capPico: Number(args["max-usd"]) * 1e12,
          async send(name, body, signal) {
            const response = await fetch(RESEARCH_GATEWAY_ENDPOINT, {
                method: "POST",
                headers: {
                  authorization: `Bearer ${apiKey}`,
                  "content-type": "application/json",
                },
                body,
                signal,
                redirect: "error",
              }),
              bytes = new Uint8Array(await response.arrayBuffer());
            // Keep what was paid for before judging whether it is usable.
            save(`response-${name}.json`, new TextDecoder().decode(bytes));
            return bytes;
          },
        }
      : undefined,
  });
  save("ledger.json", result.ledger);
  if (args.live) {
    const seed = randomBytes(16).toString("hex");
    save("answers.json", result.answers);
    save("seed.json", { seed });
    save("packets.json", blindPackets(result.answers, seed));
  }
  console.table(countOutcomes(result.ledger));
  console.log(
    JSON.stringify(
      args.live
        ? {
            spent_usd: result.spentUsd,
            unknown_up_to_usd: result.unknownUpToUsd,
            stopped_at_cap: result.stoppedAtCap,
          }
        : {
            keyword_setup_at_most_usd: result.ledger.reduce(
              (sum, row) => sum + (row.most_usd ?? 0),
              0,
            ),
          },
    ),
  );
}
function review() {
  const packets = read("packets.json"),
    judgments = parseJudgments(read("judgments.json"), packets);
  save("review.html", reviewPage(packets, judgments));
  console.log(join(output, "review.html"));
}
function report() {
  const { seed } = read("seed.json"),
    judgments = parseJudgments(read("judgments.json"), read("packets.json"));
  console.table(countOutcomes(read("ledger.json")));
  console.table(tally(judgments, seed, read("decisions.json")));
}
const commands = { run, review, report },
  command = commands[positionals[0] as keyof typeof commands];
if (!command) throw Error("Use: run, review or report");
await command();
