// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import {
  RitualEditorHostSessionV2,
  type RitualEditorVisualInputV2,
} from "./ritualEditorHostV2Session";
import type {
  PreparedRitualEditorTransferV2,
  RitualEditorTransferPortsV2,
  RitualEditorTransferScopeV2,
} from "./ritualEditorHostV2Transfer";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import { captureRitualSourceIdentitySnapshot } from "./ritualSourceIdentities";
import { RitualSourceV2Client } from "./ritualSourceV2Client";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import { createRitualSourceV2Fence } from "./ritualSourceV2Fence";
import { attachRitualSourceV2VisualBoundary } from "./ritualSourceV2VisualBoundary";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Work,
} from "./ritualSourceV2Work";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import { prepareRitualVisualV2 } from "./ritualVisualV2Mount";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  document.body.replaceChildren();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
async function fixture(
  config: {
    pending?: boolean;
    allow?: boolean;
    owns?: boolean;
    emptyHints?: boolean;
  } = {},
) {
  const source = "//- magickli-ritual-pug 2\r\nnote Words\r\n";
  const work = processRitualSourceV2Work({
    id: 1,
    source: source.replace(/\r\n/g, "\n"),
    identities: [],
  });
  if (!work.ok) throw Error("Invalid synthetic source");
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic transfer",
    documentJson: work.projection.documentJson,
  };
  let row: SemanticDraftV2 | undefined = {
    ...base,
    sourceBuffer: source,
    sourceDirty: false,
    sourceConflict: false,
    sourceDialect: "pug-v2",
    sourceIdentities: work.projection.baseIdentities,
    updatedAt: 1,
    pending: config.pending
      ? {
          version: 4,
          kind: "save",
          operationId: createUuidV7(),
          expectedActorId: base.ownerId,
          ritualId: base.ritualId,
          expectedRevisionId: base.baseRevisionId,
          expectedVersion: 1,
          source: base.documentJson,
          title: "Earlier sealed name",
        }
      : null,
  };
  let loadCurrent = true;
  const ownershipLoss = deferred<void>();
  const writer = new RitualDraftWriterV2(
    "synthetic-core-transfer:" + base.ritualId,
    {
      request: async (_name, _opts, cb) =>
        Promise.race([
          cb(config.owns === false ? null : {}),
          ownershipLoss.promise.then(() => {
            throw Error("Synthetic lock loss");
          }),
        ]),
    },
  );
  const parsers: ReturnType<typeof makeParser>[] = [];
  let workerSilent = false;
  function makeParser() {
    const worker = {
      onmessage: null as Worker["onmessage"],
      onerror: null as Worker["onerror"],
      onmessageerror: null as Worker["onmessageerror"],
      postMessage: vi.fn((work: RitualSourceV2Work) => {
        if (workerSilent) return;
        queueMicrotask(() =>
          worker.onmessage?.call(
            worker as unknown as Worker,
            new MessageEvent("message", {
              data: structuredClone(processRitualSourceV2Work(work)),
            }),
          ),
        );
      }),
      terminate: vi.fn(),
    };
    const client = new RitualSourceV2Client(worker);
    return {
      worker,
      request: vi.fn<RitualSourceV2Client["request"]>(
        client.request.bind(client),
      ),
      invalidate: vi.fn<RitualSourceV2Client["invalidate"]>(
        client.invalidate.bind(client),
      ),
      dispose: vi.fn<RitualSourceV2Client["dispose"]>(
        client.dispose.bind(client),
      ),
    };
  }
  const ports: RitualSourceHostPortsV2 = {
    store: {
      namespace: "magickli-harness-core-transfer",
      load: async () => row,
      save: vi.fn(async (draft) => {
        const checked = readSemanticDraftV2(draft, base.ownerId, base.ritualId);
        if (!checked) throw Error("Invalid synthetic row");
        row = structuredClone(checked);
      }),
      confirm: vi.fn(async () => false),
      clear: vi.fn(async () => false),
    },
    createWriter: () => writer,
    createParser: () => {
      const parser = makeParser();
      parsers.push(parser);
      return parser;
    },
    print: async () => source,
    transport: {
      save: vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(async () => ({
        ok: false,
        code: "UNAVAILABLE",
        message: "Synthetic unavailable",
        retryable: true,
      })),
    },
    operationId: createUuidV7,
    now: () => 1,
  };
  const changed = vi.fn();
  const core = new RitualEditorHostSessionV2(
    base,
    ports,
    { current: () => loadCurrent, changed },
    config.allow !== false,
  );
  await core.start();
  if (config.emptyHints)
    core.capture({
      ...core.view.capture!,
      sourceDirty: true,
      sourceIdentities: [],
    });
  const sourceScope = core.leaseSource();
  let sourceAlive = true;
  const parent = document.createElement("div"),
    destination = document.createElement("div");
  document.body.append(parent, destination);
  const editing = {
    ...createRitualSourceV2Editing(
      {
        current: () => sourceAlive && sourceScope.current(),
        adopt: readRitualSourceV2Document,
        createClient: sourceScope.createParser,
        onSnapshot(snapshot, dirty) {
          sourceScope.capture({
            documentJson: core.view.capture!.documentJson,
            sourceBuffer: editing.recovery().source,
            sourceIdentities: snapshot.sourceIdentities,
            sourceDirty: dirty || core.view.capture!.sourceDirty,
          });
        },
        onValidated: sourceScope.validated,
        onStatus: sourceScope.status,
        onError: vi.fn(),
      },
      {
        source: core.view.capture!.sourceBuffer,
        identities: core.view.capture!.sourceIdentities ?? [],
      },
    ),
  };
  const fence = createRitualSourceV2Fence();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: editing.recovery().source,
      extensions: [editing.extension, fence.extension],
    }),
  });
  const boundary = attachRitualSourceV2VisualBoundary({
    view,
    editing,
    fence,
    sourceCurrent: () => sourceAlive && sourceScope.current(),
  });
  const targets: Extract<
    ReturnType<typeof prepareRitualVisualV2>,
    { status: "ready" }
  >[] = [];
  const scopes: RitualEditorTransferScopeV2[] = [];
  const transfers: PreparedRitualEditorTransferV2[] = [];
  const input = (): Omit<RitualEditorVisualInputV2, "title"> => {
    const capture = inspectRitualVisualV2Capture(targets.at(-1)!.editor.state);
    return {
      rawJson: capture.rawJson,
      recovery: capture.recovery,
      validation: capture.validation,
      durability: capture.durability,
      documentJson: capture.document ? JSON.stringify(capture.document) : null,
    };
  };
  const destroy = vi.fn(() => {
    if (!sourceAlive) return;
    boundary.dispose();
    editing.remember(view);
    view.destroy();
    sourceAlive = false;
  });
  const bridge: RitualEditorTransferPortsV2 = {
    prepare: vi.fn(async (scope) => {
      scopes.push(scope);
      const result = await boundary.prepare({
        signal: scope.signal,
        current: scope.current,
        prepare: async (model) => {
          const target = prepareRitualVisualV2(model, {
            element: destination,
            label: "Synthetic target",
            current: scope.destinationCurrent,
            onUpdate: () => scope.capture(input()),
          });
          if (target.status !== "ready") return null;
          targets.push(target);
          return target;
        },
      });
      if (result.kind !== "prepared") return result;
      const prepared = {
        ...result,
        surface: targets.at(-1)!,
        inspect: vi.fn(input),
      };
      transfers.push(prepared);
      return prepared;
    }),
    destroyLeaving: destroy,
  };
  cleanups.push(async () => {
    destroy();
    for (const target of targets) target.dispose();
    await core.dispose();
  });
  return {
    base,
    source,
    core,
    ports,
    writer,
    view,
    editing,
    fence,
    boundary,
    sourceScope,
    targets,
    scopes,
    transfers,
    input,
    destroy,
    bridge,
    changed,
    get row() {
      return row;
    },
    get parser() {
      return parsers.at(-1)!;
    },
    deactivate() {
      loadCurrent = false;
    },
    loseOwnership() {
      ownershipLoss.resolve();
    },
    silenceWorker(value: boolean) {
      workerSilent = value;
    },
    type(text: string) {
      view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
    },
  };
}

