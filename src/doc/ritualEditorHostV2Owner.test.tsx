// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { LockedRecoveryQueue } from "../offline/recovery";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { RitualEditorHostOwnerV2 } from "./ritualEditorHostV2Owner";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import { getRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";
import { RetiredRitualEditorsV2 } from "./ritualRetiredRecoveryV2";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";

const finish: (() => Promise<void>)[] = [];
afterEach(async () => {
  cleanup();
  for (const release of finish.splice(0)) await release();
  vi.restoreAllMocks();
});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function fixture(
  recovery?: LockedRecoveryQueue,
  retiredRecovery?: RetiredRitualEditorsV2,
) {
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic owner",
    documentJson: '{"format":"magickli-ritual","version":2,"nodes":[]}',
  };
  let row: SemanticDraftV2 | undefined;
  const losses: ReturnType<typeof deferred>[] = [];
  const heldLocks = new Set<string>();
  let overlaps = 0;
  const writers: RitualDraftWriterV2[] = [],
    parsers: { dispose: ReturnType<typeof vi.fn> }[] = [],
    cores: RitualEditorHostSessionV2[] = [],
    owners: RitualEditorHostOwnerV2[] = [],
    guards: ReturnType<typeof vi.fn>[] = [];
  const ports: RitualSourceHostPortsV2 = {
    store: {
      namespace: "magickli-harness-react-owner",
      load: async () => structuredClone(row),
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
        message: "Synthetic unknown",
        retryable: true,
      })),
    },
    createWriter: vi.fn((name) => {
      const loss = deferred();
      losses.push(loss);
      const writer = new RitualDraftWriterV2(name, {
        request: async (lockName, _opts, cb) => {
          if (heldLocks.has(lockName)) {
            overlaps++;
            return cb(null);
          }
          heldLocks.add(lockName);
          try {
            return await Promise.race([
              cb({}),
              loss.promise.then(() => {
                throw Error("Synthetic ownership loss");
              }),
            ]);
          } finally {
            heldLocks.delete(lockName);
          }
        },
      });
      writers.push(writer);
      return writer;
    }),
    createParser: vi.fn(() => {
      const parser = {
        request: async (
          source: string,
          identities: Parameters<
            ReturnType<RitualSourceHostPortsV2["createParser"]>["request"]
          >[1],
        ) =>
          structuredClone(
            processRitualSourceV2Work({ id: 1, source, identities }),
          ),
        invalidate: vi.fn(),
        dispose: vi.fn(),
      };
      parsers.push(parser);
      return parser;
    }),
    print: async () => "//- magickli-ritual-pug 2\n",
    operationId: createUuidV7,
    now: () => 1,
  };
  const beforeDispose = vi.fn();
  function makeOwner() {
    const owner = new RitualEditorHostOwnerV2({
      recovery,
      retiredRecovery,
      create: (options) => {
        const core = new RitualEditorHostSessionV2(base, ports, options, true);
        cores.push(core);
        return core;
      },
      installDeparture: () => {
        const remove = vi.fn();
        guards.push(remove);
        return remove;
      },
      beforeDispose,
    });
    owners.push(owner);
    return owner;
  }
  finish.push(async () => {
    for (const owner of owners) await owner.closing;
    for (const core of cores) await core.dispose();
    // Tests deliberately exercise terminal handles; release their owned writers.
    for (const writer of writers) await writer.dispose();
  });
  return {
    base,
    ports,
    cores,
    parsers,
    writers,
    owners,
    guards,
    makeOwner,
    beforeDispose,
    heldLocks,
    get overlaps() {
      return overlaps;
    },
    lose(index = 0) {
      losses[index].resolve();
    },
    get row() {
      return row;
    },
  };
}
function ChildCapture({
  owner,
  text,
}: {
  owner: RitualEditorHostOwnerV2;
  text?: string;
}) {
  const core = owner.core!,
    generation = core.view.sourceGeneration;
  React.useLayoutEffect(() => {
    const lease = core.leaseSource();
    expect(lease.generation).toBe(generation);
    return () => {
      if (text) {
        expect(lease.current()).toBe(true);
        lease.capture({
          ...core.view.capture!,
          sourceBuffer: "//- magickli-ritual-pug 2\nnote " + text,
          sourceDirty: true,
        });
      }
    };
  }, [core, generation, text]);
  return <p>Child is mounted</p>;
}
function LayoutObservation({
  writable,
  onLayout,
}: {
  writable: boolean;
  onLayout?: (value: boolean) => void;
}) {
  React.useLayoutEffect(() => {
    onLayout?.(writable);
  }, [writable, onLayout]);
  return null;
}
function Panel({
  owner,
  captureOnCleanup,
  onDeliver,
  onLayout,
}: {
  owner: RitualEditorHostOwnerV2;
  captureOnCleanup?: string;
  onDeliver?(value: typeof owner.snapshot): void;
  onLayout?(writable: boolean): void;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  const [snapshot, setSnapshot] = React.useState(owner.snapshot);
  const rendered = React.useRef(snapshot.version);
  React.useLayoutEffect(() => {
    rendered.current = snapshot.version;
  });
  const publish = React.useCallback(
    (value: typeof owner.snapshot) => {
      onDeliver?.(value);
      setSnapshot(value);
    },
    [onDeliver],
  );
  React.useLayoutEffect(
    () => owner.connect(root.current!, rendered.current, publish),
    [owner, publish],
  );
  React.useEffect(() => owner.start(), [owner]);
  return (
    <div ref={root}>
      {snapshot.view ? (
        <LayoutObservation
          writable={snapshot.view.writable}
          onLayout={onLayout}
        />
      ) : null}
      <output data-testid="phase">{snapshot.view?.phase ?? "opening"}</output>
      <output data-testid="raw">{snapshot.view?.capture?.sourceBuffer}</output>
      <output data-testid="title">{snapshot.view?.liveTitle}</output>
      {snapshot.view?.sourceGeneration &&
      snapshot.core === owner.core &&
      owner.core ? (
        <ChildCapture owner={owner} text={captureOnCleanup} />
      ) : null}
    </div>
  );
}
it.each([false, true])(
  "constructs one committed Core and writer (StrictMode=%s)",
  async (strict) => {
    const f = fixture(),
      owner = f.makeOwner();
    const tree = <Panel owner={owner} />;
    const view = render(
      strict ? <React.StrictMode>{tree}</React.StrictMode> : tree,
    );
    await waitFor(() =>
      expect(screen.getByTestId("phase").textContent).toBe("editing"),
    );
    expect(f.cores).toHaveLength(1);
    expect(f.writers).toHaveLength(1);
    expect(f.writers[0].active).toBe(true);
    expect(f.parsers).toHaveLength(1);
    view.unmount();
    await owner.closing;
    expect(f.writers[0].active).toBe(false);
    expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  },
);
it("retains Core, pending writes and final child capture while Activity hides it", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (value) => {
    await gate.promise;
    return save(value);
  });
  const tree = (mode: "visible" | "hidden") => (
    <React.Activity mode={mode}>
      <Panel owner={owner} captureOnCleanup="Final child input" />
    </React.Activity>
  );
  const view = render(tree("visible"));
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  const core = owner.core!;
  view.rerender(tree("hidden"));
  expect(owner.active).toBe(false);
  expect(owner.core).toBe(core);
  expect(core.view.capture!.sourceBuffer).toContain("Final child input");
  expect(f.guards[0]).not.toHaveBeenCalled();
  await act(async () => {
    gate.resolve();
    await core.flushLocal();
  });
  expect(f.row!.sourceBuffer).toContain("Final child input");
  view.rerender(tree("visible"));
  expect(owner.active).toBe(true);
  expect(owner.core).toBe(core);
  expect(screen.getByTestId("raw").textContent).toContain("Final child input");
  expect(f.cores).toHaveLength(1);
});
it("drains a hidden predecessor before its replacement can write", async () => {
  const f = fixture(),
    old = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (value) => {
    await gate.promise;
    return save(value);
  });
  const tree = (
    owner: RitualEditorHostOwnerV2,
    mode: "visible" | "hidden",
    key: string,
  ) => (
    <React.Activity mode={mode}>
      <Panel
        key={key}
        owner={owner}
        captureOnCleanup="Remembered across eviction"
      />
    </React.Activity>
  );
  const view = render(tree(old, "visible", "old"));
  await waitFor(() => expect(old.core?.view.phase).toBe("editing"));
  view.rerender(tree(old, "hidden", "old"));
  const next = f.makeOwner();
  view.rerender(tree(next, "visible", "new"));
  await waitFor(() => expect(f.writers).toHaveLength(2));
  expect(old.closing).not.toBeNull();
  expect(f.beforeDispose).toHaveBeenCalledWith(old.core);
  expect(f.writers[0].active).toBe(false);
  expect(f.writers[1].active).toBe(false);
  expect(next.core!.view.phase).toBe("loading");
  expect(f.guards[0]).not.toHaveBeenCalled();
  gate.resolve();
  await waitFor(() => expect(next.core!.view.phase).toBe("editing"));
  expect(f.writers[1].active).toBe(true);
  expect(next.core!.view.capture!.sourceBuffer).toContain(
    "Remembered across eviction",
  );
  await old.closing;
  expect(f.guards[0]).toHaveBeenCalledTimes(1);
  expect(f.overlaps).toBe(0);
});
it("retains over-limit memory and delivers snapshots while hidden", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    delivered = vi.fn();
  const tree = (mode: "visible" | "hidden") => (
    <React.Activity mode={mode}>
      <Panel owner={owner} onDeliver={delivered} />
    </React.Activity>
  );
  const view = render(tree("visible"));
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  const core = owner.core!,
    before = owner.snapshot;
  expect(owner.snapshot).toBe(before);
  view.rerender(tree("hidden"));
  const calls = delivered.mock.calls.length;
  act(() => {
    core.captureTitle("x".repeat(40_001));
  });
  expect(delivered.mock.calls.length).toBeGreaterThan(calls);
  expect(owner.snapshot.version).toBeGreaterThan(before.version);
  expect(core.view.capture!.title).toHaveLength(40_001);
  await expect(core.flushLocal()).rejects.toThrow("not durable");
  expect(f.guards[0]).not.toHaveBeenCalled();
  view.rerender(tree("visible"));
  expect(screen.getByTestId("title").textContent).toHaveLength(40_001);
  expect(owner.core).toBe(core);
  expect(f.cores).toHaveLength(1);
  await act(async () => {
    core.captureTitle("Recovered name");
    await core.flushLocal();
  });
  expect(f.row!.title).toBe("Recovered name");
});
it("captures child cleanup before beforeDispose and retains protection until writes drain", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (value) => {
    await gate.promise;
    return save(value);
  });
  const view = render(
    <Panel owner={owner} captureOnCleanup="Final layout input" />,
  );
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  const core = owner.core!,
    lease = core.leaseSource();
  f.beforeDispose.mockImplementation((value) => {
    expect(lease.current()).toBe(true);
    expect(value.view.capture.sourceBuffer).toContain("Final layout input");
    value.captureTitle("Captured before Core closes");
  });
  view.unmount();
  expect(owner.closing).not.toBeNull();
  expect(lease.current()).toBe(false);
  expect(f.beforeDispose).toHaveBeenCalledTimes(1);
  expect(owner.snapshot.issue).toBeNull();
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  expect(f.ports.store.save).toHaveBeenCalled();
  expect(f.guards[0]).not.toHaveBeenCalled();
  gate.resolve();
  await owner.closing;
  expect(f.row!.title).toBe("Captured before Core closes");
  expect(f.row!.sourceBuffer).toContain("Final layout input");
  expect(f.guards[0]).toHaveBeenCalledTimes(1);
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
});
it("keeps Core through a Suspense layout disconnection and reuses it on reveal", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  function Pending({ suspend }: { suspend: boolean }) {
    if (suspend) throw gate.promise;
    return <Panel owner={owner} captureOnCleanup="Final Suspense input" />;
  }
  const tree = (suspend: boolean) => (
    <React.Suspense fallback={<p>Waiting</p>}>
      <Pending suspend={suspend} />
    </React.Suspense>
  );
  const view = render(tree(false));
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  const core = owner.core!;
  view.rerender(tree(true));
  expect(owner.active).toBe(false);
  expect(owner.core).toBe(core);
  expect(f.writers[0].active).toBe(true);
  expect(f.guards[0]).not.toHaveBeenCalled();
  await act(async () => {
    gate.resolve();
    view.rerender(tree(false));
  });
  expect(owner.active).toBe(true);
  expect(owner.core).toBe(core);
  expect(f.cores).toHaveLength(1);
  expect(screen.getByTestId("raw").textContent).toContain(
    "Final Suspense input",
  );
});
it("restarts a deferred bootstrap after a layout-only Suspense interruption", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  const started = vi.spyOn(owner, "start");
  let reveal!: () => void;
  function Pending({ suspend }: { suspend: boolean }) {
    if (suspend) throw gate.promise;
    return <Panel owner={owner} />;
  }
  function Harness() {
    const [suspend, setSuspend] = React.useState(false);
    reveal = () => setSuspend(false);
    React.useLayoutEffect(() => {
      setSuspend(true);
    }, []);
    return (
      <React.Suspense fallback={<p>Waiting</p>}>
        <Pending suspend={suspend} />
      </React.Suspense>
    );
  }
  render(<Harness />);
  await act(async () => {});
  expect(f.cores).toHaveLength(0);
  expect(started).toHaveBeenCalledTimes(1);
  await act(async () => {
    gate.resolve();
    reveal();
  });
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  expect(f.cores).toHaveLength(1);
  expect(started).toHaveBeenCalledTimes(1);
});
it("cancels initial construction when a committed root is immediately removed", async () => {
  const f = fixture(),
    owner = f.makeOwner();
  const view = render(<Panel owner={owner} />);
  view.unmount();
  await act(async () => {});
  expect(f.cores).toHaveLength(0);
  expect(f.writers).toHaveLength(0);
  expect(f.guards).toHaveLength(0);
});
it("requires a connected light-DOM root before any factory can run", () => {
  const f = fixture(),
    owner = f.makeOwner(),
    publish = vi.fn();
  expect(() =>
    owner.connect(document.createElement("div"), 0, publish),
  ).toThrow("connected");
  const host = document.createElement("div"),
    node = document.createElement("div");
  document.body.append(host);
  host.attachShadow({ mode: "open" }).append(node);
  expect(() => owner.connect(node, 0, publish)).toThrow("connected");
  host.remove();
  expect(f.cores).toHaveLength(0);
});
it("delivers writer loss while hidden before the child's first reveal layout", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    layouts = vi.fn();
  const tree = (mode: "visible" | "hidden") => (
    <React.Activity mode={mode}>
      <Panel owner={owner} onLayout={layouts} />
    </React.Activity>
  );
  const view = render(tree("visible"));
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  view.rerender(tree("hidden"));
  await act(async () => {
    f.lose();
    await f.writers[0].ended;
  });
  expect(owner.snapshot.view).toMatchObject({
    phase: "read-only",
    writable: false,
  });
  layouts.mockClear();
  view.rerender(tree("visible"));
  expect(layouts.mock.calls[0][0]).toBe(false);
  expect(f.cores).toHaveLength(1);
});
it("an old bootstrap result cannot publish into a replacement owner", async () => {
  const f = fixture(),
    old = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  let call = 0,
    oldSignal: AbortSignal | undefined;
  f.ports.print = vi.fn(async (_json, signal) => {
    if (++call === 1) {
      oldSignal = signal;
      await gate.promise;
    }
    return "//- magickli-ritual-pug 2\n";
  });
  const view = render(<Panel key="old" owner={old} />);
  await waitFor(() => expect(f.ports.print).toHaveBeenCalledTimes(1));
  const next = f.makeOwner();
  view.rerender(<Panel key="next" owner={next} />);
  await waitFor(() => expect(next.core?.view.phase).toBe("editing"));
  expect(oldSignal!.aborted).toBe(true);
  await old.closing;
  const snapshot = old.snapshot;
  await act(async () => {
    gate.resolve();
  });
  expect(old.snapshot).toBe(snapshot);
  expect(f.writers).toHaveLength(2);
  expect(f.writers.at(-1)!.active).toBe(true);
  expect(next.core!.view.phase).toBe("editing");
  expect(old.core!.view.phase).toBe("disposed");
  expect(f.parsers).toHaveLength(1);
});
it("refuses a second owner on the same still-connected React root", async () => {
  const f = fixture(),
    old = f.makeOwner();
  const view = render(<Panel owner={old} />);
  await waitFor(() => expect(old.core?.view.phase).toBe("editing"));
  const next = f.makeOwner();
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => view.rerender(<Panel owner={next} />)).toThrow("already owned");
  await waitFor(() => expect(old.closing).not.toBeNull());
  await old.closing;
  expect(f.cores).toHaveLength(1);
  expect(f.writers[0].active).toBe(false);
});
it("drains writes despite throwing delivery, capture and guard-cleanup ports", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    gate = deferred();
  finish.unshift(async () => {
    gate.resolve();
  });
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (value) => {
    await gate.promise;
    return save(value);
  });
  const node = document.createElement("div");
  document.body.append(node);
  const layout = owner.connect(node, 0, () => {
    throw Error("Synthetic UI delivery");
  });
  const passive = owner.start();
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  owner.core!.captureTitle("Queued before detach");
  f.beforeDispose.mockImplementation(() => {
    throw Error("Synthetic capture port");
  });
  f.guards[0].mockImplementation(() => {
    throw Error("Synthetic guard cleanup");
  });
  layout();
  node.remove();
  passive();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(f.ports.store.save).toHaveBeenCalled();
  expect(f.guards[0]).not.toHaveBeenCalled();
  gate.resolve();
  await expect(owner.closing).resolves.toBeUndefined();
  expect(f.row!.title).toBe("Queued before detach");
  expect(owner.snapshot.issue).toBe("capture");
  expect(f.writers[0].active).toBe(false);
  expect(f.heldLocks.size).toBe(0);
});
it("closes a Suspense-hidden root once while retaining protection for its gated write", async () => {
  const f = fixture(),
    owner = f.makeOwner(),
    suspend = deferred(),
    write = deferred();
  finish.unshift(async () => {
    suspend.resolve();
    write.resolve();
  });
  const save = f.ports.store.save;
  f.ports.store.save = vi.fn(async (value) => {
    await write.promise;
    return save(value);
  });
  const currentDuringCapture: boolean[] = [];
  f.beforeDispose.mockImplementation((core) => {
    currentDuringCapture.push(core.leaseSource().current());
  });
  function Pending({ hidden }: { hidden: boolean }) {
    if (hidden) throw suspend.promise;
    return <Panel owner={owner} captureOnCleanup="Before Suspense deletion" />;
  }
  const tree = (hidden: boolean) => (
    <React.Suspense fallback={<p>Waiting</p>}>
      <Pending hidden={hidden} />
    </React.Suspense>
  );
  const view = render(tree(false));
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  view.rerender(tree(true));
  view.unmount();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(owner.closing).not.toBeNull();
  expect(currentDuringCapture).toEqual([true]);
  expect(owner.snapshot.issue).toBeNull();
  expect(f.ports.store.save).toHaveBeenCalled();
  expect(f.guards[0]).not.toHaveBeenCalled();
  expect(f.parsers[0].dispose).toHaveBeenCalledTimes(1);
  write.resolve();
  await owner.closing;
  expect(f.row!.sourceBuffer).toContain("Before Suspense deletion");
  expect(f.guards[0]).toHaveBeenCalledTimes(1);
});
it("delivers the latest snapshot after a subscriber re-enters Core", async () => {
  const f = fixture(),
    owner = f.makeOwner();
  const onDeliver = (value: typeof owner.snapshot) => {
    if (value.view?.liveTitle === "Outer")
      owner.core!.captureTitle("Nested latest");
  };
  render(<Panel owner={owner} onDeliver={onDeliver} />);
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  await act(async () => {
    owner.core!.captureTitle("Outer");
    await owner.core!.flushLocal();
  });
  expect(screen.getByTestId("title").textContent).toBe("Nested latest");
  expect(f.row!.title).toBe("Nested latest");
});

