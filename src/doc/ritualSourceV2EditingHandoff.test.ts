// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
} from "./ritualSourceV2Work";

const views: EditorView[] = [];
Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});
function fixture() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let current = true;
  const requests: {
    source: string;
    identities: Parameters<typeof processRitualSourceV2Work>[0]["identities"];
    resolve: (r: RitualSourceV2Result) => void;
  }[] = [];
  const client = {
    request: vi.fn(
      (source, identities) =>
        new Promise<RitualSourceV2Result>((resolve) =>
          requests.push({ source, identities, resolve }),
        ),
    ),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const options = {
    current: () => current,
    adopt: readRitualSourceV2Document,
    onSnapshot: vi.fn(),
    onValidated: vi.fn(),
    onStatus: vi.fn(),
    onError: vi.fn(),
    createClient: () => client,
  };
  const editing = createRitualSourceV2Editing(options, {
    source: "//- magickli-ritual-pug 2\r\nnote Words",
    identities: [],
  });
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: editing.recovery().source,
      extensions: editing.extension,
    }),
  });
  views.push(view);
  return {
    view,
    editing,
    client,
    options,
    requests,
    deactivate() {
      current = false;
    },
    reply() {
      const index = requests.length - 1,
        r = requests[index];
      r.resolve(
        structuredClone(
          processRitualSourceV2Work({
            id: index + 1,
            source: r.source,
            identities: r.identities,
          }),
        ),
      );
    },
    destroy() {
      views.splice(views.indexOf(view), 1);
      view.destroy();
    },
  };
}
async function advanceBackgroundRefresh() {
  // The real session queues the initial refresh in a microtask and debounces
  // validation by 200ms. Both negative and positive controls use this clock.
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(250);
}
it("requests the unheld initial refresh after the same debounce window", async () => {
  const f = fixture();
  await advanceBackgroundRefresh();
  expect(f.client.request).toHaveBeenCalledTimes(1);
  expect(f.requests[0].source).toContain("Words");
});
it("requests real unheld edits after the same debounce window", async () => {
  const f = fixture();
  await advanceBackgroundRefresh();
  expect(f.client.request).toHaveBeenCalledTimes(1);
  f.reply();
  await advanceBackgroundRefresh();
  expect(f.client.request).toHaveBeenCalledTimes(1);
  f.view.dispatch({
    changes: { from: f.view.state.doc.length, insert: " more" },
  });
  await advanceBackgroundRefresh();
  expect(f.client.request).toHaveBeenCalledTimes(2);
  expect(f.requests[1].source).toContain("Words more");
});
it("holds the initial queued refresh and returns checked projection data without a live metadata echo", async () => {
  const f = fixture(),
    hold = f.editing.holdProjection(f.view);
  expect(hold).not.toBeNull();
  await advanceBackgroundRefresh();
  expect(f.client.request).not.toHaveBeenCalled();
  const doc = f.view.state.doc,
    checking = hold!.check();
  expect(f.client.request).toHaveBeenCalledTimes(1);
  f.reply();
  expect((await checking).kind).toBe("prepared");
  expect(f.view.state.doc).toBe(doc);
  expect(f.options.onValidated).not.toHaveBeenCalled();
  expect(f.editing.recovery().identities).toEqual([]);
  expect(f.editing.recovery().source).toContain("\r\n");
  hold!.release();
});
it("keeps real source edits owned while automatic projection is held", async () => {
  const f = fixture(),
    hold = f.editing.holdProjection(f.view)!;
  await advanceBackgroundRefresh();
  f.view.dispatch({
    changes: { from: f.view.state.doc.length, insert: " more" },
  });
  expect(f.options.onSnapshot).toHaveBeenLastCalledWith(
    expect.objectContaining({
      sourceBuffer: expect.stringContaining("Words more"),
    }),
    true,
  );
  expect(f.editing.recovery().source).toContain("Words more");
  await advanceBackgroundRefresh();
  expect(f.client.request).not.toHaveBeenCalled();
  const checked = hold.check();
  f.reply();
  expect((await checked).kind).toBe("prepared");
  expect(f.options.onValidated).not.toHaveBeenCalled();
  hold.release();
});
it("refuses an inactive generation before creating a worker request", async () => {
  const f = fixture();
  f.deactivate();
  expect(f.editing.holdProjection(f.view)).toBeNull();
  await advanceBackgroundRefresh();
  expect(f.client.request).not.toHaveBeenCalled();
});
it("does not lend another plugin generation the old editing projection hold", async () => {
  const f = fixture();
  const other = createRitualSourceV2Editing(f.options);
  f.view.setState(
    EditorState.create({
      doc: "//- magickli-ritual-pug 2\nnote Other",
      extensions: other.extension,
    }),
  );
  expect(f.editing.holdProjection(f.view)).toBeNull();
  const hold = other.holdProjection(f.view);
  expect(hold).not.toBeNull();
  hold!.release();
});
it("refuses a delayed held result after physical destruction without calling the stale host", async () => {
  const f = fixture(),
    hold = f.editing.holdProjection(f.view)!;
  const checked = hold.check();
  f.destroy();
  f.reply();
  expect((await checked).kind).toBe("busy");
  expect(f.options.onValidated).not.toHaveBeenCalled();
  hold.release();
});

it("does not let the queued initial refresh abort an already-running held check", async () => {
  const f = fixture(),
    hold = f.editing.holdProjection(f.view)!;
  let resolve!: (value: RitualSourceV2Result) => void,
    reject!: (error: unknown) => void;
  f.client.request.mockImplementationOnce(
    () =>
      new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      }),
  );
  f.client.invalidate.mockImplementation(() =>
    reject(new DOMException("Synthetic superseded request", "AbortError")),
  );
  const checking = hold.check();
  await Promise.resolve();
  const input = f.client.request.mock.calls[0];
  resolve(
    structuredClone(
      processRitualSourceV2Work({
        id: 1,
        source: input[0],
        identities: input[1],
      }),
    ),
  );
  expect((await checking).kind).toBe("prepared");
});
