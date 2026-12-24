// @vitest-environment jsdom
import { undoDepth } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import type {
  RitualEditorReverseScopeV2,
  RitualEditorReverseSeedV2,
} from "./ritualEditorHostV2ReverseTransfer";
import { prepareRitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";
import { printRitualPugV2 } from "./ritualPugV2";
import type { RitualSourceV2Destination } from "./ritualSourceV2Destination";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { prepareRitualVisualV2SourceTransfer } from "./ritualVisualV2SourceTransfer";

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
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) close();
  document.body.replaceChildren();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture(
  input = "//- magickli-ritual-pug 2\nnote#Person0000000001 Synthetic words\n",
) {
  const parsed = processRitualSourceV2Work({
    id: 1,
    source: input,
    identities: [],
  });
  if (!parsed.ok) throw Error("Expected synthetic document");
  const model = readRitualSourceV2Document(parsed.projection.documentJson)!;
  const element = document.createElement("div");
  document.body.append(element);
  let active = true,
    adopted = false;
  const capture = vi.fn(() => true);
  const visual = prepareRitualEditorVisualSurfaceV2(
    { kind: "source", document: model },
    { element, label: "Synthetic Visual", current: () => active, capture },
  )!;
  expect(visual.activate()).toBe(true);
  cleanup.push(visual.dispose);
  const controller = new AbortController();
  const client = {
    request: vi.fn(
      async (
        source: string,
        identities: Parameters<
          typeof processRitualSourceV2Work
        >[0]["identities"],
      ) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
    ),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const seed: RitualEditorReverseSeedV2 = {
    document: model,
    source: printRitualPugV2(model),
    current: () => active && !controller.signal.aborted,
    sourceCurrent: () => active && adopted,
    lease: {
      generation: 1,
      retainPhysical: vi.fn(() => true),
      current: () => active,
      capture: vi.fn(() => true),
      validated: vi.fn(() => true),
      status: vi.fn(() => true),
      createParser: () => client,
    },
  };
  const scope: RitualEditorReverseScopeV2 = {
    signal: controller.signal,
    current: () => active && !controller.signal.aborted,
    prepareSource: vi.fn(async () => seed),
  };
  let destination: RitualSourceV2Destination | null = null,
    view: EditorView | null = null;
  const activated = vi.fn(),
    deactivated = vi.fn(),
    retired = vi.fn();
  const onSnapshot = vi.fn();
  const mountDestination = vi.fn(
    async (
      owned: RitualSourceV2Destination,
      received: RitualEditorReverseSeedV2,
    ) => {
      destination = owned;
      const mount = document.createElement("div");
      document.body.append(mount);
      if (!owned.prepareMount(mount)) return false;
      const editing = createRitualSourceV2Editing(
        {
          current: received.current,
          adopt: readRitualSourceV2Document,
          onSnapshot,
          onValidated: vi.fn(),
          onStatus: vi.fn(),
          onError: vi.fn(),
          createClient: received.lease.createParser,
        },
        { source: received.source, identities: [] },
      );
      view = new EditorView({
        parent: mount,
        state: EditorState.create({
          doc: received.source,
          extensions: [editing.extension, owned.extension],
        }),
      });
      const physical = view;
      let destroyed = false;
      const close = () => {
        if (destroyed) return;
        destroyed = true;
        retired();
        physical.destroy();
      };
      cleanup.push(() => {
        try {
          owned.surface.dispose();
        } finally {
          close();
        }
      });
      owned.bind({
        view: physical,
        editing,
        mount,
        retire: close,
        activated,
        deactivated,
      });
      return true;
    },
  );
  const prepare = () =>
    prepareRitualVisualV2SourceTransfer({ visual, scope, mountDestination });
  return {
    visual,
    seed,
    scope,
    controller,
    client,
    capture,
    activated,
    deactivated,
    retired,
    onSnapshot,
    mountDestination,
    prepare,
    get destination() {
      return destination!;
    },
    get view() {
      return view!;
    },
    adopt: () => {
      adopted = true;
    },
    lose: () => {
      active = false;
    },
    retire: vi.fn(() => {
      visual.dispose();
      return true;
    }),
    closed: vi.fn(() => {
      adopted = true;
      return true;
    }),
  };
}
async function prepared(f: ReturnType<typeof fixture>) {
  const p = await f.prepare();
  expect(p.kind).toBe("prepared");
  if (p.kind !== "prepared") throw Error("Missing preparation");
  return p;
}
it("promotes the same readonly CM only after actual PM closure and Core adoption", async () => {
  const f = fixture(),
    p = await prepared(f),
    view = f.view;
  expect(view.state.readOnly).toBe(true);
  expect(view.state.facet(EditorView.editable)).toBe(false);
  const depth = undoDepth(view.state);
  expect(p.canActivate()).toBe(true);
  f.closed.mockImplementation(() => {
    expect(f.visual.target.editor.isDestroyed).toBe(true);
    expect(p.canActivate()).toBe(true);
    expect(view.state.readOnly).toBe(true);
    f.adopt();
    return true;
  });
  expect(p.finish(f.retire, f.closed)).toBe("enabled");
  expect(f.view).toBe(view);
  expect(f.capture.mock.invocationCallOrder.at(-1)).toBeLessThan(
    f.retire.mock.invocationCallOrder[0],
  );
  expect(f.closed.mock.invocationCallOrder[0]).toBeLessThan(
    f.activated.mock.invocationCallOrder[0],
  );
  expect(f.activated).toHaveBeenCalledOnce();
  expect(view.dom.parentElement!.hidden).toBe(false);
  expect(view.dom.parentElement!.inert).toBe(false);
  expect(view.state.readOnly).toBe(false);
  expect(undoDepth(view.state)).toBe(depth);
  expect(f.closed).toHaveBeenCalledOnce();
  expect(f.closed.mock.calls[0]).toEqual([f.visual.target.recovery()]);
  expect(p.visualRecovery()).toEqual(f.visual.target.recovery());
  p.dispose();
  expect(f.retired).not.toHaveBeenCalled();
  expect(p.finish(f.retire, f.closed)).toBe("unproven");
  p.surface.dispose();
  expect(f.retired).toHaveBeenCalledOnce();
});
it("disposes an unused proof without closing a Core-owned physical candidate", async () => {
  const f = fixture(),
    p = await prepared(f);
  p.dispose();
  p.dispose();
  expect(p.finish(f.retire, f.closed)).toBe("retained");
  expect(f.retire).not.toHaveBeenCalled();
  expect(f.retired).not.toHaveBeenCalled();
  p.surface.dispose();
  expect(f.retired).toHaveBeenCalledOnce();
});
it.each(["selection", "input", "state"] as const)(
  "retains live PM when its %s changes after preparation",
  async (kind) => {
    const f = fixture(),
      p = await prepared(f),
      view = f.visual.target.editor.view;
    if (kind === "selection")
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)),
      );
    else if (kind === "input")
      view.dom.dispatchEvent(new InputEvent("beforeinput", { bubbles: true }));
    else
      view.updateState(view.state.reconfigure({ plugins: view.state.plugins }));
    expect(p.finish(f.retire, f.closed)).toBe("retained");
    expect(f.retire).not.toHaveBeenCalled();
    expect(f.visual.target.editor.isEditable).toBe(true);
  },
);
it("refuses a PM change while Core prints, before allocating Source", async () => {
  const f = fixture(),
    waiting = deferred<RitualEditorReverseSeedV2 | null>();
  f.scope.prepareSource = vi.fn(() => waiting.promise);
  const result = f.prepare();
  await vi.waitFor(() => expect(f.scope.prepareSource).toHaveBeenCalled());
  f.visual.target.editor.commands.insertContent(" newer");
  waiting.resolve(f.seed);
  expect(await result).toEqual({ kind: "busy" });
  expect(f.mountDestination).not.toHaveBeenCalled();
});
it("retains the original Core stamp when a title or scope changes before retirement", async () => {
  const f = fixture(),
    p = await prepared(f);
  f.lose();
  expect(p.finish(f.retire, f.closed)).toBe("retained");
  expect(f.retire).not.toHaveBeenCalled();
});
it("refuses a changed actual CM selection without destroying Visual", async () => {
  const f = fixture(),
    p = await prepared(f);
  f.view.dispatch({ selection: { anchor: 1 } });
  expect(p.finish(f.retire, f.closed)).toBe("retained");
  expect(f.retire).not.toHaveBeenCalled();
});
it("releases a live PM fence when Core declines destructive entry", async () => {
  const f = fixture(),
    p = await prepared(f);
  expect(p.finish(() => false, f.closed)).toBe("retained");
  expect(f.visual.target.editor.isEditable).toBe(true);
  expect(f.closed).not.toHaveBeenCalled();
  f.visual.dispose();
  expect(f.visual.target.recovery()).not.toBeNull();
  expect(p.visualRecovery()).toBeNull();
});
it("refuses a Source change caused by refreshing the PM fence and releases that fence", async () => {
  const f = fixture();
  let armed = false;
  f.visual.target.editor.registerPlugin(
    new Plugin({
      view: () => ({
        update() {
          if (armed) {
            armed = false;
            f.view.dispatch({ selection: { anchor: 1 } });
          }
        },
      }),
    }),
  );
  const p = await prepared(f);
  armed = true;
  expect(p.finish(f.retire, f.closed)).toBe("retained");
  expect(f.visual.target.editor.isEditable).toBe(true);
  expect(f.retire).not.toHaveBeenCalled();
});
it("never claims closure from a retire callback that leaves actual PM alive", async () => {
  const f = fixture(),
    p = await prepared(f);
  expect(p.finish(() => true, f.closed)).toBe("unproven");
  expect(f.closed).not.toHaveBeenCalled();
  expect(f.view.state.readOnly).toBe(true);
  expect(f.visual.target.editor.view.editable).toBe(false);
});
it("never releases a possibly retired PM fence after destructive entry throws", async () => {
  const f = fixture(),
    p = await prepared(f);
  const release = vi.fn<() => boolean>(),
    lock = f.visual.lockDeparture.bind(f.visual);
  vi.spyOn(f.visual, "lockDeparture").mockImplementation((...args) => {
    const held = lock(...args);
    if (!held) return null;
    release.mockImplementation(held.release);
    return { release };
  });
  expect(
    p.finish(() => {
      f.visual.dispose();
      throw Error("Synthetic retirement fault");
    }, f.closed),
  ).toBe("unproven");
  expect(f.closed).not.toHaveBeenCalled();
  expect(f.view.state.readOnly).toBe(true);
  expect(f.visual.target.editor.isDestroyed).toBe(true);
  expect(release).not.toHaveBeenCalled();
});
it("passes final actual teardown data to Core and refuses Source on mismatch", async () => {
  const f = fixture();
  let once = false;
  f.visual.target.editor.registerPlugin(
    new Plugin({
      view: (view) => ({
        destroy() {
          if (once) return;
          once = true;
          view.updateState(
            view.state.apply(view.state.tr.insertText(" final", 2)),
          );
        },
      }),
    }),
  );
  const p = await prepared(f);
  const before = f.visual.inspect().rawJson;
  const closed = vi.fn((raw) => {
    expect(raw?.rawJson).not.toBe(before);
    expect(raw?.rawJson).toContain("final");
    return false;
  });
  expect(p.finish(f.retire, closed)).toBe("unproven");
  expect(closed).toHaveBeenCalledOnce();
  expect(f.activated).not.toHaveBeenCalled();
});
it("passes an unavailable final Main capture to Core without a stale fallback", async () => {
  const f = fixture(),
    p = await prepared(f);
  vi.spyOn(f.visual.target, "recovery").mockImplementation(() => {
    throw Error("Synthetic raw fault");
  });
  const closed = vi.fn(() => false);
  expect(p.finish(f.retire, closed)).toBe("unproven");
  expect(closed).toHaveBeenCalledWith(null);
  expect(p.visualRecovery()).toBeNull();
});
it("preserves newer Source input when the first activation fails", async () => {
  const f = fixture(),
    p = await prepared(f);
  f.activated.mockImplementation(() => {
    f.view.dispatch({
      changes: { from: f.view.state.doc.length, insert: " first input" },
    });
  });
  expect(p.finish(f.retire, f.closed)).toBe("enable-failed");
  expect(p.surface.recovery()?.source).toContain("first input");
  expect(f.destination.phase).toBe("failed");
  expect(f.view.state.readOnly).toBe(true);
  expect(f.deactivated).toHaveBeenCalledOnce();
  expect(p.visualRecovery()).not.toBeNull();
  expect(f.closed).toHaveBeenCalledExactlyOnceWith(p.visualRecovery());
});
it.each(["false", "throw", "invalid"] as const)(
  "owns pending Source cleanup on mount/prepare %s",
  async (mode) => {
    const f = fixture(),
      mount = f.mountDestination.getMockImplementation()!;
    f.mountDestination.mockImplementation(async (d, s) => {
      await mount(d, s);
      if (mode === "throw") throw Error("Synthetic mount fault");
      if (mode === "invalid") {
        f.view.dispatch({
          changes: {
            from: 0,
            to: f.view.state.doc.length,
            insert: "invalid syntax !!!",
          },
        });
        return true;
      }
      return false;
    });
    const p = await f.prepare();
    expect(p).toEqual({ kind: mode === "invalid" ? "invalid" : "unavailable" });
    expect(f.destination.phase).toBe("terminal");
    expect(f.retired).toHaveBeenCalledOnce();
    expect(f.visual.target.editor.isDestroyed).toBe(false);
  },
);
it("aborts a noncooperative mount and prevents its late physical creation", async () => {
  const f = fixture(),
    originalMount = f.mountDestination.getMockImplementation()!,
    waiting = deferred<boolean>();
  let owned: RitualSourceV2Destination | null = null;
  f.mountDestination.mockImplementation((d) => {
    owned = d;
    return waiting.promise;
  });
  const result = f.prepare();
  await vi.waitFor(() => expect(f.mountDestination).toHaveBeenCalled());
  f.controller.abort();
  expect(await result).toEqual({ kind: "unavailable" });
  expect(owned!.phase).toBe("terminal");
  const mount = document.createElement("div");
  document.body.append(mount);
  expect(owned!.prepareMount(mount)).toBe(false);
  waiting.resolve(true);
  await Promise.resolve();
  expect(await originalMount(owned!, f.seed)).toBe(false);
  expect(document.querySelector(".cm-editor")).toBeNull();
  expect(f.visual.target.editor.isDestroyed).toBe(false);
});
it("cleans adapter-owned allocation when a mount throws synchronously", async () => {
  const f = fixture();
  let allocated: RitualSourceV2Destination | null = null;
  f.mountDestination.mockImplementation((d) => {
    allocated = d;
    throw Error("Synthetic synchronous mounting fault");
  });
  expect(await f.prepare()).toEqual({ kind: "unavailable" });
  expect(allocated!.phase).toBe("terminal");
  expect(f.visual.target.editor.isDestroyed).toBe(false);
});
it("refuses a composing Visual view before Source allocation", async () => {
  const f = fixture();
  Object.defineProperty(f.visual.target.editor.view, "composing", {
    configurable: true,
    value: true,
  });
  expect(await f.prepare()).toEqual({ kind: "busy" });
  expect(f.mountDestination).not.toHaveBeenCalled();
});
it("releases the live fence after a final capture boundary throws", async () => {
  const f = fixture(),
    p = await prepared(f);
  vi.spyOn(f.visual, "rememberBeforeDispose").mockImplementation(() => {
    throw Error("Synthetic final capture fault");
  });
  expect(p.finish(f.retire, f.closed)).toBe("unproven");
  expect(f.visual.target.editor.isEditable).toBe(true);
  expect(f.retire).not.toHaveBeenCalled();
});
it("returns unproven when capture and fence cleanup both fault before retirement", async () => {
  const f = fixture(),
    p = await prepared(f),
    lock = f.visual.lockDeparture.bind(f.visual);
  vi.spyOn(f.visual, "lockDeparture").mockImplementation((...args) => {
    const held = lock(...args);
    if (!held) throw Error("Missing fence");
    return {
      ...held,
      release() {
        throw Error("Synthetic fence release fault");
      },
    };
  });
  vi.spyOn(f.visual, "rememberBeforeDispose").mockImplementation(() => {
    throw Error("Synthetic final capture fault");
  });
  vi.spyOn(f.visual, "captureNow").mockImplementation(() => {
    throw Error("Synthetic capture fault");
  });
  expect(p.finish(f.retire, f.closed)).toBe("unproven");
  expect(f.visual.target.editor.isEditable).toBe(false);
  expect(f.retire).not.toHaveBeenCalled();
});
it("reports failed enablement if Source throws after Core has accepted closure", async () => {
  const f = fixture(),
    mount = f.mountDestination.getMockImplementation()!;
  f.mountDestination.mockImplementation(async (d, s) => {
    await mount(d, s);
    const prepare = d.prepare.bind(d);
    vi.spyOn(d, "prepare").mockImplementation(async (...args) => {
      const p = await prepare(...args);
      if (p.kind !== "prepared") return p;
      return {
        ...p,
        activate() {
          p.activate();
          throw Error("Synthetic after-enable fault");
        },
      };
    });
    return true;
  });
  const p = await prepared(f);
  expect(p.finish(f.retire, f.closed)).toBe("enable-failed");
  expect(f.visual.target.editor.isDestroyed).toBe(true);
  expect(f.activated).toHaveBeenCalledOnce();
  expect(p.surface.recovery()?.source).toBe(f.seed.source);
});
it("refuses actual closure when Main destruction status cannot be observed", async () => {
  const f = fixture(),
    p = await prepared(f);
  expect(
    p.finish(() => {
      f.visual.dispose();
      vi.spyOn(f.visual.target.editor, "isDestroyed", "get").mockImplementation(
        () => {
          throw Error("Synthetic destruction status fault");
        },
      );
      return true;
    }, f.closed),
  ).toBe("unproven");
  expect(f.closed).not.toHaveBeenCalled();
  expect(f.view.state.readOnly).toBe(true);
});
it("never presents raw from an unrelated host retirement as this transfer recovery", async () => {
  const f = fixture(),
    p = await prepared(f);
  f.visual.dispose();
  expect(f.visual.target.recovery()).not.toBeNull();
  expect(p.visualRecovery()).toBeNull();
  expect(p.finish(f.retire, f.closed)).toBe("retained");
});
it("refuses invalid actual PM semantics before calling the strict Core print port", async () => {
  const f = fixture(
      '//- magickli-ritual-pug 2\ntitle#Person0000000001(text="Synthetic words") Synthetic words\n',
    ),
    view = f.visual.target.editor.view;
  view.dispatch(view.state.tr.delete(2, 2 + "Synthetic words".length));
  expect(f.visual.inspect().validation).toBe("invalid");
  expect(await f.prepare()).toEqual({ kind: "busy" });
  expect(f.scope.prepareSource).not.toHaveBeenCalled();
});
it("closes its prepared Source candidate if PM changes during the Source check", async () => {
  const f = fixture(),
    mount = f.mountDestination.getMockImplementation()!;
  f.mountDestination.mockImplementation(async (d, s) => {
    await mount(d, s);
    const prepare = d.prepare.bind(d);
    vi.spyOn(d, "prepare").mockImplementation(async (...args) => {
      const proof = await prepare(...args);
      f.visual.target.editor.commands.insertContent(" newest PM");
      return proof;
    });
    return true;
  });
  expect(await f.prepare()).toEqual({ kind: "busy" });
  expect(f.destination.phase).toBe("terminal");
  expect(f.retired).toHaveBeenCalledOnce();
  expect(f.visual.inspect().rawJson).toContain("newest PM");
});
it("does not call capture or release the fence if destructive entry throws before close", async () => {
  const f = fixture(),
    p = await prepared(f);
  let captures = 0;
  expect(
    p.finish(() => {
      captures = f.capture.mock.calls.length;
      throw Error("Synthetic destruction entry fault");
    }, f.closed),
  ).toBe("unproven");
  expect(f.capture).toHaveBeenCalledTimes(captures);
  expect(f.visual.target.editor.isDestroyed).toBe(false);
  expect(f.visual.target.editor.view.editable).toBe(false);
  expect(f.closed).not.toHaveBeenCalled();
});
it("refuses a physical refocus that invalidates the public input witness", async () => {
  const f = fixture(),
    p = await prepared(f),
    dom = f.visual.target.editor.view.dom;
  dom.tabIndex = 0;
  dom.focus();
  expect(document.activeElement).toBe(dom);
  expect(p.finish(f.retire, f.closed)).toBe("retained");
  expect(f.retire).not.toHaveBeenCalled();
  expect(f.visual.target.editor.isEditable).toBe(true);
});
it("blocks an unresolved actual PM plugin-refresh fence without claiming editable retention", async () => {
  const f = fixture();
  let armed = false;
  f.visual.target.editor.registerPlugin(
    new Plugin({
      view: () => ({
        update() {
          if (armed) throw Error("Synthetic refresh fault");
        },
      }),
    }),
  );
  const p = await prepared(f),
    count = f.capture.mock.calls.length;
  armed = true;
  try {
    expect(p.finish(f.retire, f.closed)).toBe("unproven");
    expect(f.retire).not.toHaveBeenCalled();
    expect(f.closed).not.toHaveBeenCalled();
    expect(f.capture.mock.calls.length).toBe(count + 1);
  } finally {
    armed = false;
  }
});