it("adopts actual PM, raw CRLF, newly checked hints and latest name without changing unknown P", async () => {
  const f = await fixture({ pending: true, emptyHints: true });
  const pending = JSON.stringify(f.core.view.pending),
    generation = f.sourceScope.generation;
  const prepare = f.bridge.prepare;
  f.bridge.prepare = async (scope) => {
    const prepared = await prepare(scope);
    f.core.captureTitle("Latest name");
    return prepared;
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  expect(f.destroy).toHaveBeenCalledTimes(1);
  expect(f.view.dom.isConnected).toBe(false);
  expect(f.targets[0].editor.isEditable).toBe(true);
  expect(f.sourceScope.current()).toBe(false);
  expect(f.core.view).toMatchObject({
    mode: "visual",
    sourceGeneration: generation + 1,
    switching: false,
    surfaceCleanup: false,
    liveTitle: "Latest name",
  });
  expect(f.core.view.capture).toMatchObject({
    sourceBuffer: f.source,
    sourceDirty: false,
    sourceConflict: false,
    title: "Latest name",
  });
  expect(f.transfers[0].observedIdentities).toEqual([]);
  expect(f.core.view.capture!.sourceIdentities).toEqual(
    f.transfers[0].projection.identities,
  );
  await f.core.flushLocal();
  expect(f.row).toMatchObject({ sourceBuffer: f.source, sourceDirty: false });
  expect(f.row!.visualRecovery).toEqual(f.core.view.visualInput!.recovery);
  expect(JSON.stringify(f.row!.pending)).toBe(pending);
  expect(f.scopes[0].signal.aborted).toBe(false);
  expect(f.scopes[0].current()).toBe(false);
  expect(f.scopes[0].destinationCurrent()).toBe(true);
  expect(f.transfers[0].dispose()).toEqual({ kind: "closed" });
  expect(f.core.view.surfaceCleanup).toBe(false);
  f.targets[0].editor.commands.insertContent(" continues");
  expect(f.core.view.visualInput!.rawJson).toContain("continues");
  expect(f.core.view.liveTitle).toBe("Latest name");
  await f.core.flushLocal();
  expect(f.row!.visualRecovery!.editorJson).toContain("continues");
  expect(JSON.stringify(f.core.view.pending)).toBe(pending);
  expect(JSON.stringify(f.row!.pending)).toBe(pending);
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.parser.dispose).toHaveBeenCalledTimes(1);
  await f.core.dispose();
  expect(f.scopes[0].destinationCurrent()).toBe(false);
});

