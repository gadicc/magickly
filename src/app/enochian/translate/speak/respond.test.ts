import { readFileSync } from "node:fs";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { chatDailyUsage } from "@/db/schema/chatUsage";
import { enochianReadingSwitch } from "@/db/schema/enochianReadings";
import { SPEAK_POOL } from "@/limits/policies";
import type { ReadingDatabase } from "../reading/database.ts";
import {
  CHARS_PER_UNIT,
  MAX_BODY_BYTES,
  MAX_LETTERS,
  MAX_WORDS,
  type SpeakRefusal,
  speakUnits,
  UNITS_HEADER,
} from "./run.ts";

vi.mock("server-only", () => ({}));
const { mp3Frames, phraseInput } = await import(
  "@/app/enochian/pronunciation/voice/phrase"
);
const { respondToSpeak } = await import("./respond.ts");
type Deps = import("./respond.ts").SpeakDependencies;
type Log = import("./respond.ts").SpeakLog;

const harness = await createMemoryPgliteHarness({
  schema: { chatDailyUsage, enochianReadingSwitch },
});
const db = harness.db as unknown as ReadingDatabase;
afterAll(() => harness.client.close());
afterEach(() => vi.restoreAllMocks());
beforeEach(async () => {
  await harness.db.delete(chatDailyUsage);
  await harness.db.delete(enochianReadingSwitch);
});

const NOW = new Date("2026-12-02T12:00:00Z");
const RESET = "2026-12-03T00:00:00.000Z";
const CLIENT = "reading-client:test";

/** An MP3 of only frames (the 64 kbps fixture's), at least `bytes` long. */
const frames = (() => {
  const fixture = new Uint8Array(
    readFileSync(
      new URL(
        "../../pronunciation/voice/fixtures/silent-64k.mp3",
        import.meta.url,
      ),
    ),
  );
  const [frame] = mp3Frames(fixture) ?? [];
  return fixture.subarray(frame.at, frame.at + frame.length);
})();
const mp3 = (bytes: number) => {
  const out = new Uint8Array(Math.ceil(bytes / frames.length) * frames.length);
  for (let at = 0; at < out.length; at += frames.length) out.set(frames, at);
  return out;
};
/** What a voice answers for a part: about 6 KB a word. */
const spoken = (_: unknown, __: unknown, run: { words: string[] }) =>
  Promise.resolve(mp3(run.words.length * 6 * 1024));
const refusedBy = (status: number) =>
  Object.assign(new Error("Refused"), {
    name: "GatewayError",
    statusCode: status,
  });

function setup(over: Partial<Deps> = {}) {
  const logs: Log[] = [];
  const render = vi.fn<Deps["render"]>(spoken);
  const deps: Deps = {
    db,
    userId: async () => null,
    clientSubject: () => CLIENT,
    render,
    now: () => NOW,
    log: (line) => logs.push(line),
    ...over,
  };
  return { deps, logs, render: deps.render as Mock<Deps["render"]> };
}

const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/enochian/speak", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const body = (text: string, over: object = {}) => ({
  voice: "george",
  style: "gd-regardie",
  text,
  ...over,
});
/** Two sentences of `n` words in all, so more than 60 make two parts. */
const words = (n: number) => {
  const all = Array.from({ length: n }, (_, at) =>
    at === Math.floor(n / 2) - 1 ? "MADRIAX." : "MADRIAX",
  );
  return all.join(" ");
};

async function send(payload: unknown, run = setup(), headers = {}) {
  const response = await respondToSpeak(request(payload, headers), run.deps);
  const type = response.headers.get("content-type") ?? "";
  return {
    status: response.status,
    headers: response.headers,
    json: type.startsWith("application/json")
      ? ((await response.json()) as SpeakRefusal)
      : undefined,
    bytes: type === "audio/mpeg" ? await response.bytes() : undefined,
    ...run,
  };
}
const counters = async () =>
  Object.fromEntries(
    (await harness.db.select().from(chatDailyUsage)).map((row) => [
      row.subject,
      row.submissions,
    ]),
  );
const fill = (subject: string, submissions: number) =>
  harness.db
    .insert(chatDailyUsage)
    .values({ subject, day: "2026-12-02", submissions });
