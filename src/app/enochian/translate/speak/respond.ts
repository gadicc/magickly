import { STYLES, type StyleId } from "@/app/enochian/pronunciation/rules";
import {
  isMp3,
  joinMp3,
  partsOf,
  phraseInput,
} from "@/app/enochian/pronunciation/voice/phrase";
import { VOICES, type Voice } from "@/app/enochian/pronunciation/voice/voices";
import { boundedText } from "@/lib/boundedText";
import { isSameOrigin } from "@/lib/sameOrigin";
import {
  type Bucket,
  clientBucket,
  dailyUsageLeft,
  poolBucket,
  refusalHeaders,
  reserveTogether,
  returnDailyUsage,
  usageDay,
  userSubject,
} from "@/limits/counters";
import {
  ANONYMOUS_POOL,
  CHAT_USER,
  READING_CLIENT,
  SPEAK_POOL,
} from "@/limits/policies";
import type { ReadingDatabase } from "../reading/database.ts";
import { speakingOff } from "../reading/ledger.ts";
import { callError } from "../reading/model.ts";
import {
  chargedUnits,
  MAX_BODY_BYTES,
  PART_WORDS,
  parseRun,
  REFUSAL_STATUS,
  type Run,
  type SpeakRefusal,
  UNITS_HEADER,
} from "./run.ts";

/**
 * `POST /api/enochian/speak` (plan 116, §3): the translator's Enochian read
 * aloud in one render a part. In order: same-origin only; the JSON body
 * (`SpeakBody`, a known voice and style and a run `parseRun` takes); the
 * switch (§4); the reader; the reader's units (one plus one per 25 words,
 * and at least one per `CHARS_PER_UNIT` characters sent) and the site's
 * characters, reserved in one statement; then every part at once, joined into one
 * MP3 (§5). Nothing is stored (§6).
 *
 * A part refused by the provider before generating (401, 403, 404, 429)
 * cost nothing; any other failure may have, and stays counted. When no
 * part was generated, everything reserved goes back, in one transaction,
 * and the page is told to try later (503); otherwise a failure is a 502.
 *
 * The log has codes, counts, times, and a failure's class and HTTP status:
 * never the text, the voice's input or an error object, whose request
 * body would hold them (I3).
 */

/** How long one part's call may take before it is aborted. */
export const CALL_TIMEOUT_MS = 40_000;

/** What the log may hold: codes, counts and times. */
export interface SpeakLog {
  event: "refused" | "part" | "spoken" | "error";
  state?: string;
  part?: number;
  parts?: number;
  words?: number;
  /** Characters sent to the voice. */
  chars?: number;
  units?: number;
  ms?: number;
  /** An error's class, never its message. */
  error?: string;
  /** The HTTP status a failed call's error carried. */
  status?: number;
}

/** What the route passes in; tests pass fakes. */
export interface SpeakDependencies {
  /** Transactional, for giving units back together. */
  db: ReadingDatabase;
  /** The signed-in user, or null; throws when the session can't be read. */
  userId: () => Promise<string | null>;
  /** The signed-out client's reading bucket for the UTC day. */
  clientSubject: (request: Request, day: string) => string;
  /** Renders one part (`renderPhrase`). */
  render: (
    voice: Voice,
    style: StyleId,
    run: Run,
    signal: AbortSignal,
  ) => Promise<Uint8Array>;
  now?: () => Date;
  callTimeoutMs?: number;
  log?: (line: SpeakLog) => void;
}

/** The default log: one line, fields chosen by `SpeakLog`. */
export const logSpeak = (line: SpeakLog) =>
  console.info(`enochian-speak ${JSON.stringify(line)}`);

/** Statuses a provider refuses with before generating (`reading/respond.ts`). */
const NO_GENERATION: ReadonlySet<number> = new Set([401, 403, 404, 429]);

const errorClass = (error: unknown) =>
  error instanceof Error ? error.name : typeof error;

/** Reads `{voice, style, text}` from a JSON body, or undefined. */
async function readBody(
  request: Request,
): Promise<{ voice: Voice; style: StyleId; run: Run } | undefined> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) return undefined;
  let body: unknown;
  try {
    const raw = await boundedText(request, MAX_BODY_BYTES);
    if (raw === undefined) return undefined;
    body = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return undefined;
  const { voice, style, text, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length) return undefined;
  const known = VOICES.find((one) => one.id === voice);
  const styled = STYLES.find((one) => one === style);
  const run = typeof text === "string" ? parseRun(text) : undefined;
  return known && styled && run
    ? { voice: known, style: styled, run }
    : undefined;
}

/** A part's outcome: spoken, refused before generating, or failed. */
type Outcome =
  | { kind: "spoken"; bytes: Uint8Array }
  | { kind: "refused" }
  | { kind: "failed" };

