/** `pnpm chat:ask "…"`: ask the private books on this computer. Refuses until a daily limit exists. See README.md. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadPrivateResearchCorpus } from "../../../src/chat-research/corpusFiles";
import { createResearchQueryEmbedder } from "../../../src/chat-research/dense";
import { requirePrivateRetentionDirectory } from "../../../src/chat-research/privateFiles";
import { checkPrices, sendRequest } from "../shared.mts";
import {
  ask,
  cleanQuestion,
  formatAnswer,
  QUESTION_MOST_USD,
} from "./engine.mts";
import {
  findBooks,
  libraryBooks,
  librarySearch,
  mentionedBooks,
  pageNeighbours,
} from "./library.mts";
import { readLimit, reserve, spentOn } from "./spending.mts";

const stop = (message: string): never => {
    console.error(message);
    process.exit(1);
  },
  usd = (n: number) => `$${n.toFixed(3)}`,
  root = join(userInfo().homedir, ".local/share/magickli/chat-corpus"),
  asks = join(root, "asks"),
  now = new Date(),
  apiKey = process.env.AI_GATEWAY_API_KEY ?? "";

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
    search: librarySearch(
      corpus.catalog,
      vectors,
      // --check never searches, so this stand-in is never sent.
      createResearchQueryEmbedder({ apiKey: apiKey || "unused-in-a-check" }),
    ),
    neighbours: pageNeighbours(
      readFileSync(
        join(root, "datasets", only("datasets"), "primary-passages.jsonl"),
        "utf8",
      ),
      corpus.catalog,
    ),
  };
}
function listBooks() {
  console.log(
    libraryBooks(openLibrary().catalog)
      .map((book) => book.label)
      .sort()
      .join("\n"),
  );
}
function check() {
  const { catalog } = openLibrary(),
    limit = readLimit(asks);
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
}
async function answerQuestion(words: string[], names: string[]) {
  if (!words.length) stop('Usage: pnpm chat:ask "Your question"');
  const question = cleanQuestion(words.join(" ")),
    limit =
      readLimit(asks) ??
      stop(
        "Nothing was sent: no daily limit is set. See scripts/chat-research/ask/README.md.",
      ),
    refuse = () =>
      stop(
        `Your question was not sent: today’s limit of ${usd(limit)} has ${usd(Math.max(0, limit - spentOn(asks, now)))} left, and each question reserves ${usd(QUESTION_MOST_USD)}.`,
      );
  if (!apiKey) stop("Nothing was sent: AI_GATEWAY_API_KEY is not set.");
  // Before even the public price list. The reservation below is what holds the limit.
  if (spentOn(asks, now) + QUESTION_MOST_USD > limit) refuse();
  const library = openLibrary(),
    all = libraryBooks(library.catalog),
    books = findBooks(all, names),
    mentioned = books.length ? [] : mentionedBooks(all, question);
  if (books.length)
    console.log(
      `Searching only:\n${books.map((book) => `  ${book.label}`).join("\n")}\n`,
    );
  else if (mentioned.length)
    console.log(
      `Your question names these, so they are searched first:\n${[...new Set(mentioned.flat())].map((book) => `  ${book.label}`).join("\n")}\n`,
    );
  await checkPrices().catch(() =>
    stop(
      "Your question was not sent: the Gateway’s prices could not be read or have changed since they were recorded.",
    ),
  );
  const save = (name: string, value: string | Uint8Array) =>
      writeFileSync(join(asks, name), value, { mode: 0o600, flag: "wx" }),
    result = await ask({
      ...library,
      question,
      books: books.map((book) => book.source_id),
      mentioned: mentioned.map((group) => group.map((book) => book.source_id)),
      reserve: (id, most) => reserve(asks, id, most, now),
      send: (body, signal) => sendRequest(apiKey, body, signal),
      keepUnusable: (id, bytes) => save(`${id}.unusable.json`, bytes),
    });
  if (result.kind === "refused") return refuse();
  if (result.kind === "failed")
    return stop(
      result.stage === "search"
        ? `The search failed. The question may have been sent, but no passages were. Up to ${usd(result.most_usd)} is counted.`
        : `No usable answer came back. Its cost is unknown, so ${usd(result.most_usd)} stays counted today.`,
    );
  console.log(formatAnswer(result.answer));
  save(
    `${result.id}.json`,
    `${JSON.stringify({ at: now.toISOString(), question, books: books.map((book) => book.label), mentioned: mentioned.map((group) => group.map((book) => book.label)), usd: result.usd, answer: result.answer }, null, 1)}\n`,
  );
  console.log(
    `\nCost about ${usd(result.usd)}. Used today ${usd(spentOn(asks, now))} of ${usd(limit)}.`,
  );
}
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      book: { type: "string", multiple: true, default: [] },
      books: { type: "boolean", default: false },
      check: { type: "boolean", default: false },
    },
  });
  // Owned by this user and closed to everyone else.
  requirePrivateRetentionDirectory(root);
  if (values.check) check();
  else if (values.books) listBooks();
  else await answerQuestion(positionals, values.book);
} catch (error) {
  stop(error instanceof Error ? error.message : "Stopped");
}