/** The pool's hundreds for a text, as the route reckons them. */
const hundreds = (text: string, parts: string[] = [text]) =>
  Math.ceil(
    parts.reduce(
      (n, one) =>
        n +
        phraseInput("gd-regardie", {
          words: one.split(/, |\. | /),
          marks: (one.match(/, |\. | /g) ?? []) as (" " | ", " | ". ")[],
        }).length,
      0,
    ) / 100,
  );

describe("the speaker route (plan 116, §3)", () => {
  it("answers one part's MP3, uncached, with the units it used", async () => {
    const { status, headers, bytes, render } = await send(body("ZIR IAD"));
    expect(status).toBe(200);
    expect(headers.get("content-type")).toBe("audio/mpeg");
    expect(headers.get("cache-control")).toBe("no-store");
    expect(headers.get(UNITS_HEADER)).toBe("1");
    expect(bytes?.length).toBeGreaterThanOrEqual(12 * 1024);
    expect(render).toHaveBeenCalledOnce();
    const [voice, style, run, signal] = render.mock.calls[0];
    expect(voice.id).toBe("george");
    expect(style).toBe("gd-regardie");
    expect(run).toEqual({ words: ["ZIR", "IAD"], marks: [" "] });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("renders a long run's parts at once and joins them into one stream", async () => {
    const resolves: (() => void)[] = [];
    const run = setup({
      render: vi.fn<Deps["render"]>(
        (voice, style, part) =>
          new Promise((resolve) =>
            resolves.push(() => resolve(spoken(voice, style, part))),
          ),
      ),
    });
    const pending = send(body(words(80)), run);
    await vi.waitFor(() => expect(run.render).toHaveBeenCalledTimes(2));
    // Both were asked for before either answered.
    expect(resolves).toHaveLength(2);
    for (const one of resolves) one();
    const { status, headers, bytes } = await pending;
    expect(status).toBe(200);
    expect(headers.get(UNITS_HEADER)).toBe("4");
    const parts = run.render.mock.calls.map(([, , part]) => part.words.length);
    expect(parts).toEqual([40, 40]);
    expect(mp3Frames(bytes as Uint8Array)?.length).toBeGreaterThan(0);
  });

  it("refuses another site's page before reading the body", async () => {
    const run = setup();
    const userId = vi.spyOn(run.deps, "userId");
    const sent = request(body("ZIR"), { "sec-fetch-site": "cross-site" });
    const response = await respondToSpeak(sent, run.deps);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ state: "forbidden" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(sent.bodyUsed).toBe(false);
    expect(userId).not.toHaveBeenCalled();
  });

  it.each([
    ["a body that isn't JSON", "ZIR", {}],
    ["another content type", body("ZIR"), { "content-type": "text/plain" }],
    ["an unknown voice", body("ZIR", { voice: "andrew" }), {}],
    ["an unknown style", body("ZIR", { style: "gd-mathers" }), {}],
    ["another field", body("ZIR", { ipa: "zir" }), {}],
    ["IPA as the text", body("ˈte.lok"), {}],
    ["SSML as the text", body('<phoneme ph="x">ZIR</phoneme>'), {}],
    ["a body over 8 KB", body(`ZIR${" ".repeat(MAX_BODY_BYTES)}`), {}],
  ])("refuses %s as invalid, with no call", async (_, payload, headers) => {
    const {
      status,
      json,
      headers: answer,
      render,
    } = await send(payload, setup(), headers);
    expect(status).toBe(400);
    expect(json).toEqual({ state: "invalid" });
    expect(answer.get("cache-control")).toBe("no-store");
    expect(render).not.toHaveBeenCalled();
    expect(await counters()).toEqual({});
  });

  it("reads the longest legal run, 200 words of 24 letters", async () => {
    const text = Array(MAX_WORDS).fill("A".repeat(MAX_LETTERS)).join(" ");
    expect(JSON.stringify(body(text)).length).toBeGreaterThan(4 * 1024);
    const run = setup({ userId: async () => "u1" });
    const { status, render } = await send(body(text), run);
    expect(status).toBe(200);
    expect(render).toHaveBeenCalledTimes(4);
  });

  it("is off when its switch is, before the reader or the counters", async () => {
    await harness.db
      .insert(enochianReadingSwitch)
      .values({ id: "speaking", off: true });
    const run = setup();
    const userId = vi.spyOn(run.deps, "userId");
    const { status, json, render } = await send(body("ZIR"), run);
    expect(status).toBe(503);
    expect(json).toEqual({ state: "off" });
    expect(userId).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    expect(await counters()).toEqual({});
  });

  it("is on when only the readings' switch is off", async () => {
    await harness.db
      .insert(enochianReadingSwitch)
      .values({ id: "readings", off: true });
    expect((await send(body("ZIR"))).status).toBe(200);
  });
});

describe("the reservation (§4)", () => {
  it("takes a signed-out client's units, the pool's and the characters, in one statement", async () => {
    const execute = vi.spyOn(db, "execute");
    const text = words(80);
    await send(body(text));
    expect(execute).toHaveBeenCalledOnce();
    expect(await counters()).toEqual({
      [CLIENT]: 4,
      anonymous: 4,
      // Each part's input, summed, in hundreds rounded up.
      speak: hundreds(text, text.split(". ")),
    });
  });

  it("takes a signed-in reader's own units and the characters", async () => {
    const run = setup({ userId: async () => "u1" });
    await send(body("ZIR, IAD. GOHO"), run);
    expect(await counters()).toEqual({
      "user:u1": 1,
      speak: hundreds("ZIR, IAD. GOHO"),
    });
  });

  it("charges a unit for every 2,250 characters sent, when that is more than the words' units", async () => {
    // Ten 24-letter words of W: 234 characters of tag each in Dee · Modern.
    const text = Array(10).fill("W".repeat(MAX_LETTERS)).join(" ");
    const chars = phraseInput("dee-modern", {
      words: text.split(" "),
      marks: Array(9).fill(" "),
    }).length;
    const units = Math.ceil(chars / CHARS_PER_UNIT);
    expect(units).toBeGreaterThan(speakUnits(10));
    const run = setup({ userId: async () => "u1" });
    const { status, headers } = await send(
      body(text, { style: "dee-modern" }),
      run,
    );
    expect(status).toBe(200);
    expect(headers.get(UNITS_HEADER)).toBe(String(units));
    expect(await counters()).toMatchObject({ "user:u1": units });
    // Real words are charged by their count alone.
    const real = await send(
      body(words(80)),
      setup({ userId: async () => "u2" }),
    );
    expect(real.headers.get(UNITS_HEADER)).toBe(String(speakUnits(80)));
  });

  it("refuses with the true units when the characters need more than the words", async () => {
    await fill(CLIENT, 9);
    const text = Array(10).fill("W".repeat(MAX_LETTERS)).join(" ");
    const { status, json, render } = await send(
      body(text, { style: "dee-modern" }),
    );
    expect(status).toBe(429);
    expect(json).toMatchObject({ state: "allowance", units: 2, left: 1 });
    expect(render).not.toHaveBeenCalled();
  });

  it.each([
    ["client", null, CLIENT, 10, 10],
    ["anonymous", null, "anonymous", 500, 500],
    ["user", "u1", "user:u1", 100, 100],
  ] as const)(
    "refuses the %s allowance with 429, no call and a reset",
    async (scope, user, subject, full, limit) => {
      await fill(subject, full);
      const run = setup({ userId: async () => user });
      const { status, json, headers, render } = await send(body("ZIR"), run);
      expect(status).toBe(429);
      expect(json).toEqual({
        state: "allowance",
        scope,
        units: 1,
        left: 0,
        limit,
        resetAt: RESET,
      });
      expect(headers.get("retry-after")).toBe(new Date(RESET).toUTCString());
      expect(headers.get("cache-control")).toBe("no-store");
      expect(render).not.toHaveBeenCalled();
      expect(await counters()).toEqual({ [subject]: full });
    },
  );

  it("refuses at the site's ceiling with 503, no call and a reset", async () => {
    await fill("speak", SPEAK_POOL.limit);
    const { status, json, headers, render } = await send(body("ZIR"));
    expect(status).toBe(503);
    expect(json).toEqual({ state: "ceiling", resetAt: RESET });
    expect(headers.get("retry-after")).toBe(new Date(RESET).toUTCString());
    expect(headers.get("cache-control")).toBe("no-store");
    expect(render).not.toHaveBeenCalled();
    expect(await counters()).toEqual({ speak: SPEAK_POOL.limit });
  });

  it("fails closed when the database or the session fails", async () => {
    vi.spyOn(db, "execute").mockRejectedValueOnce(new Error("down"));
    const broken = await send(body("ZIR"));
    expect(broken.status).toBe(503);
    expect(broken.json).toEqual({ state: "unavailable" });
    expect(broken.render).not.toHaveBeenCalled();
    const session = await send(
      body("ZIR"),
      setup({ userId: () => Promise.reject(new Error("no session")) }),
    );
    expect(session.status).toBe(503);
    expect(session.render).not.toHaveBeenCalled();
  });
});

describe("failures (§3)", () => {
  it("gives everything back when the provider refused every part", async () => {
    const run = setup({
      render: vi.fn<Deps["render"]>(() => Promise.reject(refusedBy(429))),
    });
    const { status, json, headers } = await send(body(words(80)), run);
    expect(run.render).toHaveBeenCalledTimes(2);
    expect(status).toBe(503);
    expect(json).toEqual({ state: "unavailable" });
    expect(headers.get("cache-control")).toBe("no-store");
    expect(await counters()).toEqual({});
  });

  it("keeps it counted when one of two parts was spoken", async () => {
    const render = vi.fn<Deps["render"]>(spoken);
    render.mockImplementationOnce(() => Promise.reject(refusedBy(429)));
    const { status, json } = await send(body(words(80)), setup({ render }));
    expect(status).toBe(502);
    expect(json).toEqual({ state: "failed", units: 4 });
    expect(await counters()).toMatchObject({ [CLIENT]: 4, anonymous: 4 });
  });

  it.each([
    ["a server error", () => Promise.reject(refusedBy(500))],
    ["an error with no status", () => Promise.reject(new TypeError("x"))],
    [
      "an answer that isn't an MP3",
      () => Promise.resolve(new Uint8Array(9000)),
    ],
    ["an answer under 1 KB", () => Promise.resolve(mp3(500))],
    [
      "an answer too long for its characters",
      () => Promise.resolve(mp3(200 * 1024)),
    ],
  ])("keeps %s counted (502)", async (_, fails) => {
    const run = setup({ render: vi.fn<Deps["render"]>(fails) });
    const { status, json, headers } = await send(body("ZIR IAD"), run);
    expect(status).toBe(502);
    expect(json).toEqual({ state: "failed", units: 1 });
    expect(headers.get("cache-control")).toBe("no-store");
    expect(await counters()).toMatchObject({ [CLIENT]: 1, anonymous: 1 });
  });

  it("aborts a part at its timeout, and keeps it counted", async () => {
    const run = setup({
      callTimeoutMs: 5,
      render: vi.fn<Deps["render"]>(
        (_, __, ___, signal) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          ),
      ),
    });
    const { status, logs } = await send(body("ZIR"), run);
    expect(status).toBe(502);
    expect(logs).toContainEqual(
      expect.objectContaining({ event: "part", state: "timeout" }),
    );
    expect(await counters()).toMatchObject({ [CLIENT]: 1 });
  });

  it("is a 502, still counted, when the parts' frames don't match", async () => {
    const render = vi.fn<Deps["render"]>(spoken);
    const odd = mp3(40 * 6 * 1024);
    for (let at = 0; at < odd.length; at += frames.length) odd[at + 2] = 0x40;
    render.mockImplementationOnce(() => Promise.resolve(odd));
    const { status } = await send(body(words(80)), setup({ render }));
    expect(status).toBe(502);
    expect(await counters()).toMatchObject({ [CLIENT]: 4 });
  });
});

describe("the log (I3)", () => {
  it("holds codes, counts and times, never the text or an error's message", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const leak = (
      _: unknown,
      style: Parameters<Deps["render"]>[1],
      run: Parameters<Deps["render"]>[2],
    ) =>
      Promise.reject(
        Object.assign(
          new Error(`Bad request: ${phraseInput(style, run)} MADRIAX`),
          { name: "GatewayError", statusCode: 500 },
        ),
      );
    const run = setup({ render: vi.fn<Deps["render"]>(leak) });
    delete run.deps.log;
    const { status } = await send(body("MADRIAX, MADRIAX"), run);
    expect(status).toBe(502);
    const lines = [...info.mock.calls, ...error.mock.calls, ...warn.mock.calls]
      .flat()
      .map(String);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toMatch(/^enochian-speak /);
      expect(line.includes("MADRIAX")).toBe(false);
      expect(line.includes("phoneme")).toBe(false);
      expect(line.includes("Bad request")).toBe(false);
    }
    expect(lines.join("\n")).toContain('"error":"GatewayError","status":500');
  });
});
