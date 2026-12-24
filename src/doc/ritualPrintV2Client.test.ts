import { afterEach, expect, it, vi } from "vitest";
import { createParticipantReadingFixture } from "./fixtures/ritualParticipantReading";
import { printRitualSourceV2, RitualPrintV2Error } from "./ritualPrintV2Client";
import type { RitualPrintV2Work } from "./ritualPrintV2Protocol";
import { processRitualPrintV2Work } from "./ritualPrintV2Work";
import * as printer from "./ritualPugV2";
import { parseRitualPugV2 } from "./ritualPugV2";
import * as semantic from "./semanticV2";

const json = JSON.stringify(createParticipantReadingFixture());
function fixture() {
  let request: RitualPrintV2Work | undefined;
  const port = {
    postMessage: vi.fn((work: RitualPrintV2Work) => {
      request = structuredClone(work);
    }),
    terminate: vi.fn(),
    onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
    onerror: null as (() => void) | null,
    onmessageerror: null as (() => void) | null,
  };
  return {
    port,
    createWorker: () => port,
    get request() {
      return request!;
    },
    reply(value?: unknown) {
      port.onmessage?.({
        data: structuredClone(
          value === undefined ? processRitualPrintV2Work(request!) : value,
        ),
      } as MessageEvent<unknown>);
    },
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("prints pretty semantic JSON across structuredClone with IDs/participants/messages intact", async () => {
  const f = fixture(),
    pretty = JSON.stringify(JSON.parse(json), null, 2);
  const result = printRitualSourceV2(pretty, f);
  f.reply();
  expect(JSON.stringify(parseRitualPugV2(await result))).toBe(json);
  expect(f.port.terminate).toHaveBeenCalledOnce();
  expect(f.port.onmessage).toBeNull();
});
it.each(["id", "document", "source"] as const)(
  "rejects a malformed %s reply and terminates",
  async (mode) => {
    const f = fixture(),
      promise = printRitualSourceV2(json, f);
    const result = processRitualPrintV2Work(f.request);
    if (!result.ok) throw Error("Expected valid print");
    f.reply(
      mode === "id"
        ? { ...result, id: 2 }
        : mode === "document"
          ? { ...result, documentJson: json + " " }
          : { ...result, source: "\ud800" },
    );
    await expect(promise).rejects.toMatchObject({ code: "unavailable" });
    expect(f.port.terminate).toHaveBeenCalledOnce();
  },
);
it("aborts and drops a late result without leaving a worker", async () => {
  const f = fixture(),
    signal = new AbortController(),
    promise = printRitualSourceV2(json, { ...f, signal: signal.signal });
  const late = f.port.onmessage;
  signal.abort();
  late?.({
    data: processRitualPrintV2Work(f.request),
  } as MessageEvent<unknown>);
  await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  expect(f.port.terminate).toHaveBeenCalledOnce();
});
it("does not allocate a worker for an already-aborted request or invalid Unicode", async () => {
  const f = fixture(),
    createWorker = vi.fn(f.createWorker),
    signal = new AbortController();
  signal.abort();
  await expect(
    printRitualSourceV2(json, { createWorker, signal: signal.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
  await expect(
    printRitualSourceV2("\ud800", { createWorker }),
  ).rejects.toBeInstanceOf(RitualPrintV2Error);
  expect(createWorker).not.toHaveBeenCalled();
});
it("handles an abort during worker construction before posting", async () => {
  const f = fixture(),
    signal = new AbortController();
  const result = printRitualSourceV2(json, {
    signal: signal.signal,
    createWorker: () => {
      signal.abort();
      return f.port;
    },
  });
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(f.port.postMessage).not.toHaveBeenCalled();
  expect(f.port.terminate).toHaveBeenCalledOnce();
});
it("bounds a hung worker and removes listeners", async () => {
  vi.useFakeTimers();
  const f = fixture(),
    result = printRitualSourceV2(json, { ...f, timeoutMs: 50 });
  const checked = expect(result).rejects.toMatchObject({ code: "unavailable" });
  await vi.advanceTimersByTimeAsync(50);
  await checked;
  expect(f.port.terminate).toHaveBeenCalledOnce();
  expect(f.port.onmessageerror).toBeNull();
});
it("returns invalid input and output limits as fixed codes without exception text", () => {
  expect(processRitualPrintV2Work({ id: 1, documentJson: "invalid" })).toEqual({
    id: 1,
    ok: false,
    code: "invalid-document",
  });
  let sequence = 0;
  const note = (children: unknown[]) => ({
    kind: "element",
    id: `Large${String(++sequence).padStart(11, "0")}`,
    tag: "note",
    attrs: {},
    children,
  });
  let nested = note(
    Array.from({ length: 9000 }, () =>
      note([{ kind: "text", text: "x".repeat(260) }]),
    ),
  );
  for (let i = 0; i < 94; i++) nested = note([nested]);
  // Exact output-limit proves semantic validation passed despite indentation expansion.
  const big = JSON.stringify({
    format: "magickli-ritual",
    version: 2,
    nodes: [nested],
  });
  expect(new TextEncoder().encode(big).byteLength).toBeLessThan(
    4 * 1024 * 1024,
  );
  expect(processRitualPrintV2Work({ id: 2, documentJson: big })).toEqual({
    id: 2,
    ok: false,
    code: "output-limit",
  });
});

it("terminates after postMessage and worker errors", async () => {
  for (const mode of ["post", "worker"] as const) {
    const f = fixture();
    if (mode === "post")
      f.port.postMessage.mockImplementation(() => {
        throw new Error("Synthetic private text");
      });
    const result = printRitualSourceV2(json, f);
    if (mode === "worker") f.port.onerror?.();
    await expect(result).rejects.toMatchObject({
      code: "unavailable",
      message: "Ritual source projection could not be printed",
    });
    expect(f.port.terminate).toHaveBeenCalledOnce();
  }
});

it.each([
  null,
  "x",
  { id: 1, ok: true, documentJson: json, source: 1 },
  { id: 1, ok: false, code: "unknown" },
])("immediately settles malformed structured-clone replies", async (data) => {
  const f = fixture(),
    result = printRitualSourceV2(json, f);
  f.reply(data);
  await expect(result).rejects.toMatchObject({ code: "unavailable" });
  expect(f.port.terminate).toHaveBeenCalledOnce();
});
it("settles even when an injected terminate throws", async () => {
  const f = fixture();
  f.port.terminate.mockImplementation(() => {
    throw new Error("Synthetic cleanup failure");
  });
  const result = printRitualSourceV2(json, f);
  f.reply();
  await expect(result).resolves.toContain("magickli-ritual-pug 2");
});
it.each([0, -1, NaN, Infinity, 2_147_483_648])(
  "rejects invalid timeout before allocating",
  async (timeoutMs) => {
    const f = fixture(),
      createWorker = vi.fn(f.createWorker);
    await expect(
      printRitualSourceV2(json, { createWorker, timeoutMs }),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(createWorker).not.toHaveBeenCalled();
  },
);
it("bounds JSON by UTF8 bytes while accepting long compact lines", async () => {
  const input = JSON.stringify({
    format: "magickli-ritual",
    version: 2,
    nodes: [
      {
        kind: "element",
        id: "Long000000000001",
        tag: "note",
        attrs: {},
        children: [{ kind: "text", text: "x".repeat(1_100_000) }],
      },
    ],
  });
  const f = fixture(),
    result = printRitualSourceV2(input, f);
  f.reply();
  await expect(result).resolves.toContain("x".repeat(100));
  const createWorker = vi.fn(f.createWorker);
  await expect(
    printRitualSourceV2("א".repeat(2_200_000), { createWorker }),
  ).rejects.toMatchObject({ code: "invalid-document" });
  expect(createWorker).not.toHaveBeenCalled();
});
it.each([null, undefined, 1, "x", { id: 1, documentJson: 7 }])(
  "contains malformed work with fixed codes",
  (input) => {
    expect(processRitualPrintV2Work(input)).toMatchObject({
      ok: false,
      code: "invalid-document",
    });
  },
);

it("classifies a printer exception separately from invalid semantic input", () => {
  const spy = vi.spyOn(printer, "printRitualPugV2").mockImplementation(() => {
    throw new Error("Synthetic private exception text");
  });
  try {
    expect(processRitualPrintV2Work({ id: 1, documentJson: json })).toEqual({
      id: 1,
      ok: false,
      code: "unavailable",
    });
  } finally {
    spy.mockRestore();
  }
});

it("lazily constructs the default same-origin module worker", async () => {
  const f = fixture();
  const constructor = vi.fn(function (_url: URL, _options: WorkerOptions) {
    return f.port;
  });
  vi.stubGlobal("Worker", constructor);
  const result = printRitualSourceV2(json);
  expect(constructor).toHaveBeenCalledOnce();
  expect(constructor.mock.calls[0][0].pathname).toMatch(
    /ritualPrintV2\.worker\.ts$/,
  );
  expect(constructor.mock.calls[0][1]).toEqual({ type: "module" });
  f.reply();
  await expect(result).resolves.toContain("magickli-ritual-pug 2");
});

it("contains an unexpected semantic parser exception as unavailable", () => {
  const spy = vi
    .spyOn(semantic, "parseRitualSemanticV2Json")
    .mockImplementation(() => {
      throw new Error("Synthetic private parse exception");
    });
  try {
    expect(processRitualPrintV2Work({ id: 1, documentJson: json })).toEqual({
      id: 1,
      ok: false,
      code: "unavailable",
    });
  } finally {
    spy.mockRestore();
  }
});
