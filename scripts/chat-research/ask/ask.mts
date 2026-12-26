/** `pnpm chat:ask "…"`: ask the private books on this computer. Refuses until a daily limit exists. See README.md. */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadPrivateResearchCorpus } from "../../../src/chat-research/corpusFiles";
import {
  createResearchDenseSearch,
  createResearchQueryEmbedder,
} from "../../../src/chat-research/dense";
import { requirePrivateRetentionDirectory } from "../../../src/chat-research/privateFiles";
import { checkPrices, sendRequest } from "../shared.mts";
import { ask, formatAnswer, QUESTION_MOST_USD } from "./engine.mts";
import { readLimit, reserve, spentOn } from "./spending.mts";

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: { check: { type: "boolean", default: false } },
  }),
  stop = (message: string): never => {
    console.error(message);
    process.exit(1);
  },
  usd = (n: number) => `$${n.toFixed(3)}`,
  root = join(userInfo().homedir, ".local/share/magickli/chat-corpus"),
  asks = join(root, "asks"),
  now = new Date(),
  question = positionals.join(" ").trim(),
  apiKey = process.env.AI_GATEWAY_API_KEY ?? "",
  limit = readLimit(asks);

// Owned by this user and closed to everyone else.
requirePrivateRetentionDirectory(root);
/** One pinned directory each, so a second corpus or vector file is a decision and never a guess. */
function only(name: string) {
  const found = readdirSync(join(root, name)).filter((entry) =>
    /^[a-f0-9]{64}$/.test(entry),
  );
  return found.length === 1
    ? found[0]
    : stop(
        `Expected one version in ${join(root, name)}, found ${found.length}`,
      );
}
function openLibrary() {
  const corpus = loadPrivateResearchCorpus(
      join(root, "runtime-corpora"),
      only("runtime-corpora"),
    ),
    version = only("search-vectors"),
    vectors = readFileSync(
      join(root, "search-vectors", version, "vectors.bin"),
    );
  if (createHash("sha256").update(vectors).digest("hex") !== version)
    stop("The vector file does not match its name");
  return {
    catalog: corpus.catalog,
    materialize: corpus.materialize,
    search: createResearchDenseSearch(
      corpus.catalog,
      vectors,
      // --check never searches, so this stand-in is never sent.
      createResearchQueryEmbedder({ apiKey: apiKey || "unused-in-a-check" }),
    ),
  };
}
if (args.check) {
  const { catalog } = openLibrary();
  console.log(
    [
      `Vector search is ready: ${catalog.sourceCount} books, ${catalog.unitCount} passages.`,
      limit === null
        ? "No daily limit is set, so questions are refused."
        : `Daily limit ${usd(limit)}, used today ${usd(spentOn(asks, now))}.`,
      `Each question first reserves ${usd(QUESTION_MOST_USD)}, the most it could cost.`,
      "Nothing was sent.",
    ].join("\n"),
  );
} else {
  if (!question) stop('Usage: pnpm chat:ask "Your question"');
  if (limit === null)
    stop(
      `Nothing was sent: no daily limit is set. See scripts/chat-research/ask/README.md.`,
    );
  if (!apiKey) stop("Nothing was sent: AI_GATEWAY_API_KEY is not set.");
  const library = openLibrary();
  await checkPrices().catch(() =>
    stop(
      "Nothing was sent: the Gateway’s prices could not be read or have changed since they were recorded.",
    ),
  );
  mkdirSync(asks, { recursive: true, mode: 0o700 });
  const save = (name: string, value: string | Uint8Array) =>
      writeFileSync(join(asks, name), value, { mode: 0o600, flag: "wx" }),
    result = await ask({
      ...library,
      question,
      reserve: (id, most) => reserve(asks, id, most, now),
      send: (body, signal) => sendRequest(apiKey, body, signal),
      keepUnusable: (id, bytes) => save(`${id}.unusable.json`, bytes),
    });
  if (result.kind === "refused")
    stop(
      `Nothing was sent: today’s limit of ${usd(limit!)} has ${usd(Math.max(0, limit! - spentOn(asks, now)))} left, and each question reserves ${usd(QUESTION_MOST_USD)}.`,
    );
  else if (result.kind === "failed")
    stop(
      result.stage === "search"
        ? "The search failed, so no passages were sent. Try again."
        : `No usable answer came back. Its cost is unknown, so ${usd(result.most_usd)} stays counted today.`,
    );
  else {
    save(
      `${result.id}.json`,
      `${JSON.stringify({ at: now.toISOString(), question, usd: result.usd, answer: result.answer }, null, 1)}\n`,
    );
    console.log(
      `${formatAnswer(result.answer)}\n\nCost ${usd(result.usd)}. Used today ${usd(spentOn(asks, now))} of ${usd(limit!)}.`,
    );
  }
}