/** Handles one request (see the module's comment). */
export async function respondToSpeak(
  request: Request,
  deps: SpeakDependencies,
): Promise<Response> {
  const log = deps.log ?? logSpeak;
  const now = deps.now?.() ?? new Date();
  const { db } = deps;
  const refuse = (refusal: SpeakRefusal, headers: HeadersInit = {}) => {
    log({ event: "refused", state: refusal.state });
    return Response.json(refusal, {
      status: REFUSAL_STATUS[refusal.state],
      headers: { "Cache-Control": "no-store", ...headers },
    });
  };
  const unavailable = (error: unknown) => {
    log({ event: "error", error: errorClass(error) });
    return refuse({ state: "unavailable" });
  };

  if (!isSameOrigin(request)) return refuse({ state: "forbidden" });
  const body = await readBody(request);
  if (!body) return refuse({ state: "invalid" });
  const { voice, style, run } = body;
  const words = run.words.length;
  let parts: Run[];
  /** Each part's characters sent to the voice. */
  let partChars: number[];
  try {
    parts = partsOf(run, PART_WORDS);
    partChars = parts.map((part) => phraseInput(style, part).length);
  } catch (error) {
    return unavailable(error);
  }
  const chars = partChars.reduce((n, one) => n + one, 0);
  const units = chargedUnits(words, chars);

  // The switch, the reader and the reservation: a failure of any is a 503
  // with no call (fail closed).
  const { day, resetAt } = usageDay(now);
  const pool = poolBucket(SPEAK_POOL);
  let reader: Bucket[];
  let amounts: number[];
  try {
    if (await speakingOff(db)) return refuse({ state: "off" });
    const userId = await deps.userId();
    reader = userId
      ? [{ subject: userSubject(userId), limit: CHAT_USER.limit }]
      : [
          clientBucket(READING_CLIENT, deps.clientSubject(request, day)),
          poolBucket(ANONYMOUS_POOL),
        ];
    amounts = [...reader.map(() => units), Math.ceil(chars / 100)];
    const reserved = await reserveTogether(db, [...reader, pool], amounts, now);
    if (!reserved.ok) {
      const headers = refusalHeaders(resetAt);
      if (reserved.refused === pool)
        return refuse(
          { state: "ceiling", resetAt: resetAt.toISOString() },
          headers,
        );
      const left = await Promise.all(
        reader.map((one) => dailyUsageLeft(db, one.subject, one.limit, now)),
      );
      return refuse(
        {
          state: "allowance",
          scope: userId
            ? "user"
            : reserved.refused === reader[0]
              ? "client"
              : "anonymous",
          units,
          left: Math.min(...left),
          limit: reserved.refused.limit,
          resetAt: resetAt.toISOString(),
        },
        headers,
      );
    }
  } catch (error) {
    return unavailable(error);
  }
  const buckets = [...reader, pool];

  // Every part at once, each with its own timeout. None is aborted when
  // another fails: each was sent, and may cost, the moment it started.
  const timeout = deps.callTimeoutMs ?? CALL_TIMEOUT_MS;
  const speak = async (part: Run, at: number): Promise<Outcome> => {
    const started = Date.now();
    const counts = {
      part: at + 1,
      parts: parts.length,
      words: part.words.length,
    };
    const done = (outcome: Outcome, line: Omit<SpeakLog, "event">) => {
      log({ event: "part", ...counts, ms: Date.now() - started, ...line });
      return outcome;
    };
    let signal: AbortSignal | undefined;
    try {
      signal = AbortSignal.timeout(timeout);
      const bytes = await deps.render(voice, style, part, signal);
      return isMp3(bytes, partChars[at])
        ? done({ kind: "spoken", bytes }, { state: "spoken" })
        : done({ kind: "failed" }, { state: "not mp3" });
    } catch (error) {
      // Before the call was made (no signal yet), nothing was sent.
      if (!signal) return done({ kind: "refused" }, { state: "not sent" });
      const failure = callError(error);
      const refused =
        !signal.aborted &&
        failure.status !== undefined &&
        NO_GENERATION.has(failure.status);
      return done(refused ? { kind: "refused" } : { kind: "failed" }, {
        state: refused ? "refused" : signal.aborted ? "timeout" : "failed",
        error: failure.kind,
        ...(failure.status !== undefined ? { status: failure.status } : {}),
      });
    }
  };
  const started = Date.now();
  const outcomes = await Promise.all(parts.map(speak));
  const counts = { words, chars, units, parts: parts.length };

  const sounds = outcomes.flatMap((one) =>
    one.kind === "spoken" ? [one.bytes] : [],
  );
  if (sounds.length === parts.length) {
    const sound = sounds.length === 1 ? sounds[0] : joinMp3(sounds);
    if (sound) {
      log({ event: "spoken", ...counts, ms: Date.now() - started });
      return new Response(new Uint8Array(sound), {
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Length": String(sound.byteLength),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          [UNITS_HEADER]: String(units),
        },
      });
    }
    log({ event: "error", state: "join", ...counts });
    return refuse({ state: "failed", units });
  }
  if (outcomes.every((one) => one.kind === "refused")) {
    // Nothing was generated: the reader's units and the pool's characters
    // go back together, in the order they were taken.
    try {
      await db.transaction(async (tx) => {
        for (const [at, one] of buckets.entries())
          await returnDailyUsage(tx, one.subject, amounts[at], now);
      });
      log({ event: "error", state: "returned", ...counts });
      return refuse({ state: "unavailable" });
    } catch (error) {
      log({ event: "error", state: "return", error: errorClass(error) });
    }
  }
  log({ event: "error", state: "failed", ...counts });
  return refuse({ state: "failed", units });
}
