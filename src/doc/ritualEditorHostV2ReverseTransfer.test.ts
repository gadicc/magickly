// @vitest-environment node
import { EditorState } from "@codemirror/state";
import { afterEach, expect, it, type Mock, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import type {
  PreparedRitualEditorReverseV2,
  RitualEditorReversePortsV2,
  RitualEditorReverseSeedV2,
  RitualEditorReverseSourceRecoveryV2,
} from "./ritualEditorHostV2ReverseTransfer";
import {
  type PreparedRitualEditorVisualV2,
  RitualEditorHostSessionV2,
  type RitualEditorVisualPortsV2,
} from "./ritualEditorHostV2Session";
import type { RitualEditorTransferPortsV2 } from "./ritualEditorHostV2Transfer";
import { printRitualPugV2 } from "./ritualPugV2";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import {
  captureRitualVisualV2Raw,
  type RitualVisualV2RawCapture,
} from "./ritualVisualV2Capture";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";
import {
  ritualVisualV2Schema,
  semanticV2FromPreparedTiptap,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

type Parser = ReturnType<RitualEditorVisualPortsV2["createParser"]>;
type TestParser = {
  request: Mock<Parser["request"]>;
  invalidate: Mock<Parser["invalidate"]>;
  dispose: Mock<Parser["dispose"]>;
};
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const close of cleanups.splice(0)) await close();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function visual(text = "Synthetic words") {
  const parsed = processRitualSourceV2Work({
    id: 1,
    source: `//- magickli-ritual-pug 2\nnote ${text}\n`,
    identities: [],
  });
  if (!parsed.ok) throw Error("Invalid synthetic fixture");
  const document = readRitualSourceV2Document(parsed.projection.documentJson)!;
  const raw = captureRitualVisualV2Raw(
    ritualVisualV2Schema.nodeFromJSON(semanticV2ToTiptap(document)),
  );
  if (raw.durability !== "ready") throw Error("Expected checked raw fixture");
  return { document, raw, json: JSON.stringify(document) };
}
function checkedSource(
  source: RitualEditorReverseSourceRecoveryV2,
  document: RitualEditorReverseSeedV2["document"],
) {
  const state = EditorState.create({
    doc: source.source,
    extensions: [ritualSourceIdentityHistory],
  });
  const seeded = state.update({
    effects: seedRitualSourceIdentities(source.identities, state.doc.length),
  }).state;
  return { snapshot: captureRitualSourceIdentitySnapshot(seeded), document };
}
type BridgeState = {
  seed: RitualEditorReverseSeedV2;
  parser: ReturnType<RitualEditorReverseSeedV2["lease"]["createParser"]>;
  prepared: PreparedRitualEditorReverseV2;
  source: RitualEditorReverseSourceRecoveryV2;
  closed: boolean;
};
async function fixture(
  config: { allow?: boolean; owns?: boolean; pending?: boolean } = {},
) {
  const origin = visual();
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic reverse",
    documentJson: origin.json,
  };
  let row: SemanticDraftV2 = {
    ...base,
    sourceBuffer: "stale unparsed source cache",
    sourceIdentities: [],
    sourceDirty: false,
    sourceConflict: false,
    sourceDialect: "pug-v2",
    visualRecovery: origin.raw.recovery,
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
          source: origin.json,
          title: "Earlier sealed title",
        }
      : null,
  };
  let current = true;
  const ownershipLoss = deferred<void>();
  const writer = new RitualDraftWriterV2("synthetic-reverse:" + base.ritualId, {
    request: async (_name, _options, cb) =>
      Promise.race([
        cb(config.owns === false ? null : {}),
        ownershipLoss.promise.then(() => {
          throw Error("Synthetic ownership loss");
        }),
      ]),
  });
  const parsers: TestParser[] = [];
  function makeParser(): TestParser {
    const parser = {
      request: vi.fn(
        async (
          source: string,
          identities: Parameters<
            typeof processRitualSourceV2Work
          >[0]["identities"],
        ) => processRitualSourceV2Work({ id: 1, source, identities }),
      ),
      invalidate: vi.fn(),
      dispose: vi.fn(),
    };
    parsers.push(parser);
    return parser;
  }
  const loaded: { closed: boolean; dispose(): void }[] = [];
  const ports: RitualEditorVisualPortsV2 = {
    store: {
      namespace: "magickli-harness-pure-reverse",
      load: vi.fn(async () => structuredClone(row)),
      save: vi.fn(async (draft) => {
        const checked = readSemanticDraftV2(draft, base.ownerId, base.ritualId);
        if (!checked) throw Error("Invalid whole synthetic frame");
        row = checked;
      }),
      confirm: vi.fn(async () => false as const),
      clear: vi.fn(async () => false),
    },
    transport: {
      save: vi.fn(async () => {
        throw Error("No reverse publication");
      }),
    },
    print: vi.fn(async (json) =>
      printRitualPugV2(readRitualSourceV2Document(json)!),
    ),
    createParser: vi.fn(makeParser),
    createWriter: () => writer,
    now: () => 1,
    operationId: vi.fn(createUuidV7),
    prepareVisual: vi.fn<
      NonNullable<RitualEditorVisualPortsV2["prepareVisual"]>
    >(async (recovery, signal, scope) => {
      // Data-only fake physical port: actual Main/CM proof belongs to adapter tests.
      const actual = semanticV2FromPreparedTiptap(
        JSON.parse(recovery.editorJson),
      );
      const state = {
        closed: false,
        dispose: vi.fn(() => {
          state.closed = true;
        }),
      };
      loaded.push(state);
      return {
        restoredAs: "valid",
        documentJson: JSON.stringify(actual),
        canActivate: () => !state.closed && !signal.aborted && scope(),
        activate: () => !state.closed && !signal.aborted && scope(),
        dispose: state.dispose,
      };
    }),
  };
  const changed = vi.fn();
  const core = new RitualEditorHostSessionV2(
    base,
    ports,
    { current: () => current, changed },
    config.allow !== false,
  );
  cleanups.push(() => core.dispose());
  await core.start();
  const input = () => {
    const { title: _title, ...value } = core.view.visualInput!;
    return value;
  };
  function bridge(
    options: {
      beforeRetire?(state: BridgeState): void;
      enable?(state: BridgeState): void;
      enabled?: boolean;
      finalRaw?: RitualVisualV2RawCapture | null;
      hold?: Promise<void>;
      pending?(state: BridgeState): void;
      protocol?: "no-retire" | "no-close" | "double-close" | "early-close";
      ignoreClose?: boolean;
    } = {},
  ) {
    let state: BridgeState | undefined;
    const adapter: RitualEditorReversePortsV2 = {
      destroyLeaving: vi.fn(() => loaded.at(-1)!.dispose()),
      prepare: vi.fn<RitualEditorReversePortsV2["prepare"]>(async (scope) => {
        const seed = await scope.prepareSource(input());
        if (!seed) return { kind: "busy" };
        const parser = seed.lease.createParser();
        const checked = await parser.request(seed.source, []);
        if (!checked.ok) return { kind: "invalid" };
        const source = {
          source: seed.source,
          identities: checked.projection.baseIdentities,
        };
        const prepared: PreparedRitualEditorReverseV2 = {
          kind: "prepared",
          seed,
          document: readRitualSourceV2Document(
            checked.projection.documentJson,
          )!,
          recovery: source,
          surface: {
            current: () => !state!.closed && seed.sourceCurrent(),
            recovery: () => state!.source,
            focus: () => false,
            dispose: vi.fn(() => {
              state!.closed = true;
            }),
          },
          canActivate: () => !state!.closed && seed.current(),
          visualRecovery: () =>
            options.finalRaw === undefined ? origin.raw : options.finalRaw,
          dispose: vi.fn(),
          finish(retire, closed) {
            options.beforeRetire?.(state!);
            if (options.protocol === "early-close") {
              closed(origin.raw);
              return "enabled";
            }
            if (options.protocol === "no-retire") return "enabled";
            if (!retire()) return "retained";
            if (options.protocol === "no-close") return "enabled";
            const accepted = closed(
              options.finalRaw === undefined ? origin.raw : options.finalRaw,
            );
            if (!accepted && !options.ignoreClose) return "unproven";
            if (options.protocol === "double-close") closed(origin.raw);
            options.enable?.(state!);
            return options.enabled === false ? "enable-failed" : "enabled";
          },
        };
        state = { seed, parser, prepared, source, closed: false };
        options.pending?.(state);
        if (options.hold) await options.hold;
        return prepared;
      }),
    };
    return {
      adapter,
      get state() {
        return state;
      },
    };
  }
  return {
    core,
    ports,
    loaded,
    parsers,
    origin,
    base,
    writer,
    changed,
    bridge,
    input,
    get row() {
      return row;
    },
    replace() {
      current = false;
    },
    loseOwnership() {
      ownershipLoss.resolve();
    },
    drain: () => core.flushLocal(),
  };
}

