// @vitest-environment jsdom
import { redo, undo, undoDepth } from "@codemirror/commands";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { EditorView, ViewPlugin } from "@uiw/react-codemirror";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import RitualSourceEditor, {
  type RitualSourceV2Ready,
} from "./RitualSourceEditor";
import { captureRitualSourceIdentitySnapshot } from "./ritualSourceIdentities";
import { createRitualSourceV2Destination } from "./ritualSourceV2Destination";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import * as editingModule from "./ritualSourceV2Editing";
import * as fenceModule from "./ritualSourceV2Fence";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
async function fixture(external = false) {
  const source = "//- magickli-ritual-pug 2\r\nnote#Person0000000001 Words";
  const parsed = processRitualSourceV2Work({ id: 1, source, identities: [] });
  if (!parsed.ok) throw Error("Synthetic model missing");
  const model = readRitualSourceV2Document(parsed.projection.documentJson)!;
  let adopted = false,
    alive = true,
    ready: RitualSourceV2Ready | null = null;
  const constructed: {
    view: EditorView;
    readOnly: boolean;
    editable: boolean;
  }[] = [];
  const fences: ReturnType<typeof fenceModule.createRitualSourceV2Fence>[] = [];
  const createFence = fenceModule.createRitualSourceV2Fence;
  vi.spyOn(fenceModule, "createRitualSourceV2Fence").mockImplementation(() => {
    const fence = createFence();
    fences.push(fence);
    return fence;
  });
  const createEditing = editingModule.createRitualSourceV2Editing;
  vi.spyOn(editingModule, "createRitualSourceV2Editing").mockImplementation(
    (...args) => {
      const editing = createEditing(...args);
      return {
        ...editing,
        extension: [
          editing.extension,
          ViewPlugin.fromClass(
            class {
              constructor(view: EditorView) {
                constructed.push({
                  view,
                  readOnly: view.state.readOnly,
                  editable: view.state.facet(EditorView.editable),
                });
              }
            },
          ),
        ],
      };
    },
  );
  const capture = vi.fn(),
    pendingCapture = vi.fn(),
    status = vi.fn(),
    error = vi.fn();
  const createClient = vi.fn(() => ({
    request: async (
      source: string,
      identities: Parameters<typeof processRitualSourceV2Work>[0]["identities"],
    ) =>
      structuredClone(processRitualSourceV2Work({ id: 1, source, identities })),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  }));
  const onReady = vi.fn((handle: RitualSourceV2Ready | null) => {
    ready = handle;
  });
  const externalDestination = external
    ? createRitualSourceV2Destination({
        current: () => alive,
        sourceCurrent: () => adopted && alive,
      })
    : null;
  const sourceDestination = externalDestination
    ? { controller: externalDestination }
    : { sourceCurrent: () => adopted && alive };
  const v2 = {
    generation: "synthetic-destination",
    allowVisualHandoff: true,
    sourceDestination,
    options: {
      current: () => alive,
      adopt: readRitualSourceV2Document,
      createClient,
      onSnapshot(
        snapshot: ReturnType<RitualSourceV2Ready["snapshot"]>,
        changed: boolean,
      ) {
        (adopted ? capture : pendingCapture)(snapshot, changed);
      },
      onValidated: vi.fn(),
      onStatus(value: string) {
        if (adopted) status(value);
      },
      onError: error,
    },
    onReady,
  };
  const panel = (
    visible: boolean,
    configuration: NonNullable<
      React.ComponentProps<typeof RitualSourceEditor>["v2"]
    > = v2,
    disabled = false,
  ) => (
    <React.StrictMode>
      <React.Activity mode={visible ? "visible" : "hidden"}>
        <RitualSourceEditor
          value={source}
          dialect="pug-v2"
          disabled={disabled}
          v2={configuration}
        />
      </React.Activity>
    </React.StrictMode>
  );
  const ui = render(panel(true));
  await act(async () => {});
  await waitFor(() => expect(ready?.sourceDestination).toBeDefined());
  const view = () =>
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!)!;
  return {
    source,
    model,
    externalDestination,
    v2,
    panel,
    ui,
    view,
    constructed,
    fences,
    createClient,
    onReady,
    capture,
    pendingCapture,
    status,
    error,
    ready: () => ready!,
    async prepare() {
      return ready!.sourceDestination!.prepare(
        model,
        new AbortController().signal,
      );
    },
    adopt() {
      adopted = true;
    },
    deactivate() {
      alive = false;
    },
  };
}
it("constructs every StrictMode candidate readonly and gates ordinary Ready methods until adoption", async () => {
  const f = await fixture();
  expect(f.constructed.length).toBeGreaterThanOrEqual(2);
  expect(
    f.constructed.every((entry) => entry.readOnly && !entry.editable),
  ).toBe(true);
  expect(f.view().dom.parentElement!.hidden).toBe(true);
  expect(f.view().dom.parentElement!.inert).toBe(true);
  expect(await f.ready().flush()).toEqual({ kind: "busy", reason: "inactive" });
  expect(
    await f.ready().visualHandoff!.prepare({
      signal: new AbortController().signal,
      current: () => true,
      prepare: vi.fn(),
    }),
  ).toEqual({ kind: "busy" });
  const proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  expect(f.capture).not.toHaveBeenCalled();
  expect(f.pendingCapture).not.toHaveBeenCalled();
  f.adopt();
  act(() => expect(proof.activate()).toBe(true));
  expect((await f.ready().flush()).kind).toBe("valid");
  expect(f.ready().snapshot().sourceBuffer).toContain("Words");
  proof.dispose();
  expect(proof.surface.current()).toBe(true);
  expect(f.error).not.toHaveBeenCalled();
});
it("requires a fresh proof after pending Activity reconstruction and old cleanup cannot retire it", async () => {
  const f = await fixture(),
    oldView = f.view(),
    old = await f.prepare();
  if (old.kind !== "prepared") throw Error("Missing old proof");
  f.ui.rerender(f.panel(false));
  expect(old.canActivate()).toBe(false);
  f.ui.rerender(f.panel(true));
  await act(async () => {});
  expect(f.view()).not.toBe(oldView);
  expect(f.view().state.readOnly).toBe(true);
  expect(f.view().dom.parentElement!.hidden).toBe(true);
  const next = await f.prepare();
  if (next.kind !== "prepared") throw Error("Missing next proof");
  old.dispose();
  expect(next.canActivate()).toBe(true);
  expect(f.capture).not.toHaveBeenCalled();
  f.adopt();
  act(() => expect(next.activate()).toBe(true));
});
it("keeps the active surface facade, exact state and Undo across Activity view replacement", async () => {
  const f = await fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  act(() => {
    expect(proof.activate()).toBe(true);
    f.view().dispatch({
      changes: { from: f.view().state.doc.length, insert: " typed" },
      selection: { anchor: f.view().state.doc.length + 6 },
    });
  });
  const old = f.view(),
    before = captureRitualSourceIdentitySnapshot(old.state),
    selection = old.state.selection;
  f.ui.rerender(f.panel(false));
  expect(proof.surface.current()).toBe(false);
  f.ui.rerender(f.panel(true));
  await act(async () => {});
  const live = f.view(),
    after = captureRitualSourceIdentitySnapshot(live.state);
  expect(live).not.toBe(old);
  expect(after.document).toBe(before.document);
  expect(after.ownership).toBe(before.ownership);
  expect(live.state.selection.eq(selection)).toBe(true);
  expect(live.state.readOnly).toBe(false);
  expect(live.dom.parentElement!.hidden || live.dom.parentElement!.inert).toBe(
    false,
  );
  expect(proof.surface.current()).toBe(true);
  expect(undoDepth(live.state)).toBeGreaterThan(0);
  act(() => expect(undo(live)).toBe(true));
  expect(live.state.doc.toString()).not.toContain("typed");
  act(() => expect(redo(live)).toBe(true));
  expect(proof.surface.recovery()!.source).toContain("typed");
});
it("constructs an active fresh recovery open when an actual forward fence prevents state retention", async () => {
  const f = await fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  act(() => expect(proof.activate()).toBe(true));
  const old = f.view(),
    snapshot = captureRitualSourceIdentitySnapshot(old.state);
  let locked = false;
  act(() => {
    locked = f.fences.some(
      (fence) =>
        !!fence.lock(old, snapshot, () => true, { matches: () => true }),
    );
  });
  expect(locked).toBe(true);
  expect(old.state.readOnly).toBe(true);
  f.ui.rerender(f.panel(false));
  const count = f.constructed.length;
  f.ui.rerender(f.panel(true));
  await act(async () => {});
  // A fresh state remount receives StrictMode's development effect replay.
  const revealed = f.constructed.slice(count);
  expect(revealed).toHaveLength(2);
  expect(new Set(revealed.map((entry) => entry.view)).size).toBe(2);
  expect(revealed.every((entry) => !entry.readOnly && entry.editable)).toBe(
    true,
  );
  expect(f.view().state.doc.toString()).toBe(snapshot.sourceBuffer);
  expect(
    captureRitualSourceIdentitySnapshot(f.view().state).sourceIdentities,
  ).toEqual(snapshot.sourceIdentities);
  expect(proof.surface.current()).toBe(true);
});
it.each([false, true])(
  "never recreates a terminal destination after Activity reveal (adopted=%s)",
  async (adopted) => {
    const f = await fixture(),
      proof = await f.prepare();
    if (proof.kind !== "prepared") throw Error("Missing proof");
    if (adopted) {
      f.adopt();
      act(() => expect(proof.activate()).toBe(true));
    }
    const old = f.view(),
      destroy = vi.spyOn(old, "destroy");
    act(() => proof.surface.dispose());
    expect(destroy).toHaveBeenCalledTimes(1);
    const clients = f.createClient.mock.calls.length;
    f.ui.rerender(f.panel(false));
    const readyCalls = f.onReady.mock.calls.length;
    f.ui.rerender(f.panel(true));
    await act(async () => {});
    expect(f.ui.container.querySelector(".cm-editor")).toBeNull();
    expect(f.createClient).toHaveBeenCalledTimes(clients);
    expect(f.onReady).toHaveBeenCalledTimes(readyCalls);
    expect(destroy).toHaveBeenCalledTimes(1);
  },
);
it("uses the same idempotent actual retirement for explicit close and React unmount, retaining final blur", async () => {
  const f = await fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  act(() => expect(proof.activate()).toBe(true));
  const view = f.view(),
    destroy = vi.spyOn(view, "destroy");
  view.contentDOM.tabIndex = 0;
  act(() => expect(proof.surface.focus()).toBe(true));
  const final = vi.fn(() =>
    view.dispatch({
      changes: { from: view.state.doc.length, insert: " final" },
    }),
  );
  view.contentDOM.addEventListener("blur", final, { once: true });
  act(() => proof.surface.dispose());
  expect(final).toHaveBeenCalledTimes(1);
  expect(f.capture.mock.lastCall![0].sourceBuffer).toContain("final");
  expect(proof.surface.recovery()!.source).toContain("final");
  f.ui.unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
});
it("replaces physical binding when the same component changes to and from a destination generation", async () => {
  const f = await fixture(),
    old = f.view(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  const ordinary = {
    ...f.v2,
    generation: "synthetic-ordinary",
    sourceDestination: undefined,
  };
  f.ui.rerender(f.panel(true, ordinary));
  await act(async () => {});
  expect(f.view()).not.toBe(old);
  expect(f.view().state.readOnly).toBe(false);
  expect(
    f.view().dom.parentElement!.hidden || f.view().dom.parentElement!.inert,
  ).toBe(false);
  const ordinaryView = f.view();
  f.ui.rerender(
    f.panel(true, { ...f.v2, generation: "synthetic-second-destination" }),
  );
  await act(async () => {});
  expect(f.view()).not.toBe(ordinaryView);
  expect(f.view().state.readOnly).toBe(true);
  expect(proof.canActivate()).toBe(false);
  const next = await f.prepare();
  expect(next.kind).toBe("prepared");
  proof.dispose();
  expect(f.ui.container.querySelector(".cm-editor")).not.toBeNull();
});
it("recovers final blur input while Activity is hidden, including disposal before reveal", async () => {
  const f = await fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  act(() => expect(proof.activate()).toBe(true));
  const view = f.view();
  view.contentDOM.tabIndex = 0;
  act(() => view.focus());
  const final = vi.fn(() =>
    view.dispatch({
      changes: { from: view.state.doc.length, insert: " hidden final" },
    }),
  );
  view.contentDOM.addEventListener("blur", final, { once: true });
  f.ui.rerender(f.panel(false));
  expect(final).toHaveBeenCalledTimes(1);
  expect(f.capture.mock.lastCall![0].sourceBuffer).toContain("hidden final");
  expect(proof.surface.recovery()!.source).toContain("hidden final");
  act(() => proof.surface.dispose());
  expect(proof.surface.recovery()!.source).toContain("hidden final");
});
it.each([false, true])(
  "does not revive a failed activation on Activity reveal (forward fence held=%s)",
  async (holdFence) => {
    const f = await fixture(),
      proof = await f.prepare();
    if (proof.kind !== "prepared") throw Error("Missing proof");
    const view = f.view(),
      dispatch = view.dispatch.bind(view),
      destroy = vi.spyOn(view, "destroy");
    let locked = false;
    vi.spyOn(view, "dispatch").mockImplementationOnce((...args) => {
      dispatch(...args);
      if (holdFence) {
        const snapshot = captureRitualSourceIdentitySnapshot(view.state);
        locked = f.fences.some(
          (fence) =>
            !!fence.lock(view, snapshot, () => true, { matches: () => true }),
        );
      }
      throw Error("Synthetic post-enable failure");
    });
    f.adopt();
    act(() => expect(proof.activate()).toBe(false));
    expect(locked).toBe(holdFence);
    expect(proof.surface.current()).toBe(false);
    expect(proof.surface.focus()).toBe(false);
    expect(await f.ready().flush()).toEqual({
      kind: "busy",
      reason: "inactive",
    });
    f.ui.rerender(f.panel(false));
    f.ui.rerender(f.panel(true));
    await act(async () => {});
    expect(f.ui.container.querySelector(".cm-editor")).toBeNull();
    act(() => proof.surface.dispose());
    expect(destroy).toHaveBeenCalledTimes(1);
  },
);
it("retains final immutable destruction state after input authority is revoked", async () => {
  const f = await fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  act(() => expect(proof.activate()).toBe(true));
  const view = f.view();
  view.contentDOM.tabIndex = 0;
  act(() => view.focus());
  const final = vi.fn(() =>
    view.dispatch({
      changes: { from: view.state.doc.length, insert: " unowned final" },
    }),
  );
  view.contentDOM.addEventListener("blur", final, { once: true });
  f.deactivate();
  const captures = f.capture.mock.calls.length;
  f.ui.rerender(f.panel(false));
  expect(final).toHaveBeenCalledTimes(1);
  expect(f.capture).toHaveBeenCalledTimes(captures);
  expect(proof.surface.recovery()!.source).toContain("unowned final");
  f.ui.rerender(f.panel(true));
  await act(async () => {});
  expect(f.ui.container.querySelector(".cm-editor")).toBeNull();
});
it("proves the real component disabled guard before returning an activatable preparation", async () => {
  const f = await fixture();
  f.ui.rerender(f.panel(true, f.v2, true));
  expect(await f.prepare()).toEqual({ kind: "busy" });
  expect(f.view().state.readOnly).toBe(true);
  f.ui.rerender(f.panel(true, f.v2, false));
  const next = await f.prepare();
  if (next.kind !== "prepared") throw Error("Missing proof");
  expect(next.canActivate()).toBe(true);
  f.adopt();
  act(() => expect(next.activate()).toBe(true));
});
it("keeps the externally owned controller and editing history through StrictMode and Activity", async () => {
  const f = await fixture(true),
    controller = f.externalDestination!,
    p = await f.prepare();
  expect(p.kind).toBe("prepared");
  if (p.kind !== "prepared") throw Error("Missing Source proof");
  expect(controller.phase).toBe("pending");
  f.adopt();
  expect(p.activate()).toBe(true);
  act(() =>
    f.view().dispatch({
      changes: {
        from: f.view().state.doc.length,
        insert: " retained external text",
      },
    }),
  );
  const old = f.view(),
    depth = undoDepth(old.state);
  f.ui.rerender(f.panel(false));
  await act(async () => {});
  f.ui.rerender(f.panel(true));
  await waitFor(() =>
    expect(f.ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  expect(f.view()).not.toBe(old);
  expect(f.view().state.doc.toString()).toContain("retained external text");
  expect(undoDepth(f.view().state)).toBe(depth);
  expect(controller.phase).toBe("active");
  expect(controller.surface.current()).toBe(true);
  expect(f.error).not.toHaveBeenCalled();
});
it("reports controller reuse by a new configuration before creating a new CM view", async () => {
  const f = await fixture(true),
    controller = f.externalDestination!,
    p = await f.prepare();
  if (p.kind !== "prepared") throw Error("Missing Source proof");
  f.adopt();
  expect(p.activate()).toBe(true);
  act(() =>
    f.view().dispatch({
      changes: {
        from: f.view().state.doc.length,
        insert: " kept original editing",
      },
    }),
  );
  const created = f.constructed.length;
  f.ui.rerender(
    f.panel(true, { ...f.v2, generation: "different-editing-owner" }),
  );
  await waitFor(() => expect(f.error).toHaveBeenCalled());
  expect(f.constructed).toHaveLength(created);
  expect(f.ui.container.querySelector(".cm-editor")).toBeNull();
  expect(controller.surface.recovery()?.source).toContain(
    "kept original editing",
  );
});
