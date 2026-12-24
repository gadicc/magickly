import { EditorState } from "@codemirror/state";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
} from "./ritualSourceIdentities";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of cleanups.splice(0)) await dispose();
});
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function fixture(allowVisual = false) {
  const source = "//- magickli-ritual-pug 2\n",
    documentJson = '{"format":"magickli-ritual","version":2,"nodes":[]}';
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic source lease",
    documentJson,
  };
  let current = true,
    row: SemanticDraftV2 | undefined;
  const writer = new RitualDraftWriterV2(
    "synthetic-source-lease:" + base.ritualId,
    { request: async (_name, _opts, cb) => cb({}) },
  );
  const parsers: ReturnType<typeof makeParser>[] = [];
  type Parser = ReturnType<RitualSourceHostPortsV2["createParser"]>;
  function makeParser() {
    return {
      request: vi.fn<Parser["request"]>(async (source, identities) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
      ),
      invalidate: vi.fn(),
      dispose: vi.fn(),
    };
  }
  const ports: RitualSourceHostPortsV2 = {
    store: {
      namespace: "magickli-harness-source-lease",
      load: async () => undefined,
      save: vi.fn(async (value) => {
        row = structuredClone(value);
      }),
      confirm: async () => false,
      clear: async () => false,
    },
    transport: {
      save: vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(async () => ({
        ok: false,
        code: "UNAVAILABLE",
        message: "Synthetic unavailable",
        retryable: true,
      })),
    },
    createWriter: () => writer,
    createParser: () => {
      const p = makeParser();
      parsers.push(p);
      return p;
    },
    print: async () => source,
    operationId: createUuidV7,
    now: () => 1,
  };
  const changed = vi.fn(),
    core = new RitualEditorHostSessionV2(
      base,
      ports,
      { current: () => current, changed },
      allowVisual,
    );
  cleanups.push(() => core.dispose());
  await core.start();
  const valid = {
    snapshot: captureRitualSourceIdentitySnapshot(
      EditorState.create({
        doc: source,
        extensions: ritualSourceIdentityHistory,
      }),
    ),
    document: parseRitualSemanticV2Json(documentJson)!,
  };
  return {
    base,
    core,
    ports,
    writer,
    source,
    valid,
    changed,
    get parser() {
      return parsers.at(-1)!;
    },
    get row() {
      return row;
    },
    deactivate() {
      current = false;
    },
  };
}
it.each([false, true])(
  "merges title with latest source (allowVisual=%s)",
  async (allowVisual) => {
    const f = await fixture(allowVisual),
      original = f.core.view.capture!;
    f.core.capture({
      ...original,
      sourceBuffer: f.source + "note newer",
      sourceDirty: true,
    });
    expect(f.core.captureTitle("Latest title")).toBe(true);
    expect(f.core.view.capture).toMatchObject({
      sourceBuffer: f.source + "note newer",
      sourceDirty: true,
      title: "Latest title",
    });
    expect(f.core.view.sourceStatus).toBe("checking");
    const sequence = f.core.view.sequence;
    expect(f.core.captureTitle("Latest title")).toBe(true);
    expect(f.core.view.sequence).toBe(sequence);
    await f.writer.run(async () => {});
    expect(f.row).toMatchObject({
      sourceBuffer: f.source + "note newer",
      title: "Latest title",
    });
  },
);
it("keeps generation capture alive after view disposal and permits a renewed parser", async () => {
  const f = await fixture(),
    scope = f.core.leaseSource(),
    first = scope.createParser();
  first.dispose();
  expect(scope.current()).toBe(true);
  expect(
    scope.capture({
      ...f.core.view.capture!,
      sourceBuffer: f.source + "note later",
      sourceDirty: true,
    }),
  ).toBe(true);
  expect(f.parser.invalidate).toHaveBeenCalledTimes(1);
  const next = scope.createParser();
  expect(f.parser.invalidate).toHaveBeenCalledTimes(1);
  expect((await next.request(f.source, [])).ok).toBe(true);
  expect(f.parser.dispose).not.toHaveBeenCalled();
  await expect(first.request(f.source, [])).rejects.toMatchObject({
    name: "AbortError",
  });
});
it("old parser disposal and invalidation cannot cancel a successor request", async () => {
  const f = await fixture(),
    scope = f.core.leaseSource(),
    old = scope.createParser();
  const gate = deferred<Awaited<ReturnType<typeof f.parser.request>>>();
  f.parser.request.mockReturnValueOnce(gate.promise);
  const oldResult = old.request(f.source, []).catch((error) => error);
  const fresh = scope.createParser();
  expect(f.parser.invalidate).toHaveBeenCalledTimes(1);
  old.dispose();
  old.invalidate();
  expect(f.parser.invalidate).toHaveBeenCalledTimes(1);
  const freshResult = await fresh.request(f.source, []);
  expect(freshResult.ok).toBe(true);
  gate.resolve(freshResult);
  expect(await oldResult).toMatchObject({ name: "AbortError" });
  expect(scope.status("valid")).toBe(true);
  expect(f.core.view.sourceStatus).toBe("valid");
  fresh.invalidate();
  expect(f.parser.invalidate).toHaveBeenCalledTimes(2);
});
it.each(["resolve", "reject"] as const)(
  "maps an invalidated request's late %s to AbortError",
  async (end) => {
    const f = await fixture(),
      lease = f.core.leaseSource().createParser();
    const gate = deferred<Awaited<ReturnType<typeof f.parser.request>>>();
    f.parser.request.mockReturnValueOnce(gate.promise);
    const result = lease.request(f.source, []).catch((error) => error);
    lease.invalidate();
    if (end === "resolve")
      gate.resolve(
        processRitualSourceV2Work({ id: 1, source: f.source, identities: [] }),
      );
    else gate.reject(new Error("Synthetic late worker failure"));
    expect(await result).toMatchObject({ name: "AbortError" });
    expect((await lease.request(f.source, [])).ok).toBe(true);
  },
);
it("retires all old generation callbacks and parser wrappers on explicit restart", async () => {
  const f = await fixture(),
    old = f.core.leaseSource(),
    client = old.createParser(),
    parser = f.parser;
  expect(old.status("unavailable")).toBe(true);
  expect(f.core.replaceParser()).toBe(true);
  const fresh = f.core.leaseSource(),
    next = fresh.createParser();
  expect(fresh.generation).toBe(old.generation + 1);
  expect(old.current()).toBe(false);
  fresh.capture({
    ...f.core.view.capture!,
    sourceBuffer: f.source + "note latest",
    sourceDirty: true,
  });
  const view = f.core.view;
  expect(
    old.capture({ ...view.capture!, sourceBuffer: "stale", sourceDirty: true }),
  ).toBe(false);
  expect(old.validated(f.valid)).toBe(false);
  expect(old.status("unavailable")).toBe(false);
  expect(() => old.createParser()).toThrow(
    expect.objectContaining({ name: "AbortError" }),
  );
  const oldInvalidates = parser.invalidate.mock.calls.length;
  client.dispose();
  client.invalidate();
  expect(parser.invalidate).toHaveBeenCalledTimes(oldInvalidates);
  expect(f.parser.invalidate).not.toHaveBeenCalled();
  expect(f.core.view).toEqual(view);
  expect((await next.request(f.source, [])).ok).toBe(true);
  expect(parser.dispose).toHaveBeenCalledTimes(1);
  await expect(client.request(f.source, [])).rejects.toMatchObject({
    name: "AbortError",
  });
});
it("aborts a parser result and refuses generation input after load disposal", async () => {
  const f = await fixture(),
    scope = f.core.leaseSource(),
    client = scope.createParser();
  const gate = deferred<Awaited<ReturnType<typeof f.parser.request>>>();
  f.parser.request.mockReturnValueOnce(gate.promise);
  const result = client.request(f.source, []).catch((error) => error);
  f.deactivate();
  gate.resolve(
    processRitualSourceV2Work({ id: 1, source: f.source, identities: [] }),
  );
  expect(await result).toMatchObject({ name: "AbortError" });
  expect(
    scope.capture({ ...f.core.view.capture!, sourceBuffer: "old load" }),
  ).toBe(false);
  expect(scope.status("unavailable")).toBe(false);
  expect(f.core.captureTitle("Old title")).toBe(false);
});