it("coalesces repeated capture diagnostics into one recovery presentation", () => {
  const f = fixture(),
    owner = f.makeOwner();
  owner.reportCaptureIssue();
  const first = owner.snapshot;
  owner.reportCaptureIssue();
  expect(first.issue).toBe("capture");
  expect(owner.snapshot).toBe(first);
  expect(f.ports.createWriter).not.toHaveBeenCalled();
});

it("distinguishes a failed real IDB job receipt from a resolved owner resource drain", async () => {
  await import("fake-indexeddb/auto");
  const { default: Dexie } = await import("dexie");
  const { createSemanticDraftV2Store } = await import("./semanticDraftV2");
  const name = "magickli-semantic-editor-v2:owner-failure-" + createUuidV7();
  const actual = createSemanticDraftV2Store(name),
    f = fixture();
  Object.assign(f.ports.store, {
    namespace: name,
    load: actual.loadSemanticDraft,
    save: actual.saveSemanticDraft,
    confirm: actual.confirmSemanticSave,
    clear: actual.clearSemanticDraftIfUnchanged,
  });
  finish.push(async () => {
    await Dexie.delete(name);
    expect(await Dexie.exists(name)).toBe(false);
  });
  const owner = f.makeOwner(),
    ui = render(<Panel owner={owner} />);
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  const original = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    if (this.name === "drafts")
      throw new DOMException("Synthetic quota failure", "QuotaExceededError");
    return original.call(this, value, key);
  });
  const submitted = vi.spyOn(f.writers[0], "run");
  act(() => {
    expect(owner.core!.captureTitle("Synthetic failed final title")).toBe(true);
  });
  await waitFor(() => expect(submitted).toHaveBeenCalledOnce());
  await expect(submitted.mock.results[0].value).rejects.toThrow(
    "Draft could not be preserved locally",
  );
  await waitFor(() => expect(owner.core?.view.phase).toBe("local-error"));
  ui.unmount();
  await waitFor(() => expect(owner.closing).not.toBeNull());
  await expect(owner.closing).resolves.toBeUndefined();
  expect(
    await actual.loadSemanticDraft(f.base.ownerId, f.base.ritualId),
  ).toBeUndefined();
  expect(f.cores[0].exportJson()).toContain("Synthetic failed final title");
});

