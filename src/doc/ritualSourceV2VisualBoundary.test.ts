// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import { createRitualSourceV2Fence } from "./ritualSourceV2Fence";
import { attachRitualSourceV2VisualBoundary } from "./ritualSourceV2VisualBoundary";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { prepareRitualVisualV2 } from "./ritualVisualV2Mount";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
});
function fixture() {
  const parent = document.createElement("div"),
    destination = document.createElement("div");
  document.body.append(parent, destination);
  let sourceAlive = true,
    loadCurrent = true,
    targetNonce = 0;
  const onSnapshot = vi.fn(),
    onUpdate = vi.fn();
  // Mutable fault-injection port; the Main extension/session remain actual.
  const editing = {
    ...createRitualSourceV2Editing(
      {
        current: () => sourceAlive,
        adopt: readRitualSourceV2Document,
        onSnapshot,
        onValidated() {},
        onStatus() {},
        onError(error) {
          throw error;
        },
        createClient: () => ({
          request: async (source, identities) =>
            structuredClone(
              processRitualSourceV2Work({ id: 1, source, identities }),
            ),
          invalidate() {},
          dispose() {},
        }),
      },
      { source: "//- magickli-ritual-pug 2\r\nnote Words", identities: [] },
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
    sourceCurrent: () => sourceAlive,
  });
  const abort = new AbortController();
  const targets: Extract<
    ReturnType<typeof prepareRitualVisualV2>,
    { status: "ready" }
  >[] = [];
  let targetSignal: AbortSignal | undefined;
  const options = {
    signal: abort.signal,
    current: () => loadCurrent,
    prepare: vi.fn(
      async (
        document: Parameters<typeof prepareRitualVisualV2>[0],
        signal: AbortSignal,
      ) => {
        targetSignal = signal;
        const nonce = ++targetNonce;
        // The target belongs to the parent load/target nonce, not Source's alive.
        const prepared = prepareRitualVisualV2(document, {
          element: destination,
          label: "Synthetic target",
          current: () => loadCurrent && targetNonce === nonce,
          onUpdate,
        });
        if (prepared.status !== "ready")
          throw new Error("Synthetic target unsupported");
        targets.push(prepared);
        return prepared;
      },
    ),
  };
  let destroyed = false;
  const destroy = vi.fn(() => {
    if (destroyed) return;
    destroyed = true;
    boundary.dispose();
    editing.remember(view);
    view.destroy();
    sourceAlive = false;
  });
  cleanups.push(() => {
    boundary.dispose();
    destroy();
    abort.abort();
    for (const target of targets) target.dispose();
  });
  return {
    view,
    editing,
    boundary,
    fence,
    options,
    abort,
    destroy,
    targets,
    onSnapshot,
    onUpdate,
    targetSignal: () => targetSignal,
    deactivateLoad: () => {
      loadCurrent = false;
    },
    deactivateSource: () => {
      sourceAlive = false;
    },
  };
}
async function ready(f: ReturnType<typeof fixture>) {
  const result = await f.boundary.prepare(f.options);
  expect(result.kind).toBe("prepared");
  if (result.kind !== "prepared") throw new Error("No transfer");
  return result;
}
it("allows its expected Source owner cleanup inside physical retirement without cancelling the new visual lifetime", async () => {
  const f = fixture(),
    transfer = await ready(f),
    node = f.view.dom;
  expect(transfer.finish(f.destroy).kind).toBe("activated");
  expect(node.isConnected).toBe(false);
  expect(f.targetSignal()!.aborted).toBe(false);
  expect(f.targets[0].editor.isEditable).toBe(true);
  f.abort.abort();
  expect(f.targetSignal()!.aborted).toBe(false);
  f.onUpdate.mockClear();
  f.targets[0].editor.commands.insertContent(" continues");
  expect(f.onUpdate).toHaveBeenCalled();
});
it("keeps final capture owned through its expected observer cleanup", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    f.boundary.dispose();
    expect(f.targetSignal()!.aborted).toBe(false);
    expect(f.fence.isHeld(f.view.state)).toBe(true);
    f.view.dispatch({
      changes: { from: f.view.state.doc.length, insert: " final" },
    });
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  if (result.kind !== "recreate-source") throw new Error("No recovery");
  expect(result.recovery.source).toContain("Words final");
  expect(f.onSnapshot).toHaveBeenLastCalledWith(
    expect.objectContaining({
      sourceBuffer: expect.stringContaining("Words final"),
    }),
    true,
  );
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("cancels an unexpected owner teardown during asynchronous preparation and disposes its late destination", async () => {
  const f = fixture(),
    prepare = f.options.prepare;
  let entered!: () => void, release!: () => void;
  const entering = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.options.prepare = vi.fn(async (document, signal) => {
    const target = await prepare(document, signal);
    entered();
    await gate;
    return target;
  });
  const pending = f.boundary.prepare(f.options);
  await entering;
  f.boundary.dispose();
  expect(f.targetSignal()!.aborted).toBe(true);
  const hold = f.editing.holdProjection(f.view);
  expect(hold).not.toBeNull();
  hold!.release();
  release();
  expect((await pending).kind).toBe("busy");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("closes a prepared attempt after unexpected owner teardown without retiring Source twice", async () => {
  const f = fixture(),
    transfer = await ready(f);
  f.boundary.dispose();
  expect(transfer.finish(f.destroy).kind).toBe("closed");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("does not let a nested finish clean up the outer retirement", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    expect(transfer.finish(f.destroy).kind).toBe("closed");
    expect(f.targetSignal()!.aborted).toBe(false);
    f.abort.abort();
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  expect(f.targetSignal()!.aborted).toBe(true);
  expect(f.destroy).toHaveBeenCalledTimes(1);
});
it("preserves reentrant caller cancellation during expected retirement", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    expect(transfer.dispose().kind).toBe("closed");
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("honors an external abort even inside expected physical retirement", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    f.abort.abort();
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  expect(f.targetSignal()!.aborted).toBe(true);
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("rejects competing preparations while retaining the first attempt", async () => {
  const f = fixture(),
    first = f.boundary.prepare(f.options);
  expect((await f.boundary.prepare(f.options)).kind).toBe("busy");
  const result = await first;
  expect(result.kind).toBe("prepared");
  if (result.kind === "prepared") result.dispose();
  expect(f.options.prepare).toHaveBeenCalledTimes(1);
});
it("makes consumed old finalizers no-ops after a fresh attempt starts", async () => {
  const f = fixture(),
    old = await ready(f);
  expect(old.dispose().kind).toBe("retained");
  const next = await ready(f);
  expect(old.dispose().kind).toBe("closed");
  expect(old.finish(f.destroy).kind).toBe("closed");
  expect(next.finish(f.destroy).kind).toBe("activated");
});

it("refuses destination activation if the load changes during expected retirement", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    f.deactivateLoad();
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("closes a stale Source configuration before delegating destructive retirement", async () => {
  const f = fixture(),
    transfer = await ready(f);
  f.deactivateSource();
  expect(transfer.finish(f.destroy).kind).toBe("closed");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  // Restore only for fixture teardown; no old-source operation resumes.
});

function failProjectionRelease(f: ReturnType<typeof fixture>) {
  const acquire = f.editing.holdProjection.bind(f.editing);
  vi.spyOn(f.editing, "holdProjection").mockImplementation((view) => {
    const hold = acquire(view);
    return (
      hold && {
        ...hold,
        release() {
          throw new Error("Synthetic projection release failure");
        },
      }
    );
  });
}
it("preserves blocked cleanup when Source becomes stale before finish", async () => {
  const f = fixture();
  failProjectionRelease(f);
  const transfer = await ready(f);
  f.deactivateSource();
  expect(transfer.finish(f.destroy)).toEqual({
    kind: "blocked",
    recovery: f.editing.recovery(),
  });
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("preserves blocked cleanup when Source becomes stale as preparation is delivered", async () => {
  const f = fixture();
  failProjectionRelease(f);
  const recovery = f.editing.recovery.bind(f.editing);
  vi.spyOn(f.editing, "recovery").mockImplementation(() => {
    queueMicrotask(f.deactivateSource);
    return recovery();
  });
  const result = await f.boundary.prepare(f.options);
  expect(result).toEqual({ kind: "blocked", recovery: recovery() });
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