it("adopts one candidate worker before Source enable and persists a Source-only whole row", async () => {
  const f = await fixture({ pending: true });
  expect(f.parsers).toHaveLength(0);
  const pending = f.core.view.pending;
  const b = f.bridge({
    enable(state) {
      expect(f.core.view.mode).toBe("source");
      expect(f.core.view.switching).toBe(true);
      expect(state.seed.sourceCurrent()).toBe(true);
      const sequence = f.core.view.sequence;
      expect(
        state.seed.lease.capture({
          documentJson: f.origin.json,
          sourceBuffer: state.source.source,
          sourceIdentities: state.source.identities,
          sourceDirty: false,
        }),
      ).toBe(true);
      expect(f.core.view.sequence).toBe(sequence);
      expect(f.core.view.sourceStatus).toBe("valid");
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  await f.drain();
  expect(f.parsers).toHaveLength(1);
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
  expect(f.row.visualRecovery).toBeUndefined();
  expect(f.row.sourceConflict).toBe(false);
  expect(f.row.sourceDirty).toBe(false);
  expect(f.row.pending).toEqual(pending);
  expect(f.core.view.pending).toBe(pending);
  expect(f.row.baseRevisionId).toBe(f.base.baseRevisionId);
  expect(f.row.baseVersion).toBe(f.base.baseVersion);
  expect(f.core.view.switching).toBe(false);
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.ports.operationId).not.toHaveBeenCalled();
});

it("keeps first synchronous Source input and checking status newer than the adopted frame", async () => {
  const f = await fixture();
  let adoptedSequence = 0;
  const b = f.bridge({
    enable(state) {
      adoptedSequence = f.core.view.sequence;
      state.source = { source: "incomplete Source edit", identities: [] };
      state.seed.lease.capture({
        documentJson: f.origin.json,
        sourceBuffer: state.source.source,
        sourceIdentities: [],
        sourceDirty: true,
      });
      state.seed.lease.status("checking");
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  await f.drain();
  expect(f.core.view.sequence).toBeGreaterThan(adoptedSequence);
  expect(f.core.view.sourceStatus).toBe("checking");
  expect(f.row.sourceBuffer).toBe("incomplete Source edit");
  expect(f.row.sourceDirty).toBe(true);
  expect(f.row.visualRecovery).toBeUndefined();
});

it("keeps title changes before retirement on the live Visual surface", async () => {
  const f = await fixture();
  const b = f.bridge({
    beforeRetire() {
      f.core.captureTitle("Newest title");
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("retained");
  expect(b.adapter.destroyLeaving).not.toHaveBeenCalled();
  expect(f.core.view.liveTitle).toBe("Newest title");
  expect(f.core.view.mode).toBe("visual");
  expect(f.loaded[0].closed).toBe(false);
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
});

it("keeps pending capture/status local and permits identity-only preparation echoes", async () => {
  const f = await fixture();
  const before = f.core.view;
  const b = f.bridge({
    pending(state) {
      expect(state.seed.sourceCurrent()).toBe(false);
      expect(state.seed.lease.current()).toBe(true);
      expect(
        state.seed.lease.capture({
          documentJson: f.origin.json,
          sourceBuffer: state.source.source,
          sourceIdentities: state.source.identities,
          sourceDirty: false,
        }),
      ).toBe(true);
      state.seed.lease.status("checking");
      expect(f.core.view.capture).toBe(before.capture);
      expect(f.core.view.sequence).toBe(before.sequence);
      expect(f.core.view.sourceStatus).toBe(before.sourceStatus);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
});

it("retains both final forms when Source activation fails after new input", async () => {
  const f = await fixture();
  const b = f.bridge({
    enabled: false,
    enable(state) {
      state.source = { source: "newer incomplete input", identities: [] };
      state.seed.lease.capture({
        documentJson: f.origin.json,
        sourceBuffer: state.source.source,
        sourceIdentities: [],
        sourceDirty: true,
      });
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  await f.drain();
  expect(f.row.sourceBuffer).toBe("newer incomplete input");
  expect(f.row.sourceDirty).toBe(true);
  expect(f.row.sourceConflict).toBe(true);
  expect(f.row.visualRecovery).toEqual(f.origin.raw.recovery);
  expect(f.core.view.phase).toBe("read-only");
  expect(f.writer.active).toBe(true);
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
  expect(JSON.parse(f.core.exportJson()).live.sourceBuffer).toBe(
    "newer incomplete input",
  );
});

it("records latest retired raw and recreates only that checked Visual data", async () => {
  const f = await fixture();
  const newer = visual("Later teardown input");
  const b = f.bridge({ finalRaw: newer.raw });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("recreate-visual");
  await f.drain();
  expect(f.core.view.mode).toBe("visual");
  expect(f.core.view.visualInput?.rawJson).toBe(newer.raw.rawJson);
  expect(f.row.visualRecovery).toEqual(newer.raw.recovery);
  expect(f.row.documentJson).toBe(newer.json);
  expect(f.loaded).toHaveLength(2);
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
});

it.each([
  null,
  { durability: "unavailable", rawJson: null, recovery: null } as const,
])(
  "never recreates stale Visual when final raw is unavailable (%j)",
  async (raw) => {
    const f = await fixture();
    const b = f.bridge({ finalRaw: raw });
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
    expect(f.loaded).toHaveLength(1);
    expect(f.core.view.phase).toBe("read-only");
    expect(JSON.parse(f.core.exportJson()).liveVisualUnavailable).toBe(true);
  },
);

it.each(["no-retire", "no-close", "double-close", "early-close"] as const)(
  "refuses a hostile %s physical outcome",
  async (protocol) => {
    const f = await fixture();
    const b = f.bridge({ protocol });
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
    expect(f.core.view.phase).toBe("read-only");
    expect(f.core.view.writable).toBe(false);
  },
);

it("releases a noncooperative pending worker immediately but holds busy until late cleanup", async () => {
  const f = await fixture();
  const hold = deferred<void>();
  const b = f.bridge({ hold: hold.promise });
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(b.state).toBeDefined());
  f.core.cancelVisualToSource();
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  expect(await switching).toBe("unavailable");
  expect(f.core.view.switching).toBe(true);
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("busy");
  expect(f.core.captureTitle("Still live Visual")).toBe(true);
  hold.resolve();
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  expect(f.loaded[0].closed).toBe(false);
  expect(b.state!.closed).toBe(true);
});

it("late cancellation and stale parser disposal cannot kill the adopted successor wrapper", async () => {
  const f = await fixture();
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  f.core.cancelVisualToSource();
  const next = f.core.leaseSource().createParser();
  const invalidations = f.parsers[0].invalidate.mock.calls.length;
  b.state!.parser.dispose();
  expect(f.parsers[0].invalidate).toHaveBeenCalledTimes(invalidations);
  expect(
    (await next.request(b.state!.source.source, b.state!.source.identities)).ok,
  ).toBe(true);
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
});

it("keeps Save and retry busy throughout first enable while allowing capture", async () => {
  const f = await fixture({ pending: true });
  let save!: ReturnType<typeof f.core.save>,
    retry!: ReturnType<typeof f.core.retryPending>;
  const flush = vi.fn();
  const b = f.bridge({
    enable() {
      save = f.core.save(flush);
      retry = f.core.retryPending();
      expect(f.core.replaceParser()).toBe(false);
      f.core.cancelVisualToSource();
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  expect(await save).toBe("busy");
  expect(await retry).toBe("busy");
  expect(flush).not.toHaveBeenCalled();
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
});

it.each([{ allow: false }, { owns: false }])(
  "refuses an ineligible reverse attempt without preparing (%j)",
  async (config) => {
    const f = await fixture(config);
    const b = f.bridge();
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("inactive");
    expect(b.adapter.prepare).not.toHaveBeenCalled();
    expect(f.parsers).toHaveLength(0);
  },
);

it.each(["raw", "document", "validation", "durability", "recovery"] as const)(
  "rejects a poisoned %s compare token before printing",
  async (poison) => {
    const f = await fixture();
    const before = f.core.view.capture;
    const b = f.bridge();
    b.adapter.prepare = vi.fn<RitualEditorReversePortsV2["prepare"]>(
      async (scope) => {
        const input = f.input();
        if (poison === "raw") input.rawJson = "other raw";
        else if (poison === "document")
          input.documentJson = visual("Other semantic model").json;
        else if (poison === "validation") input.validation = "busy";
        else if (poison === "durability") input.durability = "capacity";
        else
          input.recovery = {
            ...f.origin.raw.recovery,
            editorJson: "different",
          };
        expect(await scope.prepareSource(input)).toBeNull();
        return { kind: "busy" };
      },
    );
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("invalid");
    expect(f.ports.print).not.toHaveBeenCalled();
    expect(f.ports.createParser).not.toHaveBeenCalled();
    expect(f.core.view.capture).toBe(before);
    expect(f.core.view.issue).toBeNull();
  },
);

it.each(["throw", "cr", "capacity"] as const)(
  "keeps the live Visual state unchanged after printer %s refusal",
  async (failure) => {
    const f = await fixture();
    const before = f.core.view.capture;
    vi.mocked(f.ports.print).mockImplementation(async () => {
      if (failure === "throw") throw Error("Synthetic printer failure");
      return failure === "cr"
        ? "//- magickli-ritual-pug 2\r\nnote words\r\n"
        : "x".repeat(4 * 1024 * 1024 + 1);
    });
    const b = f.bridge();
    expect(await f.core.switchVisualToSource(b.adapter)).toBe(
      failure === "throw" ? "unavailable" : "invalid",
    );
    expect(f.parsers).toHaveLength(0);
    expect(f.core.view.capture).toBe(before);
    expect(f.core.view.issue).toBeNull();
    expect(f.loaded[0].closed).toBe(false);
  },
);

it("prints its own pinned model only once despite a duplicate preparation call", async () => {
  const f = await fixture();
  const b = f.bridge();
  const prepare = b.adapter.prepare;
  b.adapter.prepare = (scope) =>
    prepare({
      ...scope,
      prepareSource: async (input) => {
        const seed = await scope.prepareSource(input);
        expect(await scope.prepareSource(input)).toBeNull();
        return seed;
      },
    });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  expect(f.ports.print).toHaveBeenCalledTimes(1);
  expect(vi.mocked(f.ports.print).mock.calls[0][0]).toBe(f.origin.json);
  expect(f.parsers).toHaveLength(1);
});

it("immediately releases a pending candidate on unexpected raw input", async () => {
  const f = await fixture();
  const b = f.bridge({
    pending(state) {
      expect(
        state.seed.lease.capture({
          documentJson: f.origin.json,
          sourceBuffer: "unexpected pending input",
          sourceIdentities: [],
          sourceDirty: true,
        }),
      ).toBe(false);
      expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("unavailable");
  expect(f.core.view.mode).toBe("visual");
  expect(f.core.captureTitle("Live after cancellation")).toBe(true);
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
});

it("keeps pending worker failure local and refuses destruction", async () => {
  const f = await fixture();
  const before = f.core.view.sourceStatus;
  const b = f.bridge({
    pending(state) {
      state.seed.lease.status("unavailable");
      state.seed.lease.status("valid");
      expect(f.core.view.sourceStatus).toBe(before);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("busy");
  expect(b.adapter.destroyLeaving).not.toHaveBeenCalled();
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
});

it.each(["capacity", "unrestorable"] as const)(
  "retains raw-present %s data for export without stale recreation",
  async (durability) => {
    const f = await fixture();
    const raw = {
      durability,
      rawJson: "synthetic raw requiring export",
      recovery: null,
    };
    const b = f.bridge({ finalRaw: raw });
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
    expect(f.loaded).toHaveLength(1);
    expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
      raw.rawJson,
    );
    expect(f.core.view.visualInput?.durability).toBe(durability);
  },
);

it("blocks rather than enabling Source when trusted retirement throws", async () => {
  const f = await fixture();
  const b = f.bridge();
  vi.mocked(b.adapter.destroyLeaving).mockImplementation(() => {
    throw Error("Synthetic close failure");
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.core.view.mode).toBe("visual");
  expect(f.core.view.writable).toBe(false);
  expect(f.loaded[0].closed).toBe(false);
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
});

it("cuts off authority and drains accepted work when closed during first enable", async () => {
  const f = await fixture();
  let closing!: Promise<void>;
  const b = f.bridge({
    enable(state) {
      closing = f.core.dispose();
      expect(
        state.seed.lease.capture({
          documentJson: f.origin.json,
          sourceBuffer: "after cutoff",
          sourceIdentities: [],
          sourceDirty: true,
        }),
      ).toBe(false);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("inactive");
  await closing;
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  expect(b.state!.closed).toBe(true);
  expect(f.row.sourceBuffer).not.toBe("after cutoff");
});

it("keeps the accepted adoption row as fallback for over-limit first input", async () => {
  const f = await fixture();
  const oversized = "x".repeat(4 * 1024 * 1024 + 1);
  const b = f.bridge({
    enable(state) {
      state.seed.lease.capture({
        documentJson: f.origin.json,
        sourceBuffer: oversized,
        sourceIdentities: [],
        sourceDirty: true,
      });
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  await f.writer.run(async () => {});
  expect(f.row.sourceBuffer).toBe(b.state!.source.source);
  expect(f.core.view.capture?.sourceBuffer).toBe(oversized);
  expect(f.core.view.issue).toBe("draft-limit");
  expect(f.core.view.durableSequence).toBeLessThan(f.core.view.sequence);
});

it("restores the adopted row through Source after reload rather than Visual", async () => {
  const f = await fixture();
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  await f.drain();
  await f.core.dispose();
  const next = new RitualEditorHostSessionV2(
    f.base,
    {
      ...f.ports,
      createWriter: (name) =>
        new RitualDraftWriterV2(name, {
          request: async (_name, _options, cb) => cb({}),
        }),
    },
    { current: () => true, changed: () => {} },
    true,
  );
  cleanups.push(() => next.dispose());
  await next.start();
  expect(next.view.mode).toBe("source");
  expect(next.view.phase).toBe("editing");
  expect(f.loaded).toHaveLength(1);
  expect(next.view.capture?.sourceBuffer).toBe(f.row.sourceBuffer);
});

it("refuses a stale print after a title edit without allocating a parser", async () => {
  const f = await fixture();
  const gate = deferred<string>();
  vi.mocked(f.ports.print).mockImplementation(() => gate.promise);
  const b = f.bridge();
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(f.ports.print).toHaveBeenCalledTimes(1));
  f.core.captureTitle("Title during print");
  gate.resolve(printRitualPugV2(f.origin.document));
  expect(await switching).toBe("busy");
  expect(f.parsers).toHaveLength(0);
  expect(f.core.view.liveTitle).toBe("Title during print");
  expect(f.loaded[0].closed).toBe(false);
});

it("cancels a noncooperative print while keeping Visual input alive", async () => {
  const f = await fixture();
  const gate = deferred<string>();
  vi.mocked(f.ports.print).mockImplementation(() => gate.promise);
  const b = f.bridge();
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(f.ports.print).toHaveBeenCalledTimes(1));
  f.core.cancelVisualToSource();
  expect(await switching).toBe("unavailable");
  expect(f.core.captureTitle("Title after cancel")).toBe(true);
  expect(f.core.view.switching).toBe(true);
  expect(f.loaded[0].closed).toBe(false);
  gate.resolve(printRitualPugV2(f.origin.document));
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  expect(f.parsers).toHaveLength(0);
});

it("releases a parser returned after reentrant cancellation from its constructor", async () => {
  const f = await fixture();
  const parser: Parser = {
    request: vi.fn(),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  vi.mocked(f.ports.createParser).mockImplementation(() => {
    f.core.cancelVisualToSource();
    return parser;
  });
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("unavailable");
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  expect(parser.dispose).toHaveBeenCalledTimes(1);
  expect(f.loaded[0].closed).toBe(false);
});

it("rejects a pending parser's late result after synchronous candidate release", async () => {
  const f = await fixture();
  const gate = deferred<Awaited<ReturnType<Parser["request"]>>>();
  const parser: Parser = {
    request: vi.fn(() => gate.promise),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  vi.mocked(f.ports.createParser).mockReturnValue(parser);
  let request: ReturnType<Parser["request"]> | undefined;
  const b = f.bridge();
  b.adapter.prepare = async (scope) => {
    const seed = await scope.prepareSource(f.input());
    if (!seed) return { kind: "busy" };
    request = seed.lease.createParser().request(seed.source, []);
    await request;
    return { kind: "busy" };
  };
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(request).toBeDefined());
  f.core.cancelVisualToSource();
  expect(parser.dispose).toHaveBeenCalledTimes(1);
  expect(await switching).toBe("unavailable");
  gate.resolve(
    processRitualSourceV2Work({
      id: 1,
      source: printRitualPugV2(f.origin.document),
      identities: [],
    }),
  );
  await expect(request!).rejects.toMatchObject({ name: "AbortError" });
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
  expect(parser.dispose).toHaveBeenCalledTimes(1);
  expect(f.core.view.mode).toBe("visual");
});

it("preserves Visual after candidate parser creation fails", async () => {
  const f = await fixture();
  vi.mocked(f.ports.createParser).mockImplementation(() => {
    throw Error("Synthetic parser failure");
  });
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("unavailable");
  expect(f.core.view.mode).toBe("visual");
  expect(f.core.view.issue).toBeNull();
  expect(f.loaded[0].closed).toBe(false);
});

it("cleans a pending source when its preparation guard throws", async () => {
  const f = await fixture();
  const b = f.bridge({
    pending(state) {
      state.prepared.canActivate = () => {
        throw Error("Synthetic proof failure");
      };
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("invalid");
  expect(b.state!.closed).toBe(true);
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  expect(f.loaded[0].closed).toBe(false);
});

it.each(["null", "throw"] as const)(
  "retains latest raw if checked Visual recreation returns %s",
  async (failure) => {
    const f = await fixture();
    const raw = visual("Latest applied data").raw;
    vi.mocked(f.ports.prepareVisual!).mockImplementation(async () => {
      expect(f.core.view.visualInput?.rawJson).toBe(raw.rawJson);
      if (failure === "throw") throw Error("Synthetic recreation failure");
      return null;
    });
    const b = f.bridge({ finalRaw: raw });
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
    await f.drain();
    expect(f.row.visualRecovery).toEqual(raw.recovery);
    expect(f.core.view.phase).toBe("read-only");
    expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
      raw.rawJson,
    );
  },
);

it("never recreates Visual after ambiguous pending Source cleanup", async () => {
  const f = await fixture();
  const raw = visual("Changed after close").raw;
  const b = f.bridge({
    finalRaw: raw,
    pending(state) {
      state.prepared.surface.dispose = () => {
        throw Error("Synthetic cleanup failure");
      };
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.loaded).toHaveLength(1);
  expect(f.core.view.phase).toBe("read-only");
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(raw.rawJson);
});

it("routes validated results locally before promotion and through Core afterward", async () => {
  const f = await fixture();
  const b = f.bridge({
    pending(state) {
      const before = f.core.view.capture;
      expect(
        state.seed.lease.validated(
          checkedSource(state.source, f.origin.document),
        ),
      ).toBe(true);
      expect(f.core.view.capture).toBe(before);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  expect(
    b.state!.seed.lease.validated(
      checkedSource(b.state!.source, f.origin.document),
    ),
  ).toBe(true);
  expect(f.core.view.sourceStatus).toBe("valid");
});

it("releases a pending candidate on a mismatched validated model", async () => {
  const f = await fixture();
  const b = f.bridge({
    pending(state) {
      expect(
        state.seed.lease.validated(
          checkedSource(state.source, visual("Different model").document),
        ),
      ).toBe(false);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("unavailable");
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  expect(f.loaded[0].closed).toBe(false);
});

it("rejects a late valid Source result rather than clearing an explicit surface conflict", async () => {
  const f = await fixture();
  const b = f.bridge({ enabled: false });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  const value = checkedSource(b.state!.source, f.origin.document);
  expect(b.state!.seed.lease.validated(value)).toBe(false);
  await f.drain();
  expect(f.row.sourceConflict).toBe(true);
  expect(f.row.visualRecovery).toEqual(f.origin.raw.recovery);
});

it("rejects all stale candidate callbacks after cancellation", async () => {
  const f = await fixture();
  const gate = deferred<void>();
  const b = f.bridge({ hold: gate.promise });
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(b.state).toBeDefined());
  f.core.cancelVisualToSource();
  expect(await switching).toBe("unavailable");
  const state = b.state!;
  expect(state.seed.lease.status("valid")).toBe(false);
  expect(
    state.seed.lease.capture({
      documentJson: f.origin.json,
      sourceBuffer: state.source.source,
      sourceIdentities: [],
      sourceDirty: true,
    }),
  ).toBe(false);
  expect(
    state.seed.lease.validated(checkedSource(state.source, f.origin.document)),
  ).toBe(false);
  expect(() => state.seed.lease.createParser()).toThrow(/inactive/);
  gate.resolve();
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
});

it("renews a pending parser wrapper without terminating its worker", async () => {
  const f = await fixture();
  let latest!: Parser;
  const b = f.bridge({
    pending(state) {
      state.parser.dispose();
      expect(f.parsers[0].dispose).not.toHaveBeenCalled();
      latest = state.seed.lease.createParser();
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  expect(
    (await latest.request(b.state!.source.source, b.state!.source.identities))
      .ok,
  ).toBe(true);
  latest.dispose();
  const after = b.state!.seed.lease.createParser();
  expect(
    (await after.request(b.state!.source.source, b.state!.source.identities))
      .ok,
  ).toBe(true);
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
});

it("preserves live Source and reports local failure when its adopted row cannot be written", async () => {
  const f = await fixture();
  vi.mocked(f.ports.store.save).mockRejectedValueOnce(
    Error("Synthetic local write failure"),
  );
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  await vi.waitFor(() => expect(f.core.view.phase).toBe("local-error"));
  expect(f.core.view.writable).toBe(false);
  expect(f.core.view.issue).toBe("local-write");
  expect(
    b.state!.seed.lease.capture({
      documentJson: f.origin.json,
      sourceBuffer: "retained after IO failure",
      sourceIdentities: [],
      sourceDirty: true,
    }),
  ).toBe(true);
  expect(JSON.parse(f.core.exportJson()).live.sourceBuffer).toBe(
    "retained after IO failure",
  );
});

it.each(["throw", "invalid", "busy"] as const)(
  "retains Source after its Save checker returns %s",
  async (refusal) => {
    const f = await fixture();
    const b = f.bridge();
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
    const outcome = await f.core.save(async () => {
      if (refusal === "throw") throw Error("Synthetic checker failure");
      return refusal === "invalid"
        ? { kind: "invalid" }
        : { kind: "busy", reason: "superseded" };
    });
    expect(outcome).toBe(refusal === "invalid" ? "invalid" : "busy");
    expect(f.core.view.phase).toBe("editing");
    expect(f.core.view.capture?.sourceBuffer).toBe(b.state!.source.source);
    expect(f.ports.transport.save).not.toHaveBeenCalled();
  },
);

it("rejects a stale Save check and identity result after newer Source input", async () => {
  const f = await fixture();
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  const stale = checkedSource(b.state!.source, f.origin.document);
  b.state!.seed.lease.capture({
    documentJson: f.origin.json,
    sourceBuffer: b.state!.source.source,
    sourceIdentities: [],
    sourceDirty: true,
  });
  expect(b.state!.seed.lease.validated(stale)).toBe(false);
  b.state!.seed.lease.capture({
    documentJson: f.origin.json,
    sourceBuffer: b.state!.source.source + "\nnote New input",
    sourceIdentities: [],
    sourceDirty: true,
  });
  expect(await f.core.save(async () => ({ kind: "valid", value: stale }))).toBe(
    "busy",
  );
  expect(f.core.view.capture?.sourceBuffer).toContain("New input");
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});

it.each(["owner", "version", "document"] as const)(
  "refuses an invalid %s load before any I/O",
  async (field) => {
    const f = await fixture();
    const base = { ...f.base };
    if (field === "owner") base.ownerId = "invalid";
    else if (field === "version") base.baseVersion = -1;
    else base.documentJson = "invalid";
    const before = vi.mocked(f.ports.store.load).mock.calls.length;
    expect(
      () =>
        new RitualEditorHostSessionV2(
          base,
          f.ports,
          { current: () => true, changed: () => {} },
          true,
        ),
    ).toThrow(TypeError);
    expect(f.ports.store.load).toHaveBeenCalledTimes(before);
  },
);

it.each(["close", "scope"] as const)(
  "disposes a recreated destination when %s wins the delivered Promise gap",
  async (loss) => {
    const f = await fixture();
    const newer = visual("Latest teardown input");
    const gate = deferred<PreparedRitualEditorVisualV2 | null>();
    vi.mocked(f.ports.prepareVisual!).mockImplementation(() => gate.promise);
    const dispose = vi.fn();
    const prepared: PreparedRitualEditorVisualV2 = {
      restoredAs: "valid",
      documentJson: newer.json,
      canActivate: () => true,
      activate: vi.fn(() => true),
      dispose,
    };
    const b = f.bridge({ finalRaw: newer.raw });
    const switching = f.core.switchVisualToSource(b.adapter);
    await vi.waitFor(() => expect(f.core.view.visualRestoring).toBe(true));
    let closing: Promise<void> | undefined;
    gate.resolve(prepared);
    queueMicrotask(() => {
      if (loss === "close") closing = f.core.dispose();
      else f.replace();
    });
    expect(await switching).toBe("inactive");
    await closing;
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(prepared.activate).not.toHaveBeenCalled();
  },
);

it("cancels a noncooperative recreation and disposes its eventual destination", async () => {
  const f = await fixture();
  const newer = visual("Final applied recovery");
  const gate = deferred<PreparedRitualEditorVisualV2 | null>();
  vi.mocked(f.ports.prepareVisual!).mockImplementation(() => gate.promise);
  const b = f.bridge({ finalRaw: newer.raw });
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(f.core.view.visualRestoring).toBe(true));
  f.core.cancelVisualToSource();
  expect(await switching).toBe("blocked");
  await f.drain();
  expect(f.core.view.switching).toBe(false);
  expect(f.core.view.visualRestoring).toBe(false);
  expect(f.row.visualRecovery).toEqual(newer.raw.recovery);
  const dispose = vi.fn(),
    activate = vi.fn(() => true);
  gate.resolve({
    restoredAs: "valid",
    documentJson: newer.json,
    canActivate: () => true,
    activate,
    dispose,
  });
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
  expect(activate).not.toHaveBeenCalled();
});

it("times out recreation while retaining newest raw and ending the busy state", async () => {
  const f = await fixture();
  const newer = visual("Timed-out recovery");
  const gate = deferred<PreparedRitualEditorVisualV2 | null>();
  vi.mocked(f.ports.prepareVisual!).mockImplementation(() => gate.promise);
  vi.useFakeTimers();
  const b = f.bridge({ finalRaw: newer.raw });
  const switching = f.core.switchVisualToSource(b.adapter, 1000);
  for (let i = 0; i < 40 && !f.core.view.visualRestoring; i++)
    await Promise.resolve();
  expect(f.core.view.visualRestoring).toBe(true);
  await vi.advanceTimersByTimeAsync(1001);
  expect(await switching).toBe("blocked");
  expect(f.core.view.switching).toBe(false);
  expect(f.core.view.visualRestoring).toBe(false);
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
    newer.raw.rawJson,
  );
  gate.resolve(null);
});

it("keeps raw from a faulty ready envelope while refusing stale restoration", async () => {
  const f = await fixture();
  const newer = visual("Supplied raw must survive").raw.rawJson;
  const b = f.bridge({
    finalRaw: {
      durability: "ready",
      rawJson: newer,
      recovery: f.origin.raw.recovery,
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.loaded).toHaveLength(1);
  expect(f.core.view.visualInput?.durability).toBe("unrestorable");
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(newer);
});

it("requires Core's affirmative close answer even if the adapter reports enabled", async () => {
  const f = await fixture();
  vi.spyOn(f.writer, "run").mockImplementationOnce(() => {
    throw Error("Synthetic synchronous queue failure");
  });
  const b = f.bridge({ ignoreClose: true });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.core.view.surfaceCleanup).toBe(true);
  const live = JSON.parse(f.core.exportJson()).live;
  expect(live.sourceConflict).toBe(true);
  expect(live.visualRecovery).toEqual(f.origin.raw.recovery);
});

it("reloads a failed activation into explicit recovery with both forms retained", async () => {
  const f = await fixture();
  const b = f.bridge({ enabled: false });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  await f.drain();
  await f.core.dispose();
  const next = new RitualEditorHostSessionV2(
    f.base,
    {
      ...f.ports,
      createWriter: (name) =>
        new RitualDraftWriterV2(name, {
          request: async (_name, _options, cb) => cb({}),
        }),
    },
    { current: () => true, changed: () => {} },
    true,
  );
  cleanups.push(() => next.dispose());
  await next.start();
  expect(next.view.phase).toBe("recovery");
  expect(next.view.issue).toBe("surface-conflict");
  const live = JSON.parse(next.exportJson()).live;
  expect(live.sourceBuffer).toBe(b.state!.source.source);
  expect(live.visualRecovery).toEqual(f.origin.raw.recovery);
});

it("allows an in-flight pending request to cross adoption on the same wrapper", async () => {
  const f = await fixture();
  const gate = deferred<Awaited<ReturnType<Parser["request"]>>>();
  let pending!: ReturnType<Parser["request"]>;
  const b = f.bridge({
    pending(state) {
      f.parsers[0].request.mockImplementationOnce(() => gate.promise);
      pending = state.parser.request(
        state.source.source,
        state.source.identities,
      );
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  gate.resolve(
    processRitualSourceV2Work({
      id: 2,
      source: b.state!.source.source,
      identities: b.state!.source.identities,
    }),
  );
  expect((await pending).ok).toBe(true);
  expect(
    b.state!.seed.lease.validated(
      checkedSource(b.state!.source, f.origin.document),
    ),
  ).toBe(true);
  expect(f.parsers[0].invalidate).not.toHaveBeenCalled();
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
});

it("retains Visual content captured after the pin without destroying its history", async () => {
  const f = await fixture();
  const newer = visual("User input while preparing");
  const b = f.bridge({
    beforeRetire() {
      f.core.captureVisualContent({
        rawJson: newer.raw.rawJson,
        recovery: newer.raw.recovery,
        durability: "ready",
        validation: "valid",
        documentJson: newer.json,
      });
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("retained");
  expect(b.adapter.destroyLeaving).not.toHaveBeenCalled();
  expect(f.loaded[0].closed).toBe(false);
  expect(f.core.view.visualInput?.rawJson).toBe(newer.raw.rawJson);
});

it("releases a pending candidate immediately on writer ownership loss", async () => {
  const f = await fixture();
  const gate = deferred<void>();
  const b = f.bridge({ hold: gate.promise });
  const switching = f.core.switchVisualToSource(b.adapter);
  await vi.waitFor(() => expect(b.state).toBeDefined());
  f.loseOwnership();
  expect(await f.writer.ended).toBe("lost");
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  expect(await switching).toBe("unavailable");
  expect(f.core.view.writable).toBe(false);
  expect(f.loaded[0].closed).toBe(false);
  gate.resolve();
  await vi.waitFor(() => expect(f.core.view.switching).toBe(false));
});

it("keeps the adopted worker and memory capture after ownership loss at first enable", async () => {
  const f = await fixture();
  const b = f.bridge({
    enable() {
      f.loseOwnership();
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  await f.writer.ended;
  expect(f.core.view.writable).toBe(false);
  expect(f.parsers[0].dispose).not.toHaveBeenCalled();
  expect(
    b.state!.seed.lease.capture({
      documentJson: f.origin.json,
      sourceBuffer: "final input after lock loss",
      sourceIdentities: [],
      sourceDirty: true,
    }),
  ).toBe(true);
  expect(JSON.parse(f.core.exportJson()).live.sourceBuffer).toBe(
    "final input after lock loss",
  );
});

it.each(["visual", "source"] as const)(
  "scopes worker and surface ownership across a round trip ending in %s",
  async (ending) => {
    const f = await fixture();
    const initial = f.input();
    const first = f.bridge();
    expect(await f.core.switchVisualToSource(first.adapter)).toBe("activated");
    const source = first.state!.source;
    const target = {
      closed: false,
      dispose: vi.fn(() => {
        target.closed = true;
      }),
    };
    f.loaded.push(target);
    const forward: RitualEditorTransferPortsV2 = {
      destroyLeaving: () => first.state!.prepared.surface.dispose(),
      prepare: async () => ({
        kind: "prepared",
        document: f.origin.document,
        observedIdentities: source.identities,
        projection: { source: source.source, identities: source.identities },
        surface: target,
        inspect: () => initial,
        finish(retire) {
          retire();
          return { kind: "activated", recovery: source };
        },
        dispose: () => ({ kind: "closed" }),
      }),
    };
    expect(await f.core.switchSourceToVisual(forward)).toBe("activated");
    expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
    expect(first.state!.seed.lease.current()).toBe(false);
    expect(first.state!.seed.lease.status("valid")).toBe(false);
    if (ending === "source") {
      const second = f.bridge();
      expect(await f.core.switchVisualToSource(second.adapter)).toBe(
        "activated",
      );
      expect(f.parsers).toHaveLength(2);
      expect(
        first.state!.seed.lease.capture({
          documentJson: f.origin.json,
          sourceBuffer: source.source,
          sourceIdentities: source.identities,
          sourceDirty: false,
        }),
      ).toBe(false);
      expect(first.state!.seed.lease.status("checking")).toBe(false);
      expect(f.parsers[1].dispose).not.toHaveBeenCalled();
    }
    await f.core.dispose();
    expect(first.state!.prepared.surface.dispose).toHaveBeenCalledTimes(1);
    expect(
      f.parsers.every((parser) => parser.dispose.mock.calls.length === 1),
    ).toBe(true);
  },
);

it.each(["id", "title"] as const)(
  "refuses an invalid publication %s while retaining adopted Source",
  async (invalid) => {
    const f = await fixture();
    const b = f.bridge();
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
    if (invalid === "id")
      vi.mocked(f.ports.operationId).mockReturnValue("invalid");
    else f.core.captureTitle("x".repeat(501));
    const value = checkedSource(b.state!.source, f.origin.document);
    expect(await f.core.save(async () => ({ kind: "valid", value }))).toBe(
      "invalid",
    );
    expect(f.core.view.phase).toBe("editing");
    expect(f.core.view.pending).toBeNull();
    expect(f.core.view.capture?.sourceBuffer).toBe(b.state!.source.source);
    expect(f.ports.transport.save).not.toHaveBeenCalled();
  },
);

it("keeps the Visual buffer after its Save proof throws or supplies an unreadable model", async () => {
  const f = await fixture();
  expect(
    await f.core.saveVisual(async () => {
      throw Error("Synthetic proof failure");
    }),
  ).toBe("busy");
  expect(
    await f.core.saveVisual(async () => ({
      kind: "valid",
      value: {
        current: () => true,
        rawJson: f.origin.raw.rawJson,
        recovery: f.origin.raw.recovery,
        documentJson: "invalid",
      },
    })),
  ).toBe("invalid");
  expect(f.core.view.mode).toBe("visual");
  expect(f.core.view.visualInput?.rawJson).toBe(f.origin.raw.rawJson);
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});

it("refuses stale Visual callbacks after adoption without rolling back Source", async () => {
  const f = await fixture();
  const stale = f.input();
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  const latest = f.core.view.capture;
  expect(f.core.captureVisual({ ...stale, title: "Old Visual title" })).toBe(
    false,
  );
  expect(f.core.captureVisualContent(stale)).toBe(false);
  f.core.updateVisualTitle("Old render title");
  expect(f.core.view.capture).toBe(latest);
});

it("does not accept content or perform I/O before committed start", async () => {
  const f = await fixture();
  const calls = vi.mocked(f.ports.store.load).mock.calls.length;
  const pending = new RitualEditorHostSessionV2(
    f.base,
    f.ports,
    { current: () => true, changed: () => {} },
    true,
  );
  cleanups.push(() => pending.dispose());
  pending.capture({
    title: "Uncommitted",
    documentJson: f.origin.json,
    sourceBuffer: "uncommitted input",
    sourceDirty: true,
    sourceIdentities: [],
  });
  expect(pending.captureTitle("Uncommitted")).toBe(false);
  expect(pending.view.capture).toBeNull();
  expect(f.ports.store.load).toHaveBeenCalledTimes(calls);
});

it("rejects broken active Source metadata without replacing its accepted frame", async () => {
  const f = await fixture();
  const b = f.bridge();
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  const before = f.core.view.capture;
  expect(() =>
    b.state!.seed.lease.capture({
      documentJson: f.origin.json,
      sourceBuffer: b.state!.source.source,
      sourceDirty: true,
      sourceIdentities: [
        { at: b.state!.source.source.length + 1, id: "Bad0000000000001" },
      ],
    }),
  ).toThrow(TypeError);
  expect(f.core.view.capture).toBe(before);
});

it("renews a still-live pending wrapper without letting stale disposal invalidate it", async () => {
  const f = await fixture();
  let latest!: Parser;
  const b = f.bridge({
    pending(state) {
      latest = state.seed.lease.createParser();
      const invalidations = f.parsers[0].invalidate.mock.calls.length;
      state.parser.dispose();
      expect(f.parsers[0].invalidate).toHaveBeenCalledTimes(invalidations);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("activated");
  expect(
    (await latest.request(b.state!.source.source, b.state!.source.identities))
      .ok,
  ).toBe(true);
});

it("handles cancellation from the recreation notification before opening another view", async () => {
  const f = await fixture();
  const newer = visual("Remember before cancellation").raw;
  f.changed.mockImplementation((view) => {
    if (view.visualRestoring) f.core.cancelVisualToSource();
  });
  const b = f.bridge({ finalRaw: newer });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.ports.prepareVisual).toHaveBeenCalledTimes(1);
  expect(f.core.view.switching).toBe(false);
  expect(f.core.view.visualRestoring).toBe(false);
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
    newer.rawJson,
  );
});

it("closes a recreated target whose first activation refuses", async () => {
  const f = await fixture();
  const newer = visual("Data before refused activation");
  const dispose = vi.fn();
  vi.mocked(f.ports.prepareVisual!).mockResolvedValue({
    restoredAs: "valid",
    documentJson: newer.json,
    canActivate: () => true,
    activate: () => false,
    dispose,
  });
  const b = f.bridge({ finalRaw: newer.raw });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
    newer.raw.rawJson,
  );
});

it("refuses an unreadable recreated semantic model and retains its applied raw", async () => {
  const f = await fixture();
  const newer = visual("Latest bounded raw");
  const dispose = vi.fn(),
    activate = vi.fn(() => true);
  vi.mocked(f.ports.prepareVisual!).mockResolvedValue({
    restoredAs: "valid",
    documentJson: "invalid",
    canActivate: () => true,
    activate,
    dispose,
  });
  const b = f.bridge({ finalRaw: newer.raw });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(activate).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
    newer.raw.rawJson,
  );
});

it.each(["model", "raw", "guard"] as const)(
  "refuses a mismatched prepared Source %s before retirement",
  async (mismatch) => {
    const f = await fixture();
    const b = f.bridge({
      pending(state) {
        if (mismatch === "model")
          Object.assign(state.prepared, {
            document: visual("Other model").document,
          });
        else if (mismatch === "raw")
          Object.assign(state.prepared, {
            recovery: { source: "different raw", identities: [] },
          });
        else state.prepared.canActivate = () => false;
      },
    });
    expect(await f.core.switchVisualToSource(b.adapter)).toBe("invalid");
    expect(b.adapter.destroyLeaving).not.toHaveBeenCalled();
    expect(f.loaded[0].closed).toBe(false);
    expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  },
);

it("keeps newest captured Source when its final data port throws", async () => {
  const f = await fixture();
  const b = f.bridge({
    enabled: false,
    enable(state) {
      state.seed.lease.capture({
        documentJson: f.origin.json,
        sourceBuffer: "captured before recovery failure",
        sourceIdentities: [],
        sourceDirty: true,
      });
      state.prepared.surface.recovery = () => {
        throw Error("Synthetic recovery read failure");
      };
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  await f.drain();
  expect(f.row.sourceBuffer).toBe("captured before recovery failure");
  expect(f.row.sourceConflict).toBe(true);
  expect(f.row.visualRecovery).toEqual(f.origin.raw.recovery);
});

it("retains Source and reports a consumed preparation cleanup failure", async () => {
  const f = await fixture();
  const b = f.bridge({
    enable(state) {
      state.prepared.dispose = () => {
        throw Error("Synthetic consumed preparation failure");
      };
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.core.view.mode).toBe("source");
  expect(f.core.view.writable).toBe(false);
  expect(f.core.view.capture?.sourceBuffer).toBe(b.state!.source.source);
});

it("keeps physical recovery ownership when a post-retirement UI notification throws", async () => {
  const f = await fixture();
  const newer = visual("Applied data despite notification failure");
  f.changed.mockImplementation(() => {
    if (f.loaded[0].closed) throw Error("Synthetic UI notification failure");
  });
  const b = f.bridge({ finalRaw: newer.raw });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("recreate-visual");
  await f.drain();
  expect(f.loaded).toHaveLength(2);
  expect(f.loaded[1].closed).toBe(false);
  expect(f.core.view.writable).toBe(true);
  expect(f.row.visualRecovery).toEqual(newer.raw.recovery);
  expect(f.changed.mock.results.some((result) => result.type === "throw")).toBe(
    true,
  );
});

it("blocks an unproved physical close even when the recovery notification throws", async () => {
  const f = await fixture();
  const newer = visual("Newest raw without a closure proof").raw;
  f.changed.mockImplementation(() => {
    if (f.loaded[0].closed) throw Error("Synthetic UI notification failure");
  });
  const b = f.bridge({ protocol: "no-close", finalRaw: newer });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(f.core.view.surfaceCleanup).toBe(true);
  expect(f.core.view.writable).toBe(false);
  expect(f.core.view.visualInput?.rawJson).toBe(newer.rawJson);
  expect(f.changed.mock.results.some((result) => result.type === "throw")).toBe(
    true,
  );
});

it("disposes a recreated view when its delivered activation guard throws", async () => {
  const f = await fixture();
  const newer = visual("Data before a guard failure");
  const dispose = vi.fn(),
    activate = vi.fn(() => true);
  const canActivate = vi
    .fn(() => true)
    .mockImplementationOnce(() => true)
    .mockImplementationOnce(() => {
      throw Error("Synthetic delivered guard failure");
    });
  vi.mocked(f.ports.prepareVisual!).mockResolvedValue({
    restoredAs: "valid",
    documentJson: newer.json,
    canActivate,
    activate,
    dispose,
  });
  const b = f.bridge({ finalRaw: newer.raw });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(activate).not.toHaveBeenCalled();
  expect(f.core.view.writable).toBe(false);
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toBe(
    newer.raw.rawJson,
  );
});

it("stays blocked if final conflict persistence throws after failed activation", async () => {
  const f = await fixture();
  const run = f.writer.run.bind(f.writer);
  let calls = 0;
  let throwingConflict: boolean | undefined;
  vi.spyOn(f.writer, "run").mockImplementation((operation) => {
    if (++calls === 2) {
      throwingConflict = JSON.parse(f.core.exportJson()).live.sourceConflict;
      throw Error("Synthetic final conflict queue failure");
    }
    return run(operation);
  });
  const b = f.bridge({ enabled: false });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("blocked");
  expect(calls).toBe(2);
  expect(throwingConflict).toBe(true);
  expect(f.core.view.persistenceIssue).toBeNull();
  expect(f.core.view.phase).toBe("read-only");
  expect(f.core.view.writable).toBe(false);
  expect(b.state!.closed).toBe(true);
  const live = JSON.parse(f.core.exportJson()).live;
  expect(live.sourceConflict).toBe(true);
  expect(live.sourceBuffer).toBe(b.state!.source.source);
  expect(live.visualRecovery).toEqual(f.origin.raw.recovery);
});

it("retains Visual when a pending failure is reported during final physical preparation", async () => {
  const f = await fixture(),
    before = f.core.view.sourceStatus;
  const b = f.bridge({
    beforeRetire(state) {
      state.seed.lease.status("unavailable");
      expect(f.core.view.sourceStatus).toBe(before);
    },
  });
  expect(await f.core.switchVisualToSource(b.adapter)).toBe("retained");
  expect(b.adapter.destroyLeaving).not.toHaveBeenCalled();
  expect(f.core.view.mode).toBe("visual");
  expect(f.core.view.writable).toBe(true);
  expect(f.parsers[0].dispose).toHaveBeenCalledOnce();
});