it.each([false, true])(
  "handles a throwing forward physical adapter after retirement=%s",
  async (afterRetire) => {
    const f = await fixture();
    const prepare = f.bridge.prepare;
    f.bridge.prepare = async (scope) => {
      const result = await prepare(scope);
      if (result.kind === "prepared")
        result.finish = (retire) => {
          if (afterRetire) retire();
          throw Error("Synthetic physical adapter failure");
        };
      return result;
    };
    expect(await f.core.switchSourceToVisual(f.bridge)).toBe(
      afterRetire ? "blocked" : "unavailable",
    );
    expect(f.core.view.capture?.sourceBuffer).toBe(f.source);
    expect(f.core.view.writable).toBe(!afterRetire);
    expect(f.targets.every((target) => target.editor.isDestroyed)).toBe(true);
  },
);
it.each([false, true])(
  "keeps Source owned and autosaving during transfer (pending=%s)",
  async (pending) => {
    const f = await fixture({ pending }),
      gate = deferred<Awaited<ReturnType<typeof f.bridge.prepare>>>();
    const prepare = vi.fn(
      async (_scope: RitualEditorTransferScopeV2) => gate.promise,
    );
    const operation = f.core.switchSourceToVisual({ ...f.bridge, prepare });
    await Promise.resolve();
    expect(f.core.view.switching).toBe(true);
    f.type("\nnote Newer");
    f.core.captureTitle("Newest name");
    expect(f.core.view.writable).toBe(true);
    const flush = vi.fn();
    expect(await f.core.save(flush)).toBe("busy");
    expect(await f.core.saveVisual(flush)).toBe("busy");
    expect(await f.core.retryPending()).toBe("busy");
    expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
    f.core.status("unavailable");
    const generation = f.core.view.sourceGeneration;
    expect(f.core.replaceParser()).toBe(false);
    expect(f.core.view.sourceGeneration).toBe(generation);
    expect(flush).not.toHaveBeenCalled();
    await f.core.flushLocal();
    expect(f.row!.sourceBuffer).toContain("Newer");
    expect(f.row!.title).toBe("Newest name");
    gate.resolve({ kind: "busy" });
    expect(await operation).toBe("busy");
    expect(f.core.view.switching).toBe(false);
    expect(f.sourceScope.current()).toBe(true);
    expect(f.destroy).not.toHaveBeenCalled();
  },
);
it("retains newer Source input during real target preparation", async () => {
  const f = await fixture(),
    prepare = f.bridge.prepare;
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    f.type("\nnote Latest");
    return result;
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("invalid");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.view.state.readOnly).toBe(false);
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.core.view.capture!.sourceBuffer).toContain("Latest");
  expect(f.sourceScope.current()).toBe(true);
});
it.each(["title", "source"])(
  "recreates a fresh Source generation from latest %s input captured during physical destruction",
  async (kind) => {
    const f = await fixture(),
      lastValid = JSON.stringify(f.core.document);
    const destroy = f.destroy;
    f.bridge.destroyLeaving = () => {
      expect(f.sourceScope.current()).toBe(true);
      if (kind === "source") f.type("\nnote Final");
      f.core.captureTitle("Final name");
      destroy();
    };
    expect(await f.core.switchSourceToVisual(f.bridge)).toBe("recreate-source");
    expect(f.core.view).toMatchObject({
      mode: "source",
      sourceGeneration: f.sourceScope.generation + 1,
      sourceStatus: "checking",
    });
    expect(f.sourceScope.current()).toBe(false);
    expect(f.core.leaseSource().current()).toBe(true);
    expect(f.targets[0].editor.isDestroyed).toBe(true);
    expect(f.core.view.capture!.sourceDirty).toBe(true);
    expect(f.core.view.capture!.title).toBe("Final name");
    expect(f.core.view.capture!.documentJson).toBe(lastValid);
    if (kind === "source")
      expect(f.core.view.capture!.sourceBuffer).toContain("Final");
    await f.core.flushLocal();
    expect(f.row!.title).toBe("Final name");
  },
);
it("blocks ambiguous physical cleanup but keeps late safe Source/name frames durable through disposal", async () => {
  const f = await fixture();
  f.bridge.destroyLeaving = () => {
    f.type("\nnote In cleanup");
    throw Error("Synthetic physical failure");
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  expect(f.core.view).toMatchObject({
    phase: "read-only",
    surfaceCleanup: true,
    issue: "projection",
    writable: false,
  });
  expect(f.sourceScope.current()).toBe(true);
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  const hold = deferred<void>();
  f.ports.store.save = vi.fn(async (row) => {
    await hold.promise;
    Object.assign(f.row!, row);
  });
  f.type("\nnote Last pending input");
  f.core.captureTitle("Last pending name");
  const latest = f.core.view.sequence;
  expect(f.core.view.durableSequence).toBeLessThan(latest);
  const closing = f.core.dispose();
  hold.resolve();
  await closing;
  expect(f.core.view.durableSequence).toBe(latest);
  expect(f.row!.sourceBuffer).toContain("Last pending input");
  expect(f.row!.title).toBe("Last pending name");
});
it("a prior write failure cannot clear terminal physical cleanup or its primary notice", async () => {
  const f = await fixture({ pending: true }),
    hold = deferred<void>();
  f.ports.store.save = vi.fn(async () => {
    await hold.promise;
    throw Error("Synthetic IO failure");
  });
  f.core.captureTitle("Accepted before switch");
  f.bridge.destroyLeaving = () => {
    throw Error("Synthetic physical failure");
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  hold.resolve();
  await f.writer.run(async () => {});
  expect(f.core.view).toMatchObject({
    phase: "read-only",
    issue: "projection",
    surfaceCleanup: true,
    persistenceIssue: "local-write",
  });
  f.type("\nnote Memory only");
  expect(JSON.parse(f.core.exportJson()).live.sourceBuffer).toContain(
    "Memory only",
  );
  await expect(f.core.flushLocal()).rejects.toThrow("not durable");
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(await f.core.retryPending()).toBe("busy");
});
it("checks complete-row capacity before destroying Source and never treats a barrier as durability", async () => {
  const f = await fixture();
  f.core.captureTitle("x".repeat(40_001));
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.core.view.issue).toBe("draft-limit");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  await expect(f.core.flushLocal()).rejects.toThrow("not durable");
  expect(JSON.parse(f.core.exportJson()).live.title).toHaveLength(40_001);
});
it("times out promptly but reserves a noncooperative bridge until late cleanup", async () => {
  const f = await fixture(),
    gate = deferred<Awaited<ReturnType<typeof f.bridge.prepare>>>();
  let scope!: RitualEditorTransferScopeV2;
  const operation = f.core.switchSourceToVisual(
    {
      ...f.bridge,
      prepare: async (value) => {
        scope = value;
        return gate.promise;
      },
    },
    10,
  );
  expect(await operation).toBe("unavailable");
  expect(scope.signal.aborted).toBe(true);
  expect(f.core.view.switching).toBe(true);
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  f.type("\nnote While cleaning");
  gate.resolve({ kind: "busy" });
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  expect(f.core.view.capture!.sourceBuffer).toContain("While cleaning");
  expect(f.sourceScope.current()).toBe(true);
  expect(await f.core.save(() => f.editing.flush(f.view))).toBe("pending");
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
});
it("cancels a delivered preparation and destroys its late hidden target", async () => {
  const f = await fixture(),
    prepare = f.bridge.prepare,
    gate = deferred<void>();
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    await gate.promise;
    return result;
  };
  const operation = f.core.switchSourceToVisual(f.bridge);
  await vi.waitFor(() => expect(f.transfers).toHaveLength(1));
  f.core.cancelSourceToVisual();
  expect(await operation).toBe("unavailable");
  expect(f.core.view.switching).toBe(true);
  gate.resolve();
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.scopes[0].destinationCurrent()).toBe(false);
  expect(f.sourceScope.current()).toBe(true);
  expect(f.destroy).not.toHaveBeenCalled();
});
it("keeps the adopted target owned even if notification or old-parser termination throws", async () => {
  const f = await fixture();
  f.parser.dispose.mockImplementationOnce(() => {
    throw Error("Synthetic terminate failure");
  });
  f.changed.mockImplementation((view) => {
    if (view.mode === "visual") throw Error("Synthetic notification failure");
  });
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  expect(f.targets[0].editor.isDestroyed).toBe(false);
  expect(f.scopes[0].destinationCurrent()).toBe(true);
  expect(f.core.view.mode).toBe("visual");
  f.targets[0].editor.commands.insertContent(" still owned");
  expect(f.core.view.visualInput!.rawJson).toContain("still owned");
});
it.each(["invalid", "unavailable", "busy"] as const)(
  "retains Source after an early %s result",
  async (kind) => {
    const f = await fixture();
    expect(
      await f.core.switchSourceToVisual({
        ...f.bridge,
        prepare: async () => ({ kind }),
      }),
    ).toBe(kind);
    expect(f.core.view.switching).toBe(false);
    expect(f.sourceScope.current()).toBe(true);
    expect(f.destroy).not.toHaveBeenCalled();
  },
);
it("default Source-only coordination cannot call a physical bridge", async () => {
  const f = await fixture({ allow: false });
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("inactive");
  expect(f.bridge.prepare).not.toHaveBeenCalled();
  expect(f.core.view).not.toHaveProperty("switching");
});
it.each(["semantic", "raw", "durability", "validation", "observed"] as const)(
  "refuses a mismatched %s preparation before physical finish",
  async (field) => {
    const f = await fixture(),
      prepare = f.bridge.prepare;
    f.bridge.prepare = async (scope) => {
      const result = await prepare(scope);
      if (result.kind !== "prepared") return result;
      if (field === "observed") return { ...result, observedIdentities: [] };
      const inspect = result.inspect;
      return {
        ...result,
        inspect: () => ({
          ...inspect(),
          ...(field === "semantic"
            ? {
                documentJson:
                  '{"format":"magickli-ritual","version":2,"nodes":[]}',
              }
            : {}),
          ...(field === "raw" ? { rawJson: "{}" } : {}),
          ...(field === "durability" ? { durability: "lag" as const } : {}),
          ...(field === "validation" ? { validation: "busy" as const } : {}),
        }),
      };
    };
    expect(await f.core.switchSourceToVisual(f.bridge)).toBe("invalid");
    expect(f.destroy).not.toHaveBeenCalled();
    expect(f.targets[0].editor.isDestroyed).toBe(true);
    expect(f.view.state.readOnly).toBe(false);
    expect(f.sourceScope.current()).toBe(true);
  },
);
it("retains the original physical pane if the actual fence refuses", async () => {
  const f = await fixture();
  vi.spyOn(f.fence, "lock").mockReturnValueOnce(null);
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("retained");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.sourceScope.current()).toBe(true);
  expect(f.core.view.sourceGeneration).toBe(f.sourceScope.generation);
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("uses the full pin when inspection changes only the ritual name", async () => {
  const f = await fixture(),
    prepare = f.bridge.prepare;
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    if (result.kind !== "prepared") return result;
    const inspect = result.inspect;
    return {
      ...result,
      inspect: () => {
        const input = inspect();
        f.core.captureTitle("During inspection");
        return input;
      },
    };
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.core.view.capture!.title).toBe("During inspection");
  await f.core.flushLocal();
  expect(f.row!.title).toBe("During inspection");
});
it("propagates an early physical cleanup failure and preserves subsequent name/input writes", async () => {
  const f = await fixture(),
    original = f.editing.holdProjection;
  f.editing.holdProjection = (view) => {
    const hold = original(view);
    return hold
      ? {
          ...hold,
          release() {
            hold.release();
            throw Error("Synthetic release failure");
          },
        }
      : null;
  };
  const prepare = f.bridge.prepare;
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    f.type("\nnote After preparation");
    return result;
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  expect(f.destroy).not.toHaveBeenCalled();
  f.core.captureTitle("After physical refusal");
  f.type("\nnote Late raw");
  await f.core.flushLocal();
  expect(f.core.view).toMatchObject({
    phase: "read-only",
    surfaceCleanup: true,
    issue: "projection",
  });
  expect(f.row!.title).toBe("After physical refusal");
  expect(f.row!.sourceBuffer).toContain("Late raw");
});
it("disposes a prepared result on abandoned load without mounting fallback", async () => {
  const f = await fixture(),
    prepare = f.bridge.prepare;
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    f.deactivate();
    return result;
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.scopes[0].destinationCurrent()).toBe(false);
});
it("refuses switching during a held pending write and HTTP request", async () => {
  const f = await fixture(),
    write = deferred<void>(),
    network = deferred<void>();
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (row) => {
    await write.promise;
    return save(row);
  });
  f.ports.transport.save = vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(
    async () => {
      await network.promise;
      return {
        ok: false,
        code: "UNAVAILABLE",
        message: "Synthetic unknown",
        retryable: true,
      };
    },
  );
  const saving = f.core.save(() => f.editing.flush(f.view));
  await vi.waitFor(() => expect(f.ports.store.save).toHaveBeenCalled());
  expect(f.core.view.phase).toBe("saving");
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  write.resolve();
  await vi.waitFor(() => expect(f.ports.transport.save).toHaveBeenCalled());
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(f.bridge.prepare).not.toHaveBeenCalled();
  network.resolve();
  expect(await saving).toBe("pending");
  const pending = JSON.stringify(f.core.view.pending);
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  await f.core.flushLocal();
  expect(JSON.stringify(f.row!.pending)).toBe(pending);
  expect(JSON.stringify(f.core.view.pending)).toBe(pending);
  expect(f.ports.transport.save).toHaveBeenCalledTimes(1);
});
it("a checker failure requires explicit retry before preparation", async () => {
  const f = await fixture();
  f.core.status("unavailable");
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("unavailable");
  expect(f.bridge.prepare).not.toHaveBeenCalled();
});
it("cannot switch without write ownership", async () => {
  const f = await fixture({ owns: false });
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("inactive");
  expect(f.bridge.prepare).not.toHaveBeenCalled();
  await expect(f.core.flushLocal()).rejects.toThrow("not durable");
});
it("refuses preparation exceptions and clears the operation", async () => {
  const f = await fixture();
  expect(
    await f.core.switchSourceToVisual({
      ...f.bridge,
      prepare: async () => {
        throw Error("Synthetic preparation failure");
      },
    }),
  ).toBe("unavailable");
  expect(f.core.view.switching).toBe(false);
  expect(f.sourceScope.current()).toBe(true);
});
it("a failed destination nonce cannot become current when a later target activates", async () => {
  const f = await fixture();
  vi.spyOn(f.fence, "lock").mockReturnValueOnce(null);
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("retained");
  const first = f.scopes[0];
  expect(first.destinationCurrent()).toBe(false);
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  const next = f.scopes[1],
    before = f.core.view.sequence;
  expect(first.destinationCurrent()).toBe(false);
  expect(next.destinationCurrent()).toBe(true);
  expect(first.capture(f.input())).toBe(false);
  expect(f.core.view.sequence).toBe(before);
  f.targets[1].editor.commands.insertContent(" successor");
  expect(f.core.view.visualInput!.rawJson).toContain("successor");
});
it("an unexpected writer loss refuses the target while retaining latest Source memory", async () => {
  const f = await fixture(),
    prepare = f.bridge.prepare;
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    f.loseOwnership();
    await f.writer.ended;
    return result;
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.core.view).toMatchObject({ phase: "read-only", issue: "ownership" });
  f.type("\nnote Memory after loss");
  expect(JSON.parse(f.core.exportJson()).live.sourceBuffer).toContain(
    "Memory after loss",
  );
  await expect(f.core.flushLocal()).rejects.toThrow("not durable");
});
it("reentrant cancellation before preparation does not leave a reservation", async () => {
  const f = await fixture();
  f.changed.mockImplementation((view) => {
    if (view.switching) f.core.cancelSourceToVisual();
  });
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("busy");
  expect(f.bridge.prepare).not.toHaveBeenCalled();
  expect(f.core.view.switching).toBe(false);
  expect(f.sourceScope.current()).toBe(true);
});
it("abandoned load during destruction never activates a target or offers fallback", async () => {
  const f = await fixture();
  f.bridge.destroyLeaving = () => {
    f.type(" final");
    f.destroy();
    f.deactivate();
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("inactive");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.core.view.sourceGeneration).toBe(f.sourceScope.generation);
  expect(JSON.parse(f.core.exportJson()).live.sourceBuffer).toContain("final");
});
it("a capacity-rejected latest name cannot drop earlier accepted frames behind blocked cleanup", async () => {
  const f = await fixture(),
    hold = deferred<void>();
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (row) => {
    await hold.promise;
    return save(row);
  });
  f.core.captureTitle("Accepted before cleanup");
  f.bridge.destroyLeaving = () => {
    throw Error("Synthetic physical failure");
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  const acceptedSequence = f.core.view.sequence;
  f.core.captureTitle("x".repeat(40_001));
  const flush = f.core.flushLocal().catch((error) => error);
  hold.resolve();
  expect(await flush).toBeInstanceOf(Error);
  expect(f.core.view.durableSequence).toBe(acceptedSequence);
  expect(f.core.view.sequence).toBeGreaterThan(acceptedSequence);
  expect(f.row!.title).toBe("Accepted before cleanup");
  expect(f.row!.sourceDirty).toBe(true);
  expect(f.core.view).toMatchObject({
    phase: "read-only",
    issue: "projection",
    persistenceIssue: "draft-limit",
  });
  expect(JSON.parse(f.core.exportJson())).toMatchObject({
    surfaceCleanup: true,
    live: { title: "x".repeat(40_001) },
  });
});
it("notification failure cannot turn a clean Source recreation into blocked cleanup", async () => {
  const f = await fixture(),
    generation = f.sourceScope.generation;
  f.changed.mockImplementation((view) => {
    if (view.mode === "source" && view.sourceGeneration > generation)
      throw Error("Synthetic notification failure");
  });
  f.bridge.destroyLeaving = () => {
    f.type("\nnote Final raw");
    f.destroy();
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("recreate-source");
  await f.core.flushLocal();
  expect(f.core.view).toMatchObject({
    mode: "source",
    surfaceCleanup: false,
    phase: "editing",
    sourceStatus: "checking",
  });
  expect(f.row!.sourceBuffer).toContain("Final raw");
});
it("the real boundary and worker client settle on timeout even when worker messages never reply", async () => {
  const f = await fixture({ pending: true });
  f.silenceWorker(true);
  const operation = f.core.switchSourceToVisual(f.bridge, 500);
  await vi.waitFor(() => expect(f.parser.request).toHaveBeenCalledTimes(2));
  expect(f.targets).toHaveLength(0);
  expect(await operation).toBe("unavailable");
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  // The real invalidate rejects the held request, without waiting for the
  // client's 30-second worker timeout. An explicit crash then exposes restart.
  f.parser.worker.onerror?.call(
    f.parser.worker as unknown as Worker,
    new ErrorEvent("error"),
  );
  await vi.waitFor(() => expect(f.core.view.sourceStatus).toBe("unavailable"));
  f.destroy();
  f.silenceWorker(false);
  expect(f.core.replaceParser()).toBe(true);
  expect(await f.core.retryPending()).toBe("pending");
  expect(f.ports.transport.save).toHaveBeenCalledTimes(1);
});
it("a delayed blocked snapshot cannot replace newer Core raw input", async () => {
  const f = await fixture(),
    original = f.editing.holdProjection;
  f.editing.holdProjection = (view) => {
    const hold = original(view);
    return hold
      ? {
          ...hold,
          release() {
            hold.release();
            throw Error("Synthetic release failure");
          },
        }
      : null;
  };
  const prepare = f.bridge.prepare;
  let oldRaw = "";
  f.bridge.prepare = async (scope) => {
    const result = await prepare(scope);
    if (result.kind !== "prepared") return result;
    const blocked = result.dispose();
    if (blocked.kind !== "blocked")
      throw Error("Expected synthetic blocked cleanup");
    oldRaw = blocked.recovery.source;
    f.type("\nnote Newer than blocked result");
    return blocked;
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  await f.core.flushLocal();
  expect(f.core.view.capture!.sourceBuffer).toContain(
    "Newer than blocked result",
  );
  expect(f.row!.sourceBuffer).toContain("Newer than blocked result");
  expect(JSON.parse(f.core.exportJson()).physicalRecovery.source).toBe(oldRaw);
});
it.each([false, true])(
  "disposal aborts preparation and safely cleans late results (noncooperative=%s)",
  async (delayed) => {
    const f = await fixture(),
      prepare = f.bridge.prepare,
      gate = deferred<void>();
    f.bridge.prepare = async (scope) => {
      const result = await prepare(scope);
      if (delayed) await gate.promise;
      return result;
    };
    const operation = f.core.switchSourceToVisual(f.bridge);
    if (delayed) await vi.waitFor(() => expect(f.transfers).toHaveLength(1));
    await f.core.dispose();
    expect(["unavailable", "busy"]).toContain(await operation);
    gate.resolve();
    await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
    expect(f.core.view.phase).toBe("disposed");
    expect(f.targets.every((target) => target.editor.isDestroyed)).toBe(true);
    expect(f.destroy).not.toHaveBeenCalled();
  },
);
it("a failed older Source write leaves the activated target recoverable beside the intact Source row", async () => {
  const f = await fixture(),
    hold = deferred<void>();
  f.ports.store.save = vi.fn(async () => {
    await hold.promise;
    throw Error("Synthetic earlier IO failure");
  });
  f.core.captureTitle("New name before switch");
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  hold.resolve();
  await f.writer.run(async () => {});
  expect(f.core.view).toMatchObject({
    mode: "visual",
    phase: "local-error",
    issue: "local-write",
  });
  expect(f.row!.sourceBuffer).toBe(f.source);
  expect(f.row!.visualRecovery).toBeUndefined();
  expect(f.ports.store.save).toHaveBeenCalledTimes(1);
  expect(f.core.view.visualInput!.recovery).not.toBeNull();
  expect(f.targets[0].editor.isDestroyed).toBe(false);
});
it("a notification after P commits cannot hide the durable request or prevent HTTP", async () => {
  const f = await fixture();
  f.changed.mockImplementation((view) => {
    if (view.phase === "saving" && view.pending)
      throw Error("Synthetic post-commit notification");
  });
  expect(await f.core.save(() => f.editing.flush(f.view))).toBe("pending");
  expect(f.ports.transport.save).toHaveBeenCalledTimes(1);
  expect(f.changed.mock.results.some((result) => result.type === "throw")).toBe(
    true,
  );
  expect(f.row!.pending).toEqual(f.core.view.pending);
  expect(f.core.view).toMatchObject({ phase: "pending", writable: true });
});
it("a notification after visual confirmation cannot pause later local edits", async () => {
  const f = await fixture({ pending: true });
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  await f.core.flushLocal();
  const revisionId = createUuidV7();
  f.ports.transport.save = vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(
    async () => ({
      ok: true,
      replayed: false,
      ritualId: f.base.ritualId,
      revisionId,
      version: 2,
      updatedAt: "2026-11-19T00:00:00.000Z",
    }),
  );
  f.ports.store.confirm = vi.fn<RitualSourceHostPortsV2["store"]["confirm"]>(
    async (receipt) => {
      await f.ports.store.save({
        ...f.row!,
        pending: null,
        baseRevisionId: receipt.expectedRevisionId,
        baseVersion: receipt.expectedVersion,
      });
      return "retained-recovery";
    },
  );
  f.changed.mockImplementation((view) => {
    if (view.phase === "editing" && !view.pending)
      throw Error("Synthetic acknowledged notification");
  });
  expect(await f.core.retryPending()).toBe("saved");
  expect(f.changed.mock.results.some((result) => result.type === "throw")).toBe(
    true,
  );
  expect(f.core.view).toMatchObject({
    mode: "visual",
    phase: "editing",
    writable: true,
    pending: null,
  });
  f.changed.mockReset();
  f.targets[0].editor.commands.insertContent(" after confirmation");
  await f.core.flushLocal();
  expect(f.row!.visualRecovery!.editorJson).toContain("after confirmation");
  expect(f.row!.baseRevisionId).toBe(revisionId);
});
it("persists final remember-only input when physical destruction remains blocked", async () => {
  const f = await fixture(),
    finalSource = f.source + "\nnote Remembered only",
    oldSnapshot = captureRitualSourceIdentitySnapshot(f.view.state);
  f.bridge.destroyLeaving = () => {
    f.view.setState(
      EditorState.create({
        doc: finalSource,
        extensions: [f.editing.extension, f.fence.extension],
      }),
    );
    f.editing.remember(f.view);
    // No generation snapshot callback published this new state to Core.
    expect(f.core.view.capture!.sourceBuffer).toBe(f.source);
    throw Error("Synthetic teardown failure");
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  await f.core.flushLocal();
  expect(f.row!.sourceBuffer).toBe(f.editing.recovery().source);
  expect(f.core.view.sourceStatus).toBe("checking");
  expect(
    f.sourceScope.validated({
      snapshot: oldSnapshot,
      document: readRitualSourceV2Document(f.base.documentJson)!,
    }),
  ).toBe(false);
  expect(f.row!.sourceBuffer).toContain("Remembered only");
  expect(f.row!.sourceDirty).toBe(true);
});
it.each(["blocked", "recreate-source"] as const)(
  "retains final raw with empty hints after a %s result has faulty offsets",
  async (kind) => {
    const f = await fixture(),
      prepare = f.bridge.prepare;
    let observedKind: string | undefined,
      exactSource = "";
    f.bridge.prepare = async (scope) => {
      const result = await prepare(scope);
      if (result.kind !== "prepared") return result;
      return {
        ...result,
        finish: (destroy) => {
          const outcome = result.finish(destroy);
          observedKind = outcome.kind;
          if (outcome.kind !== kind) throw Error("Unexpected physical result");
          exactSource = outcome.recovery.source;
          return {
            ...outcome,
            recovery: {
              ...outcome.recovery,
              identities: [
                {
                  at: outcome.recovery.source.length + 100,
                  id: "Head000000000001",
                },
              ],
            },
          };
        },
      };
    };
    f.bridge.destroyLeaving = () => {
      f.type("\nnote Latest raw survives bad hints");
      if (kind === "blocked") throw Error("Synthetic teardown failure");
      f.destroy();
    };
    expect(await f.core.switchSourceToVisual(f.bridge)).toBe(kind);
    await f.core.flushLocal();
    expect(observedKind).toBe(kind);
    expect(f.row!.sourceBuffer).toBe(exactSource);
    expect(f.row!.sourceBuffer).toContain("Latest raw survives bad hints");
    expect(f.row!.sourceIdentities).toEqual([]);
    expect(f.row!.sourceDirty).toBe(true);
    if (kind === "blocked")
      expect(
        JSON.parse(f.core.exportJson()).physicalRecovery.identities,
      ).toEqual([]);
  },
);
it("a cancellation queued by Source retirement cannot abort the adopted Visual lifetime", async () => {
  const f = await fixture();
  f.bridge.destroyLeaving = () => {
    f.destroy();
    queueMicrotask(() => f.core.cancelSourceToVisual());
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  expect(f.scopes[0].signal.aborted).toBe(false);
  expect(f.scopes[0].destinationCurrent()).toBe(true);
  f.targets[0].editor.commands.insertContent(" still captured");
  expect(f.core.view.visualInput!.rawJson).toContain("still captured");
});

it("Core disposal queued during Source retirement closes the adopted lifetime once", async () => {
  const f = await fixture();
  let closed: Promise<void> | undefined;
  f.bridge.destroyLeaving = () => {
    f.destroy();
    queueMicrotask(() => {
      closed = f.core.dispose();
    });
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("activated");
  await closed;
  expect(f.scopes[0].signal.aborted).toBe(true);
  expect(f.scopes[0].destinationCurrent()).toBe(false);
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.core.view.phase).toBe("disposed");
});
it("shares the close promise with a pending transfer's abort listener", async () => {
  const f = await fixture(),
    started = deferred<void>();
  const late =
    deferred<Awaited<ReturnType<RitualEditorTransferPortsV2["prepare"]>>>();
  let recursive: Promise<void> | undefined;
  const switching = f.core.switchSourceToVisual({
    prepare: (scope) => {
      scope.signal.addEventListener(
        "abort",
        () => {
          recursive = f.core.dispose();
        },
        { once: true },
      );
      started.resolve();
      return late.promise;
    },
    destroyLeaving: f.destroy,
  });
  await started.promise;
  const closeWriter = vi.spyOn(f.writer, "dispose");
  const closing = f.core.dispose();
  expect(recursive).toBe(closing);
  await closing;
  late.resolve({ kind: "busy" });
  expect(await switching).toBe("unavailable");
  expect(closeWriter).toHaveBeenCalledTimes(1);
  expect(f.core.view.phase).toBe("disposed");
});

it("a blocked transfer retains actual teardown composition instead of overwriting it with its result", async () => {
  const f = await fixture(),
    lease = f.core.leaseSource();
  f.bridge.destroyLeaving = () => {
    expect(
      lease.retainPhysical({
        text: "Actual teardown raw",
        encoding: "pug-v2-source",
        identities: null,
        lineEndings: "normalized",
        unsettled: {
          reason: "composition",
          domText: "Unsettled שלום",
          partial: true,
        },
      }),
    ).toBe(true);
    throw Error("Synthetic physical teardown failure");
  };
  expect(await f.core.switchSourceToVisual(f.bridge)).toBe("blocked");
  const handle = f.core.captureRetirementRecovery()!;
  const file = JSON.parse(f.core.exportRetirementJson(handle).json);
  expect(file.physical).toEqual([
    expect.objectContaining({
      surface: "source",
      text: "Actual teardown raw",
      unsettled: {
        reason: "composition",
        domText: "Unsettled שלום",
        partial: true,
      },
    }),
  ]);
  expect(JSON.parse(f.core.exportJson()).physicalRecovery.source).toBe(
    f.editing.recovery().source,
  );
});
