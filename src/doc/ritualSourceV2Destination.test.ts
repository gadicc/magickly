// @vitest-environment jsdom
import { undo, undoDepth } from "@codemirror/commands";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityRevision,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import { createRitualSourceV2Destination } from "./ritualSourceV2Destination";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
} from "./ritualSourceV2Work";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
function expected(source: string) {
  const work = processRitualSourceV2Work({ id: 1, source, identities: [] });
  if (!work.ok) throw Error("Synthetic model missing");
  return readRitualSourceV2Document(work.projection.documentJson)!;
}
function fixture(extra: Extension = []) {
  const source = "//- magickli-ritual-pug 2\r\nnote#Person0000000001 Words";
  let alive = true,
    adopted = false,
    disposed = false;
  const options = {
    current: () => alive,
    adopt: readRitualSourceV2Document,
    onSnapshot: vi.fn(),
    onValidated: vi.fn(),
    onStatus: vi.fn(),
    onError: vi.fn(),
    createClient: () => client,
  };
  const client = {
    request: vi.fn<
      (
        source: string,
        identities: Parameters<
          typeof processRitualSourceV2Work
        >[0]["identities"],
      ) => Promise<RitualSourceV2Result>
    >(async (source, identities) =>
      structuredClone(processRitualSourceV2Work({ id: 1, source, identities })),
    ),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const destination = createRitualSourceV2Destination({
    current: () => alive,
    sourceCurrent: () => alive && adopted,
  });
  const editing = createRitualSourceV2Editing(options, {
    source,
    identities: [],
  });
  const mount = document.createElement("div");
  document.body.append(mount);
  expect(destination.prepareMount(mount)).toBe(true);
  const extensions = [editing.extension, destination.extension, extra];
  const view = new EditorView({
    parent: mount,
    state: EditorState.create({ doc: source, extensions }),
  });
  const retire = vi.fn(() => {
    if (disposed) return;
    disposed = true;
    view.destroy();
  });
  const activated = vi.fn(),
    deactivated = vi.fn();
  const unbind = destination.bind({
    view,
    editing,
    mount,
    retire,
    activated,
    deactivated,
  });
  cleanup.push(() => {
    try {
      destination.surface.dispose();
    } finally {
      if (!disposed) retire();
    }
  });
  return {
    source,
    model: expected(source),
    view,
    editing,
    destination,
    mount,
    extensions,
    options,
    client,
    retire,
    activated,
    deactivated,
    unbind,
    inactive() {
      alive = false;
    },
    adopt() {
      adopted = true;
    },
    prepare(signal = new AbortController().signal) {
      return destination.prepare(expected(source), signal);
    },
  };
}
it("proves the actual readonly view, seeds without Undo, and enables only after capture adoption", async () => {
  const f = fixture();
  expect(f.view.state.readOnly).toBe(true);
  expect(f.view.state.facet(EditorView.editable)).toBe(false);
  expect(f.mount.hidden && f.mount.inert).toBe(true);
  const depth = undoDepth(f.view.state);
  const proof = await f.prepare();
  expect(proof.kind).toBe("prepared");
  if (proof.kind !== "prepared") throw Error("Missing proof");
  expect(proof.recovery.source).toBe(f.source);
  expect(proof.recovery.identities.length).toBeGreaterThan(0);
  const ownership = ritualSourceIdentityRevision(f.view.state);
  expect(undoDepth(f.view.state)).toBe(depth);
  expect(undo(f.view)).toBe(false);
  expect(ritualSourceIdentityRevision(f.view.state)).toBe(ownership);
  expect(f.options.onValidated).not.toHaveBeenCalled();
  expect(f.options.onSnapshot).not.toHaveBeenCalled();
  expect(proof.canActivate()).toBe(true);
  expect(proof.activate()).toBe(false);
  f.adopt();
  expect(proof.activate()).toBe(true);
  expect(f.activated).toHaveBeenCalledTimes(1);
  expect(f.destination.phase).toBe("active");
  expect(f.view.state.readOnly).toBe(false);
  expect(f.view.state.facet(EditorView.editable)).toBe(true);
  expect(f.mount.hidden || f.mount.inert).toBe(false);
  expect(proof.activate()).toBe(false);
  proof.dispose();
  expect(f.retire).not.toHaveBeenCalled();
  f.view.dispatch({
    changes: { from: f.view.state.doc.length, insert: " later" },
  });
  expect(proof.surface.recovery()!.source).toContain("later");
  proof.surface.dispose();
  proof.surface.dispose();
  expect(f.retire).toHaveBeenCalledTimes(1);
});
it("releases a refused proof so another check on the same view can succeed", async () => {
  const f = fixture();
  expect(
    await f.destination.prepare(
      expected(f.source.replace("Words", "Other")),
      new AbortController().signal,
    ),
  ).toEqual({ kind: "invalid" });
  expect((await f.prepare()).kind).toBe("prepared");
});
it.each([
  "edit",
  "hints",
  "selection",
  "native",
  "state",
  "inactive",
  "abort",
  "unbind",
] as const)("refuses preparation changed during await: %s", async (change) => {
  const f = fixture(),
    abort = new AbortController();
  let reply!: (result: RitualSourceV2Result) => void;
  f.client.request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        reply = resolve;
      }),
  );
  const preparing = f.prepare(abort.signal);
  const input = f.client.request.mock.calls[0];
  expect(input).toBeDefined();
  if (change === "edit")
    f.view.dispatch({
      changes: { from: f.view.state.doc.length, insert: " newer" },
    });
  if (change === "hints")
    f.view.dispatch({
      effects: seedRitualSourceIdentities(
        [{ at: 0, id: "Person0000000002" }],
        f.view.state.doc.length,
      ),
    });
  if (change === "selection") f.view.dispatch({ selection: { anchor: 5 } });
  if (change === "native")
    f.view.contentDOM.dispatchEvent(
      new Event("beforeinput", { bubbles: true }),
    );
  if (change === "state")
    f.view.setState(
      EditorState.create({ doc: f.source, extensions: f.extensions }),
    );
  if (change === "inactive") f.inactive();
  if (change === "abort") abort.abort();
  if (change === "unbind") f.unbind();
  reply(
    structuredClone(
      processRitualSourceV2Work({
        id: 1,
        source: input[0],
        identities: input[1],
      }),
    ),
  );
  expect((await preparing).kind).toBe("busy");
  expect(f.view.state.readOnly).toBe(true);
  expect(f.mount.hidden && f.mount.inert).toBe(true);
  expect(f.options.onValidated).not.toHaveBeenCalled();
});
it("aborts the hold synchronously and an old prepared cleanup cannot retire a new lease", async () => {
  const f = fixture(),
    abort = new AbortController();
  const old = await f.prepare(abort.signal);
  if (old.kind !== "prepared") throw Error("Missing old proof");
  abort.abort();
  const next = await f.prepare();
  if (next.kind !== "prepared") throw Error("Missing next proof");
  old.dispose();
  expect(next.canActivate()).toBe(true);
  expect(f.retire).not.toHaveBeenCalled();
  next.dispose();
  expect(f.retire).not.toHaveBeenCalled();
  expect((await f.prepare()).kind).toBe("prepared");
  next.surface.dispose();
  expect(f.retire).toHaveBeenCalledTimes(1);
});
it("refuses independent read-only guards before handing a candidate to the leaving editor", async () => {
  const guard = new Compartment();
  const f = fixture(
    guard.of([EditorState.readOnly.of(true), EditorView.editable.of(false)]),
  );
  expect(await f.prepare()).toEqual({ kind: "busy" });
  expect(f.view.state.readOnly).toBe(true);
  expect(f.mount.hidden).toBe(true);
  f.view.dispatch({ effects: guard.reconfigure([]) });
  const proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  expect(proof.activate()).toBe(true);
});
it("freezes and retains recovery if an actual enablement dispatch throws after applying", async () => {
  const f = fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  const dispatch = f.view.dispatch.bind(f.view);
  vi.spyOn(f.view, "dispatch").mockImplementationOnce((...args) => {
    dispatch(...args);
    throw Error("Synthetic post-apply failure");
  });
  f.adopt();
  expect(proof.activate()).toBe(false);
  expect(f.view.state.readOnly).toBe(true);
  expect(f.deactivated).toHaveBeenCalledTimes(1);
  expect(f.destination.phase).toBe("failed");
  expect(proof.surface.recovery()!.source).toBe(f.source);
  expect(f.mount.hidden).toBe(true);
  proof.dispose();
  expect(f.retire).not.toHaveBeenCalled();
  proof.surface.dispose();
  expect(f.retire).toHaveBeenCalledTimes(1);
});
it("retains a synchronous post-enable CM edit instead of rolling back to the prepared text", async () => {
  const f = fixture();
  const proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  const dispatch = f.view.dispatch.bind(f.view);
  let inserted = false;
  vi.spyOn(f.view, "dispatch").mockImplementation((...args) => {
    dispatch(...args);
    if (!inserted && !f.view.state.readOnly) {
      inserted = true;
      expect(f.destination.phase).toBe("active");
      expect(f.destination.surface.current()).toBe(true);
      dispatch({
        changes: { from: f.view.state.doc.length, insert: " first" },
      });
    }
  });
  f.adopt();
  expect(proof.activate()).toBe(false);
  expect(inserted).toBe(true);
  expect(f.view.state.readOnly).toBe(true);
  expect(proof.surface.recovery()!.source).toContain("first");
  expect(f.options.onSnapshot.mock.lastCall![0].sourceBuffer).toContain(
    "first",
  );
  // This is an actual synchronous CM transaction, not native platform evidence.
  expect(
    captureRitualSourceIdentitySnapshot(f.view.state).sourceBuffer,
  ).toContain("first");
});
it("recovers actual input even after its capture scope becomes non-current", async () => {
  const f = fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.adopt();
  expect(proof.activate()).toBe(true);
  f.inactive();
  const captures = f.options.onSnapshot.mock.calls.length;
  f.view.dispatch({
    changes: { from: f.view.state.doc.length, insert: " latest" },
  });
  expect(f.options.onSnapshot).toHaveBeenCalledTimes(captures);
  expect(proof.surface.current()).toBe(false);
  expect(proof.surface.recovery()!.source).toContain("latest");
});

it("releases a stale preparation without terminating the candidate, then proves the current state", async () => {
  const f = fixture(),
    old = await f.prepare();
  if (old.kind !== "prepared") throw Error("Missing proof");
  f.view.dispatch({ selection: { anchor: 3 } });
  expect(old.canActivate()).toBe(false);
  old.dispose();
  expect(f.destination.phase).toBe("pending");
  const next = await f.prepare();
  if (next.kind !== "prepared") throw Error("Missing renewed proof");
  old.dispose();
  expect(next.canActivate()).toBe(true);
  expect(f.retire).not.toHaveBeenCalled();
});
it("keeps terminal ownership when an activation callback synchronously closes the view", async () => {
  const f = fixture(),
    proof = await f.prepare();
  if (proof.kind !== "prepared") throw Error("Missing proof");
  f.activated.mockImplementationOnce(() => proof.surface.dispose());
  const dispatch = vi.spyOn(f.view, "dispatch");
  f.adopt();
  expect(proof.activate()).toBe(false);
  expect(f.destination.phase).toBe("terminal");
  expect(f.retire).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(f.deactivated).not.toHaveBeenCalled();
  expect(proof.surface.current()).toBe(false);
});
