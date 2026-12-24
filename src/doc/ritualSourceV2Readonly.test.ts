// @vitest-environment jsdom
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import { captureRitualSourceIdentitySnapshot } from "./ritualSourceIdentities";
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
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
function fixture() {
  const source = "//- magickli-ritual-pug 2\r\nnote Words";
  let current = true;
  const options = {
    current: () => current,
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
  const editing = createRitualSourceV2Editing(options, {
    source,
    identities: [],
  });
  const gate = new Compartment();
  const parent = document.createElement("div");
  document.body.append(parent);
  const readonly = (value: boolean) => [
    EditorState.readOnly.of(value),
    EditorView.editable.of(!value),
  ];
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: source,
      extensions: [editing.extension, gate.of(readonly(true))],
    }),
  });
  views.push(view);
  return {
    source,
    view,
    editing,
    options,
    client,
    inactive() {
      current = false;
    },
    editable() {
      view.dispatch({ effects: gate.reconfigure(readonly(false)) });
    },
  };
}
it("checks readonly source as data without dispatching identities, publishing or enabling input", async () => {
  const f = fixture(),
    original = f.view.state;
  const hold = f.editing.holdReadonlyProjection(f.view)!;
  expect(hold).not.toBeNull();
  const checked = await hold.check();
  expect(checked.kind).toBe("prepared");
  if (checked.kind !== "prepared") throw Error("Synthetic proof missing");
  expect(checked.value.observed.document).toBe(f.view.state.doc);
  expect(checked.value.document.nodes.length).toBe(1);
  expect(checked.value.projection.sourceIdentities.length).toBeGreaterThan(0);
  expect(f.view.state).toBe(original);
  expect(
    captureRitualSourceIdentitySnapshot(f.view.state).sourceIdentities,
  ).toEqual([]);
  expect(f.editing.recovery()).toEqual({ source: f.source, identities: [] });
  expect(f.options.onSnapshot).not.toHaveBeenCalled();
  expect(f.options.onValidated).not.toHaveBeenCalled();
  expect(await f.editing.flush(f.view)).toEqual({
    kind: "busy",
    reason: "inactive",
  });
  hold.release();
  expect(await f.editing.flush(f.view)).toEqual({
    kind: "busy",
    reason: "read-only",
  });
  expect(f.view.state.readOnly).toBe(true);
  expect(f.view.state.facet(EditorView.editable)).toBe(false);
});
it("keeps ordinary handoff readonly refusal and only allows the explicit staging hold", async () => {
  const f = fixture(),
    ordinary = f.editing.holdProjection(f.view)!;
  expect(await ordinary.check()).toEqual({ kind: "busy", reason: "read-only" });
  expect(f.editing.holdReadonlyProjection(f.view)).toBeNull();
  ordinary.release();
  const readonly = f.editing.holdReadonlyProjection(f.view)!;
  expect((await readonly.check()).kind).toBe("prepared");
  readonly.release();
  f.editable();
  expect(f.editing.holdReadonlyProjection(f.view)).toBeNull();
  expect((await f.editing.flush(f.view)).kind).toBe("valid");
});
it.each(["edit", "enable", "inactive", "release", "destroy"] as const)(
  "refuses a stale readonly worker reply after %s",
  async (change) => {
    const f = fixture();
    let reply!: (value: RitualSourceV2Result) => void;
    f.client.request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        }),
    );
    const hold = f.editing.holdReadonlyProjection(f.view)!,
      checking = hold.check();
    const input = f.client.request.mock.calls[0];
    if (change === "edit")
      f.view.dispatch({
        changes: { from: f.view.state.doc.length, insert: " updated" },
      });
    if (change === "enable") f.editable();
    if (change === "inactive") f.inactive();
    if (change === "release") hold.release();
    if (change === "destroy") {
      f.view.destroy();
      views.splice(views.indexOf(f.view), 1);
    }
    reply(
      structuredClone(
        processRitualSourceV2Work({
          id: 1,
          source: input[0],
          identities: input[1],
        }),
      ),
    );
    expect((await checking).kind).toBe("busy");
    expect(f.options.onValidated).not.toHaveBeenCalled();
    if (change === "edit") {
      expect(f.options.onSnapshot.mock.lastCall![0].sourceBuffer).toContain(
        "updated",
      );
      expect(f.editing.recovery().source).toContain("updated");
    }
  },
);
it("keeps invalid and unavailable checks readonly without synthesizing Save authority", async () => {
  const f = fixture();
  f.client.request.mockResolvedValueOnce({ id: 1, ok: false });
  const hold = f.editing.holdReadonlyProjection(f.view)!;
  expect(await hold.check()).toEqual({ kind: "invalid" });
  f.client.request.mockRejectedValueOnce(Error("Synthetic worker failure"));
  expect(await hold.check()).toEqual({ kind: "unavailable" });
  expect(f.client.dispose).toHaveBeenCalledTimes(1);
  expect(f.view.state.readOnly).toBe(true);
  expect(f.options.onValidated).not.toHaveBeenCalled();
});
it("an old readonly release cannot revoke its successor or resume automatic projection", async () => {
  const f = fixture(),
    old = f.editing.holdReadonlyProjection(f.view)!;
  old.release();
  const next = f.editing.holdReadonlyProjection(f.view)!;
  old.release();
  expect(f.editing.holdProjection(f.view)).toBeNull();
  expect((await next.check()).kind).toBe("prepared");
  expect(f.options.onValidated).not.toHaveBeenCalled();
});

it("a refused Save flush cannot abort the readonly holder's in-flight request", async () => {
  const f = fixture(),
    hold = f.editing.holdReadonlyProjection(f.view)!;
  let reply!: (value: RitualSourceV2Result) => void,
    reject!: (error: unknown) => void;
  f.client.request.mockImplementationOnce(
    () =>
      new Promise((yes, no) => {
        reply = yes;
        reject = no;
      }),
  );
  f.client.invalidate.mockImplementation(() =>
    reject(new DOMException("Synthetic superseded request", "AbortError")),
  );
  const checking = hold.check();
  expect(await f.editing.flush(f.view)).toEqual({
    kind: "busy",
    reason: "inactive",
  });
  const input = f.client.request.mock.calls[0];
  reply(
    structuredClone(
      processRitualSourceV2Work({
        id: 1,
        source: input[0],
        identities: input[1],
      }),
    ),
  );
  expect((await checking).kind).toBe("prepared");
  expect(f.options.onValidated).not.toHaveBeenCalled();
});

it("releases a readonly hold even after promotion so ordinary Source validation can resume", async () => {
  const f = fixture(),
    hold = f.editing.holdReadonlyProjection(f.view)!;
  expect((await hold.check()).kind).toBe("prepared");
  f.editable();
  expect(await hold.check()).toEqual({ kind: "busy", reason: "superseded" });
  hold.release();
  expect((await f.editing.flush(f.view)).kind).toBe("valid");
  expect(f.options.onValidated).toHaveBeenCalledTimes(1);
});