it.each([false, true])(
  "a stale content title cannot roll back Core title (allowVisual=%s)",
  async (allow) => {
    const f = await fixture(allow),
      scope = f.core.leaseSource(),
      older = f.core.view.capture!;
    f.core.captureTitle("New title");
    expect(
      scope.capture({
        ...older,
        sourceBuffer: f.source + "note content",
        sourceDirty: true,
      }),
    ).toBe(true);
    expect(f.core.view.capture).toMatchObject({
      title: "New title",
      sourceBuffer: f.source + "note content",
    });
    expect(Object.hasOwn(f.core.view, "mode")).toBe(allow);
    await f.writer.run(async () => {});
    expect(f.row?.title).toBe("New title");
  },
);
it.each([false, true])(
  "keeps a terminal checker failure visible through edits (renew=%s)",
  async (renew) => {
    const f = await fixture(),
      scope = f.core.leaseSource(),
      factory = vi.spyOn(f.ports, "createParser");
    f.parser.request.mockRejectedValue(
      new Error("Synthetic worker unavailable"),
    );
    scope.status("unavailable");
    expect(
      scope.capture({
        ...f.core.view.capture!,
        sourceBuffer: f.source + "note newer",
        sourceDirty: true,
      }),
    ).toBe(true);
    expect(scope.status("checking")).toBe(false);
    expect(scope.validated(f.valid)).toBe(false);
    if (renew)
      await expect(scope.createParser().request(f.source, [])).rejects.toThrow(
        "Synthetic worker unavailable",
      );
    expect(f.core.view.sourceStatus).toBe("unavailable");
    expect(factory).not.toHaveBeenCalled();
    expect(f.core.replaceParser()).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(f.core.view.sourceStatus).toBe("checking");
  },
);
it("an old in-flight request aborts across restart without touching the retired parser", async () => {
  const f = await fixture(),
    scope = f.core.leaseSource(),
    client = scope.createParser(),
    parser = f.parser;
  const gate = deferred<Awaited<ReturnType<typeof parser.request>>>();
  parser.request.mockReturnValueOnce(gate.promise);
  const pending = client.request(f.source, []).catch((error) => error);
  scope.status("unavailable");
  expect(f.core.replaceParser()).toBe(true);
  const nextScope = f.core.leaseSource();
  expect(nextScope.generation).toBe(scope.generation + 1);
  expect(parser.dispose).toHaveBeenCalledTimes(1);
  expect(f.parser).not.toBe(parser);
  const fresh = nextScope.createParser();
  const result = await fresh.request(f.source, []);
  const before = parser.invalidate.mock.calls.length;
  client.dispose();
  client.invalidate();
  expect(parser.invalidate).toHaveBeenCalledTimes(before);
  gate.resolve(result);
  expect(await pending).toMatchObject({ name: "AbortError" });
});
it("retires the old generation even when termination and replacement fail", async () => {
  const f = await fixture(),
    old = f.core.leaseSource();
  old.status("unavailable");
  f.parser.dispose.mockImplementationOnce(() => {
    throw new Error("Synthetic termination failure");
  });
  vi.spyOn(f.ports, "createParser").mockImplementationOnce(() => {
    throw new Error("Synthetic creation failure");
  });
  expect(f.core.replaceParser()).toBe(false);
  expect(() => f.core.leaseSource().createParser()).toThrow(
    "Source parser is inactive",
  );
  expect(old.current()).toBe(false);
  expect(f.core.view.sourceStatus).toBe("unavailable");
  const current = f.core.leaseSource();
  expect(
    current.capture({
      ...f.core.view.capture!,
      sourceBuffer: "latest incomplete",
      sourceDirty: true,
    }),
  ).toBe(true);
  expect(() => current.createParser()).toThrow("Source parser is inactive");
  expect(f.core.replaceParser()).toBe(true);
  expect(current.current()).toBe(false);
});

