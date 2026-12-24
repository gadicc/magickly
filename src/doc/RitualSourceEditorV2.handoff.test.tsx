// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { EditorView } from "@uiw/react-codemirror";
import React from "react";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import RitualSourceEditor, {
  type RitualSourceV2Ready,
} from "./RitualSourceEditor";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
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
const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  cleanup();
});
function fixture(
  allowVisualHandoff = true,
  strict = false,
  staleTargetRemainsCurrent = false,
) {
  const holder = { ready: null as RitualSourceV2Ready | null };
  const controls = {
    retire: () => {},
    activity: (_visible: boolean) => {},
    replace: (_value: { generation: string; source: string }) => {},
  };
  let loadCurrent = true,
    targetNonce = 0;
  const source = "//- magickli-ritual-pug 2\r\nnote Words";
  const onSnapshot = vi.fn(),
    onUpdate = vi.fn(),
    onError = vi.fn();
  const options = {
    current: () => loadCurrent,
    adopt: readRitualSourceV2Document,
    createClient: vi.fn(() => ({
      request: async (
        source: string,
        identities: Parameters<
          typeof processRitualSourceV2Work
        >[0]["identities"],
      ) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
      invalidate() {},
      dispose() {},
    })),
    onSnapshot,
    onValidated: vi.fn(),
    onStatus: vi.fn(),
    onError,
  };
  const targets: Extract<
    ReturnType<typeof prepareRitualVisualV2>,
    { status: "ready" }
  >[] = [];
  function Host() {
    const [mounted, setMounted] = React.useState(true),
      [visible, setVisible] = React.useState(true);
    const [input, setInput] = React.useState({
      generation: "synthetic-handoff-a",
      source,
    });
    controls.retire = () => setMounted(false);
    controls.activity = setVisible;
    controls.replace = setInput;
    return (
      <>
        <React.Activity mode={visible ? "visible" : "hidden"}>
          {mounted && (
            <RitualSourceEditor
              value={input.source}
              dialect="pug-v2"
              disabled={false}
              v2={{
                generation: input.generation,
                options,
                allowVisualHandoff,
                onReady(value) {
                  holder.ready = value;
                },
              }}
            />
          )}
        </React.Activity>
        <div data-testid="synthetic-visual-parent" />
      </>
    );
  }
  const rendered = render(
    strict ? (
      <React.StrictMode>
        <Host />
      </React.StrictMode>
    ) : (
      <Host />
    ),
  );
  const abort = new AbortController();
  const transfer = {
    signal: abort.signal,
    current: () => loadCurrent,
    prepare: vi.fn(
      async (
        document: Parameters<typeof prepareRitualVisualV2>[0],
        _signal: AbortSignal,
      ) => {
        const nonce = ++targetNonce;
        const prepared = prepareRitualVisualV2(document, {
          element: rendered.getByTestId("synthetic-visual-parent"),
          label: "Synthetic visual target",
          current: () =>
            loadCurrent && (staleTargetRemainsCurrent || targetNonce === nonce),
          onUpdate,
        });
        if (prepared.status !== "ready")
          throw new Error("Synthetic destination unsupported");
        targets.push(prepared);
        return prepared;
      },
    ),
  };
  disposers.push(() => {
    loadCurrent = false;
    abort.abort();
    for (const target of targets) target.dispose();
  });
  return {
    ...rendered,
    holder,
    controls,
    transfer,
    targets,
    options,
    onSnapshot,
    onUpdate,
    onError,
    source,
    abort,
    view: () =>
      EditorView.findFromDOM(rendered.container.querySelector(".cm-editor")!)!,
    async prepare() {
      await waitFor(() => expect(holder.ready?.visualHandoff).toBeTruthy());
      return holder.ready!.visualHandoff!.prepare(transfer);
    },
  };
}
function gate() {
  let entered!: () => void, release!: () => void;
  const entering = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    entering,
    waiting,
    entered: () => entered(),
    release: () => release(),
  };
}
it("keeps the default Ready shape without opting into handoff", async () => {
  const f = fixture(false);
  await waitFor(() => expect(f.holder.ready).not.toBeNull());
  expect(Object.keys(f.holder.ready!)).toEqual(["flush", "snapshot"]);
  expect(f.holder.ready!.visualHandoff).toBeUndefined();
});
it.each([false, true])(
  "physically destroys React Source before enabling PM (StrictMode=%s)",
  async (strict) => {
    const f = fixture(true, strict),
      sourceNode = f.view().dom;
    const prepared = await f.prepare();
    expect(prepared.kind).toBe("prepared");
    if (prepared.kind !== "prepared") throw new Error("No transfer");
    expect(prepared.projection.source).toBe(f.source);
    expect(f.targets[0].editor.isEditable).toBe(false);
    let disconnectedAtEnable = false;
    const editor = f.targets[0].editor,
      original = editor.setEditable.bind(editor);
    const enable = vi
      .spyOn(editor, "setEditable")
      .mockImplementation((value, emitUpdate) => {
        if (value) disconnectedAtEnable = !sourceNode.isConnected;
        original(value, emitUpdate);
      });
    let result: ReturnType<typeof prepared.finish>;
    expect(f.view().dom).toBe(sourceNode);
    expect(sourceNode.isConnected).toBe(true);
    act(() => {
      result = prepared.finish(() => flushSync(f.controls.retire));
    });
    expect(result!.kind).toBe("activated");
    expect(sourceNode.isConnected).toBe(false);
    expect(f.holder.ready).toBeNull();
    expect(enable).toHaveBeenCalledWith(true, false);
    expect(disconnectedAtEnable).toBe(true);
    expect(editor.isEditable).toBe(true);
    f.onUpdate.mockClear();
    editor.commands.insertContent(" after retirement");
    expect(f.onUpdate).toHaveBeenCalled();
    expect(f.onError).not.toHaveBeenCalled();
  },
);
it.each([
  { outcome: "recreate-source", strict: false },
  { outcome: "blocked", strict: false },
  { outcome: "recreate-source", strict: true },
  { outcome: "blocked", strict: true },
] as const)(
  "rebuilds editable Source after $outcome (StrictMode=$strict)",
  async ({ outcome, strict }) => {
    const f = fixture(true, strict),
      prepared = await f.prepare();
    if (prepared.kind !== "prepared") throw new Error("No transfer");
    const oldView = f.view(),
      oldReady = f.holder.ready!;
    if (outcome === "recreate-source")
      vi.spyOn(f.targets[0], "activate").mockReturnValue(false);
    let result: ReturnType<typeof prepared.finish>;
    act(() => {
      result = prepared.finish(() => {
        if (outcome === "recreate-source")
          flushSync(() => f.controls.activity(false));
      });
    });
    expect(result!.kind).toBe(outcome);
    if (result!.kind !== outcome) throw new Error("Unexpected outcome");
    expect(result!.recovery.source).toBe(f.source);
    expect(f.targets[0].editor.isEditable).toBe(false);
    expect(f.targets[0].editor.isDestroyed).toBe(true);
    if (outcome === "blocked") {
      expect(oldView.state.readOnly).toBe(true);
      act(() => f.controls.activity(false));
    }
    act(() => f.controls.activity(true));
    await waitFor(() => expect(f.holder.ready).not.toBeNull());
    const restored = f.view();
    expect(restored).not.toBe(oldView);
    expect(restored.state.doc.toString()).toBe(
      result!.recovery.source.replace(/\r\n?/g, "\n"),
    );
    expect(restored.state.readOnly).toBe(false);
    expect(restored.state.facet(EditorView.editable)).toBe(true);
    expect(await oldReady.flush()).toEqual({
      kind: "busy",
      reason: "inactive",
    });
    act(() =>
      restored.dispatch({
        changes: { from: restored.state.doc.length, insert: " resumed" },
      }),
    );
    expect(f.onSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceBuffer: restored.state.doc.toString() }),
      true,
    );
    const fresh = await f.prepare();
    expect(fresh.kind).toBe("prepared");
    if (fresh.kind === "prepared") fresh.dispose();
    expect(f.onError).not.toHaveBeenCalled();
  },
);
it("retains new Source input during asynchronous target preparation", async () => {
  const f = fixture(),
    wait = gate(),
    prepare = f.transfer.prepare;
  f.transfer.prepare = vi.fn(async (document, signal) => {
    const target = await prepare(document, signal);
    wait.entered();
    await wait.waiting;
    return target;
  });
  const preparing = f.prepare();
  await wait.entering;
  const view = f.view(),
    ready = f.holder.ready;
  act(() =>
    view.dispatch({
      changes: { from: view.state.doc.length, insert: " later" },
    }),
  );
  wait.release();
  expect((await preparing).kind).toBe("busy");
  expect(f.holder.ready).toBe(ready);
  expect(f.view()).toBe(view);
  expect(view.state.doc.toString()).toContain("Words later");
  expect(view.state.readOnly).toBe(false);
  expect(f.targets[0].editor.isDestroyed).toBe(true);
});
it("cancels Activity teardown and keeps a new target intact when the old preparation resolves late", async () => {
  // Deliberately keep the old PM guard true: Source lifetime cancellation,
  // rather than our fixture's successor nonce, must reject that old attempt.
  const f = fixture(true, false, true),
    wait = gate(),
    prepare = f.transfer.prepare;
  let first = true;
  f.transfer.prepare = vi.fn(async (document, signal) => {
    const target = await prepare(document, signal);
    if (first) {
      first = false;
      wait.entered();
      await wait.waiting;
    }
    return target;
  });
  const oldPreparing = f.prepare();
  await wait.entering;
  const oldReady = f.holder.ready!;
  act(() => f.controls.activity(false));
  expect(f.holder.ready).toBeNull();
  act(() => f.controls.activity(true));
  await waitFor(() => expect(f.holder.ready).not.toBeNull());
  expect(f.holder.ready).not.toBe(oldReady);
  expect(await oldReady.flush()).toMatchObject({
    kind: "busy",
    reason: "inactive",
  });
  const fresh = await f.prepare();
  expect(fresh.kind).toBe("prepared");
  if (fresh.kind !== "prepared") throw new Error("No new transfer");
  let result: ReturnType<typeof fresh.finish>;
  act(() => {
    result = fresh.finish(() => flushSync(f.controls.retire));
  });
  expect(result!.kind).toBe("activated");
  wait.release();
  expect((await oldPreparing).kind).toBe("busy");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(f.targets[1].editor.isDestroyed).toBe(false);
  expect(f.targets[1].editor.isEditable).toBe(true);
});
it("invalidates old preparation when configuration changes on the same CM view", async () => {
  const f = fixture(),
    wait = gate(),
    prepare = f.transfer.prepare;
  f.transfer.prepare = vi.fn(async (document, signal) => {
    const target = await prepare(document, signal);
    wait.entered();
    await wait.waiting;
    return target;
  });
  const preparing = f.prepare();
  await wait.entering;
  const view = f.view(),
    oldReady = f.holder.ready!;
  act(() =>
    f.controls.replace({
      generation: "synthetic-handoff-b",
      source: "//- magickli-ritual-pug 2\nnote Other",
    }),
  );
  expect(f.view()).toBe(view);
  expect(f.holder.ready).not.toBe(oldReady);
  wait.release();
  expect((await preparing).kind).toBe("busy");
  expect(f.view().state.doc.toString()).toContain("Other");
  expect(f.targets[0].editor.isDestroyed).toBe(true);
  expect(await oldReady.visualHandoff!.prepare(f.transfer)).toEqual({
    kind: "busy",
  });
  expect(f.transfer.prepare).toHaveBeenCalledTimes(1);
});
it("refuses a composing source without creating a destination", async () => {
  const f = fixture(),
    view = f.view();
  const original = Object.getOwnPropertyDescriptor(view, "composing");
  Object.defineProperty(view, "composing", {
    configurable: true,
    get: () => true,
  });
  try {
    expect((await f.prepare()).kind).toBe("busy");
    expect(f.transfer.prepare).not.toHaveBeenCalled();
    expect(f.view()).toBe(view);
  } finally {
    if (original) Object.defineProperty(view, "composing", original);
    else Reflect.deleteProperty(view, "composing");
  }
});