it("registers final owner recovery directly before resource closure", async () => {
  const queue = new LockedRecoveryQueue(),
    f = fixture(queue),
    owner = f.makeOwner();
  queue.subscribe(() => {
    throw new Error("Synthetic observer failure");
  });
  const root = document.createElement("div");
  document.body.append(root);
  const disconnect = owner.connect(root, owner.snapshot.version, () => {}),
    stop = owner.start();
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  const save = vi.mocked(f.ports.store.save);
  save.mockRejectedValueOnce(new Error("Synthetic IO failure"));
  owner.core!.captureTitle("Final owner input");
  await waitFor(() => expect(owner.core?.view.phase).toBe("local-error"));
  disconnect();
  root.remove();
  stop();
  await waitFor(() => expect(owner.closing).not.toBeNull());
  await owner.closing;
  await queue.retry();
  expect(queue.state.pending).toBe(0);
  expect(f.row?.title).toBe("Final owner input");
  expect(owner.core!.view.phase).toBe("disposed");
  expect(f.beforeDispose).toHaveBeenCalledOnce();
  expect(f.guards[0]).toHaveBeenCalledOnce();
});

it("rejects mismatched recovery queues before constructing a Core", () => {
  const a = new LockedRecoveryQueue(),
    registry = new RetiredRitualEditorsV2(a),
    f = fixture(new LockedRecoveryQueue(), registry);
  expect(() => f.makeOwner()).toThrow("Held recovery queue mismatch");
  expect(f.cores).toHaveLength(0);
});
it("retains the actual detached owner in the app-lived registry after direct queue registration", async () => {
  const queue = new LockedRecoveryQueue(),
    registry = getRitualEditorRecoveryV2(queue).retired,
    f = fixture(queue, registry),
    owner = f.makeOwner();
  vi.mocked(f.ports.store.save).mockRejectedValue(
    new Error("Synthetic full disk"),
  );
  const root = document.createElement("div");
  document.body.append(root);
  const disconnect = owner.connect(root, owner.snapshot.version, () => {}),
    stop = owner.start();
  await waitFor(() => expect(owner.core?.view.phase).toBe("editing"));
  owner.core!.captureTitle("Held detached owner");
  await waitFor(() => expect(owner.core?.view.phase).toBe("local-error"));
  disconnect();
  root.remove();
  stop();
  await waitFor(() => expect(owner.closing).not.toBeNull());
  await owner.closing;
  await queue.retry();
  expect(registry.has(f.base.ownerId, f.base.ritualId)).toMatchObject([
    { exportable: true, status: "failed" },
  ]);
  expect(queue.state.pending).toBe(1);
});

it("rejects a noncanonical same-queue registry before creating a Core", () => {
  const queue = new LockedRecoveryQueue();
  getRitualEditorRecoveryV2(queue);
  const f = fixture(queue, new RetiredRitualEditorsV2(queue));
  expect(() => f.makeOwner()).toThrow("Held recovery queue mismatch");
  expect(f.cores).toHaveLength(0);
});

it("does not claim or mutate a queue while rejecting an unregistered registry", () => {
  const queue = new LockedRecoveryQueue();
  const registry = new RetiredRitualEditorsV2(queue),
    before = Reflect.ownKeys(queue);
  const f = fixture(queue, registry);
  expect(() => f.makeOwner()).toThrow("Held recovery queue mismatch");
  expect(Reflect.ownKeys(queue)).toEqual(before);
  expect(f.cores).toHaveLength(0);
});