it("refuses a source lease while bootstrap still owns generation zero", async () => {
  const f = await fixture();
  await f.core.dispose();
  const gate = deferred<ReturnType<typeof processRitualSourceV2Work>>();
  const parser = {
    request: vi.fn(async () => gate.promise),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const writer = new RitualDraftWriterV2(
    "synthetic-bootstrap-lease:" + createUuidV7(),
    { request: async (_name, _opts, cb) => cb({}) },
  );
  const core = new RitualEditorHostSessionV2(
    f.base,
    { ...f.ports, createParser: () => parser, createWriter: () => writer },
    { current: () => true, changed: vi.fn() },
  );
  cleanups.push(() => core.dispose());
  const starting = core.start();
  await vi.waitFor(() => expect(parser.request).toHaveBeenCalled());
  expect(core.view.capture).not.toBeNull();
  expect(core.view.sourceGeneration).toBe(0);
  expect(() => core.leaseSource()).toThrow("Source generation is inactive");
  gate.resolve(
    processRitualSourceV2Work({ id: 1, source: f.source, identities: [] }),
  );
  await starting;
  expect(core.leaseSource().current()).toBe(true);
  expect(core.leaseSource().generation).toBe(1);
});

it.each([false, true])(
  "an independent save proof does not clear checker failure (failedRestart=%s)",
  async (failedRestart) => {
    const f = await fixture();
    f.core.leaseSource().status("unavailable");
    if (failedRestart) {
      vi.spyOn(f.ports, "createParser").mockImplementationOnce(() => {
        throw new Error("Synthetic factory failure");
      });
      expect(f.core.replaceParser()).toBe(false);
    }
    expect(
      await f.core.save(async () => ({ kind: "valid", value: f.valid })),
    ).toBe("pending");
    expect(f.core.view.sourceStatus).toBe("unavailable");
    expect(f.core.replaceParser()).toBe(true);
  },
);
it("source content cannot carry stale visual-only recovery fields", async () => {
  const f = await fixture(true),
    scope = f.core.leaseSource();
  const poisoned = {
    ...f.core.view.capture!,
    sourceBuffer: f.source + "note newest",
    sourceDirty: true,
    sourceConflict: true,
    visualRecovery: { unexpected: true },
  };
  expect(scope.capture(poisoned)).toBe(true);
  const legacy = { ...poisoned, sourceBuffer: f.source + "note legacy newest" };
  expect(() => f.core.capture(legacy)).not.toThrow();
  await f.writer.run(async () => {});
  expect(f.row?.sourceConflict).toBe(false);
  expect(f.row?.sourceBuffer).toBe(legacy.sourceBuffer);
  expect(Object.hasOwn(f.row!, "visualRecovery")).toBe(false);
});
it("ordinary source recovery exports retained identity hints without a partial marker", async () => {
  const f = await fixture(),
    source = f.source + "note Words";
  const identities = [
    { at: source.indexOf("note") + 4, id: "Person0000000001" },
  ];
  f.core.leaseSource().capture({
    ...f.core.view.capture!,
    sourceBuffer: source,
    sourceDirty: true,
    sourceIdentities: identities,
  });
  await f.writer.run(async () => {});
  const exported = JSON.parse(f.core.exportJson());
  expect(exported.retained).toStrictEqual(f.row);
  expect(exported.retained.sourceIdentities).toEqual(identities);
  expect(Object.hasOwn(exported, "retainedRequiresCompatibleEditor")).toBe(
    false,
  );
});
