// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import { seedRitualSourceIdentities } from "./ritualSourceIdentities";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import { createRitualSourceV2Fence } from "./ritualSourceV2Fence";
import { observeRitualSourceV2Input } from "./ritualSourceV2Input";
import { prepareRitualSourceV2VisualTransfer } from "./ritualSourceV2VisualTransfer";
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
function fixture(
  initialSource = "//- magickli-ritual-pug 2\r\nnote Words\r\n",
) {
  const parent = document.createElement("div"),
    destination = document.createElement("div");
  document.body.append(parent, destination);
  const fence = createRitualSourceV2Fence();
  let alive = true;
  // Mutable fault-injection port; the Main extension/session remain actual.
  const editing = {
    ...createRitualSourceV2Editing(
      {
        current: () => alive,
        adopt: readRitualSourceV2Document,
        onSnapshot: vi.fn(),
        onValidated: vi.fn(),
        onStatus: vi.fn(),
        onError: vi.fn(),
        createClient: () => ({
          request: async (source, identities) =>
            structuredClone(
              processRitualSourceV2Work({ id: 1, source, identities }),
            ),
          invalidate() {},
          dispose() {},
        }),
      },
      { source: initialSource, identities: [] },
    ),
  };
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: editing.recovery().source,
      extensions: [
        editing.extension,
        fence.extension,
        EditorView.contentAttributes.of({ tabindex: "0" }),
      ],
    }),
  });
  const quiet = observeRitualSourceV2Input(view, () => alive);
  const abort = new AbortController();
  let target:
    | Extract<ReturnType<typeof prepareRitualVisualV2>, { status: "ready" }>
    | undefined;
  const options = {
    view,
    editing,
    quiet,
    fence,
    signal: abort.signal,
    current: () => true,
    prepare: vi.fn(
      async (document: Parameters<typeof prepareRitualVisualV2>[0]) => {
        const prepared = prepareRitualVisualV2(document, {
          element: destination,
          label: "Synthetic visual target",
          current: () => !abort.signal.aborted,
        });
        if (prepared.status !== "ready")
          throw new Error("Synthetic target unsupported");
        target = prepared;
        return prepared;
      },
    ),
  };
  const destroy = vi.fn(() => {
    if (!alive) return;
    editing.remember(view);
    quiet.dispose();
    view.destroy();
    alive = false;
  });
  cleanups.push(() => {
    abort.abort();
    destroy();
    target?.dispose();
  });
  return {
    view,
    editing,
    quiet,
    fence,
    abort,
    options,
    destroy,
    target: () => target,
  };
}
async function ready(f: ReturnType<typeof fixture>) {
  const result = await prepareRitualSourceV2VisualTransfer(f.options);
  expect(result.kind).toBe("prepared");
  if (result.kind !== "prepared") throw new Error("No prepared transfer");
  return result;
}
it("checks actual read-only PM, retains CRLF and checked identities, then destroys before enabling", async () => {
  const f = fixture();
  f.view.focus();
  expect(document.activeElement).toBe(f.view.contentDOM);
  const transfer = await ready(f);
  const node = f.view.dom;
  expect(transfer.projection.source).toContain("\r\n");
  expect(transfer.projection.identities).toHaveLength(1);
  expect(transfer.observedIdentities).toEqual([]);
  expect(f.editing.recovery().identities).toEqual([]);
  expect(transfer.projection.identities).not.toEqual(
    transfer.observedIdentities,
  );
  expect(f.target()!.editor.isEditable).toBe(false);
  expect(f.view.state.readOnly).toBe(false);
  expect(f.view.state.doc.toString()).not.toContain("note#");
  const dispatched = vi.spyOn(f.view, "dispatch");
  expect(
    transfer.finish(() => {
      f.destroy();
      dispatched.mockClear();
    }).kind,
  ).toBe("activated");
  expect(dispatched).not.toHaveBeenCalled();
  expect(node.isConnected).toBe(false);
  expect(f.target()!.editor.isEditable).toBe(true);
  expect(f.editing.recovery().source).toBe(transfer.projection.source);
  expect(transfer.finish(f.destroy).kind).toBe("closed");
  expect(f.destroy).toHaveBeenCalledTimes(1);
});
it("retains newer programmatic source input during asynchronous target preparation", async () => {
  const f = fixture();
  const prepare = f.options.prepare;
  f.options.prepare = vi.fn(async (document) => {
    const target = await prepare(document);
    f.view.dispatch({
      changes: { from: f.view.state.doc.length, insert: "\nnote Newer" },
    });
    return target;
  });
  expect((await prepareRitualSourceV2VisualTransfer(f.options)).kind).toBe(
    "busy",
  );
  expect(f.view.state.doc.toString()).toContain("Newer");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.target()!.editor.isDestroyed).toBe(true);
  expect(f.view.state.readOnly).toBe(false);
});
it("refuses an edit in the delivered prepared-promise gap", async () => {
  const f = fixture(),
    transfer = await ready(f);
  f.view.dispatch({
    changes: { from: f.view.state.doc.length, insert: "\nnote Latest" },
  });
  expect(transfer.finish(f.destroy).kind).toBe("retained");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.view.state.doc.toString()).toContain("Latest");
  expect(f.target()!.editor.isDestroyed).toBe(true);
});
it("rechecks source after a destination guard mutates it under the actual fence", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const target = f.target()!,
    canActivate = target.canActivate;
  target.canActivate = () => {
    if (f.fence.isHeld(f.view.state))
      f.view.dispatch({
        changes: { from: f.view.state.doc.length, insert: "\nnote Last" },
      });
    return canActivate();
  };
  expect(transfer.finish(f.destroy).kind).toBe("retained");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.fence.isHeld(f.view.state)).toBe(false);
  expect(f.view.state.doc.toString()).toContain("Last");
});
it("requires fresh source recreation if activation fails after physical destruction", async () => {
  const f = fixture(),
    transfer = await ready(f),
    node = f.view.dom;
  f.target()!.activate = () => false;
  expect(transfer.finish(f.destroy).kind).toBe("recreate-source");
  expect(node.isConnected).toBe(false);
  expect(f.target()!.editor.isDestroyed).toBe(true);
  expect(transfer.projection.source).toBe(f.editing.recovery().source);
});
it.each(["before", "after"] as const)(
  "handles a throwing teardown %s removal without enabling the target",
  async (when) => {
    const f = fixture(),
      transfer = await ready(f);
    const target = f.target()!,
      activate = vi.spyOn(target, "activate");
    expect(
      transfer.finish(() => {
        if (when === "after") f.destroy();
        throw new Error("Synthetic teardown failure");
      }).kind,
    ).toBe(when === "after" ? "recreate-source" : "blocked");
    expect(activate).not.toHaveBeenCalled();
    expect(target.editor.isDestroyed).toBe(true);
    if (when === "before") {
      expect(f.fence.isHeld(f.view.state)).toBe(true);
      expect(f.editing.holdProjection(f.view)).toBeNull();
    }
  },
);
it("refuses target activation when the physical source node was not removed", async () => {
  const f = fixture(),
    transfer = await ready(f),
    activate = vi.spyOn(f.target()!, "activate");
  expect(transfer.finish(() => {}).kind).toBe("blocked");
  expect(f.fence.isHeld(f.view.state)).toBe(true);
  expect(f.editing.holdProjection(f.view)).toBeNull();
  expect(activate).not.toHaveBeenCalled();
});
it("disposes an abandoned prepared destination and allows another source hold", async () => {
  const f = fixture(),
    transfer = await ready(f);
  transfer.dispose();
  const next = f.editing.holdProjection(f.view);
  expect(next).not.toBeNull();
  next!.release();
  expect(f.target()!.editor.isDestroyed).toBe(true);
  expect(transfer.finish(f.destroy).kind).toBe("closed");
  expect(f.destroy).not.toHaveBeenCalled();
});
it("reports an uncleared fence as blocked rather than retaining an unlocked pane", async () => {
  const f = fixture();
  const lock = f.options.fence.lock;
  f.options.fence = {
    ...f.fence,
    lock(...args) {
      const lease = lock(...args);
      return lease ? { release: () => false } : null;
    },
  };
  const transfer = await ready(f),
    target = f.target()!,
    canActivate = target.canActivate;
  target.canActivate = () => !f.fence.isHeld(f.view.state) && canActivate();
  expect(transfer.finish(f.destroy).kind).toBe("blocked");
  expect(f.destroy).not.toHaveBeenCalled();
});
it("releases an aborted asynchronous preparation and disposes its late target", async () => {
  const f = fixture();
  const prepare = f.options.prepare;
  let entered!: () => void, release!: () => void;
  const entering = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.options.prepare = vi.fn(async (document) => {
    const target = await prepare(document);
    entered();
    await gate;
    return target;
  });
  const preparing = prepareRitualSourceV2VisualTransfer(f.options);
  await entering;
  f.abort.abort();
  const next = f.editing.holdProjection(f.view);
  expect(next).not.toBeNull();
  next!.release();
  release();
  expect((await preparing).kind).toBe("busy");
  expect(f.target()!.editor.isDestroyed).toBe(true);
  expect(f.destroy).not.toHaveBeenCalled();
});

it("returns the newest captured recovery if teardown itself commits final source input", async () => {
  const f = fixture(),
    transfer = await ready(f),
    activate = vi.spyOn(f.target()!, "activate");
  const result = transfer.finish(() => {
    f.view.dispatch({
      changes: {
        from: f.view.state.doc.length,
        insert: "\nnote During teardown",
      },
    });
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  if (result.kind !== "recreate-source") throw new Error("No recovery");
  expect(result.recovery.source).toContain("During teardown");
  expect(result.recovery).toBe(f.editing.recovery());
  expect(activate).not.toHaveBeenCalled();
});

function changeIdentities(f: ReturnType<typeof fixture>) {
  const identities = [
    {
      at: f.view.state.doc.toString().indexOf("note") + 4,
      id: "Person0000000001",
    },
  ];
  f.view.dispatch({
    effects: seedRitualSourceIdentities(identities, f.view.state.doc.length),
  });
  return identities;
}
it("refuses stale cached identity data before destruction", async () => {
  const f = fixture();
  changeIdentities(f);
  expect(f.editing.recovery().identities).toEqual([]);
  expect((await prepareRitualSourceV2VisualTransfer(f.options)).kind).toBe(
    "busy",
  );
  expect(f.destroy).not.toHaveBeenCalled();
});
it("refuses identity-only changes in the prepared promise gap", async () => {
  const f = fixture(),
    transfer = await ready(f),
    doc = f.view.state.doc;
  changeIdentities(f);
  expect(f.view.state.doc).toBe(doc);
  expect(transfer.finish(f.destroy).kind).toBe("retained");
  expect(f.destroy).not.toHaveBeenCalled();
});
it("returns newest identity data if teardown itself changes ownership", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    changeIdentities(f);
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  if (result.kind !== "recreate-source") throw new Error("No recovery");
  expect(result.recovery.identities[0]?.id).toBe("Person0000000001");
});
it("makes a reentrant finish closed while the outer attempt owns physical destruction", async () => {
  const f = fixture(),
    transfer = await ready(f);
  const result = transfer.finish(() => {
    expect(transfer.finish(f.destroy).kind).toBe("closed");
    f.destroy();
  });
  expect(result.kind).toBe("activated");
  expect(f.destroy).toHaveBeenCalledTimes(1);
});
it("defers disposal during teardown until the outer attempt returns latest source recovery", async () => {
  const f = fixture(),
    transfer = await ready(f),
    target = f.target()!;
  const result = transfer.finish(() => {
    expect(transfer.dispose().kind).toBe("closed");
    expect(target.editor.isDestroyed).toBe(false);
    f.destroy();
  });
  expect(result.kind).toBe("recreate-source");
  expect(target.editor.isDestroyed).toBe(true);
});
it("handles abort in a destination guard without dispatching a fence or tearing down source", async () => {
  const f = fixture(),
    transfer = await ready(f),
    target = f.target()!;
  const canActivate = target.canActivate;
  target.canActivate = () => {
    f.abort.abort();
    return canActivate();
  };
  expect(transfer.finish(f.destroy).kind).toBe("retained");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.fence.isHeld(f.view.state)).toBe(false);
  expect(target.editor.isDestroyed).toBe(true);
});
it("does not refocus a closed transfer after focus later leaves the source", async () => {
  const f = fixture();
  f.view.focus();
  const transfer = await ready(f);
  expect(transfer.dispose().kind).toBe("retained");
  expect(document.activeElement).toBe(f.view.contentDOM);
  f.view.contentDOM.blur();
  expect(transfer.dispose().kind).toBe("closed");
  expect(document.activeElement).toBe(document.body);
});
it("does not steal focus from another control on refusal", async () => {
  const f = fixture();
  f.view.focus();
  const transfer = await ready(f),
    button = document.createElement("button");
  document.body.append(button);
  button.focus();
  transfer.dispose();
  expect(document.activeElement).toBe(button);
});
it("refuses user focus returning to source during target preparation", async () => {
  const f = fixture(),
    prepare = f.options.prepare;
  f.options.prepare = vi.fn(async (document) => {
    const target = await prepare(document);
    f.view.focus();
    return target;
  });
  expect((await prepareRitualSourceV2VisualTransfer(f.options)).kind).toBe(
    "busy",
  );
  expect(document.activeElement).toBe(f.view.contentDOM);
  expect(f.destroy).not.toHaveBeenCalled();
});

it.each([
  "//- magickli-ritual-pug 2\r\nnote A\nnote B\r\n",
  "//- magickli-ritual-pug 2\rnote A\r",
])(
  "preserves exact mixed/lone-CR bytes through actual remember and activation: %j",
  async (source) => {
    const f = fixture(source),
      transfer = await ready(f);
    expect(transfer.projection.source).toBe(source);
    expect(transfer.finish(f.destroy).kind).toBe("activated");
    expect(f.editing.recovery().source).toBe(source);
  },
);
it("releases the hold if a still-live source is detached and later reattached", async () => {
  const f = fixture(),
    transfer = await ready(f),
    parent = f.view.dom.parentElement!;
  parent.remove();
  expect(transfer.finish(f.destroy).kind).toBe("retained");
  document.body.append(parent);
  const next = f.editing.holdProjection(f.view);
  expect(next).not.toBeNull();
  next!.release();
  expect(f.destroy).not.toHaveBeenCalled();
});
it("refuses focus reacquired in the delivered prepared-promise gap", async () => {
  const f = fixture(),
    transfer = await ready(f);
  f.view.focus();
  expect(document.activeElement).toBe(f.view.contentDOM);
  expect(transfer.finish(f.destroy).kind).toBe("retained");
  expect(f.destroy).not.toHaveBeenCalled();
  expect(f.view.state.readOnly).toBe(false);
});
it("converges after metadata-only cache drift and passive validation", async () => {
  const f = fixture();
  changeIdentities(f);
  expect((await prepareRitualSourceV2VisualTransfer(f.options)).kind).toBe(
    "busy",
  );
  await vi.waitFor(() =>
    expect(f.editing.recovery().identities[0]?.id).toBe("Person0000000001"),
  );
  const transfer = await ready(f);
  expect(transfer.finish(f.destroy).kind).toBe("activated");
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
it.each(["refused", "throwing"] as const)(
  "reports blocked cleanup after %s preparation",
  async (kind) => {
    const f = fixture();
    failProjectionRelease(f);
    if (kind === "refused")
      vi.spyOn(f.quiet, "prepareToDestroy").mockResolvedValue(null);
    else
      f.options.prepare.mockRejectedValue(
        new Error("Synthetic target failure"),
      );
    const result = await prepareRitualSourceV2VisualTransfer(f.options);
    expect(result).toEqual({ kind: "blocked", recovery: f.editing.recovery() });
    expect(f.destroy).not.toHaveBeenCalled();
    expect(f.view.dom.isConnected).toBe(true);
    expect(f.editing.holdProjection(f.view)).toBeNull();
  },
);
it("preserves an abort's failed cleanup for the prepared lease consumer", async () => {
  const f = fixture();
  failProjectionRelease(f);
  const transfer = await ready(f);
  f.abort.abort();
  expect(transfer.dispose()).toEqual({
    kind: "blocked",
    recovery: f.editing.recovery(),
  });
  expect(transfer.finish(f.destroy)).toEqual({
    kind: "blocked",
    recovery: f.editing.recovery(),
  });
  expect(f.target()!.editor.isDestroyed).toBe(true);
  expect(f.destroy).not.toHaveBeenCalled();
});
it("returns latest leaving raw recovery on successful activation", async () => {
  const f = fixture("//- magickli-ritual-pug 2\r\nnote First\r\nnote Second");
  const observed = changeIdentities(f);
  f.editing.remember(f.view);
  const transfer = await ready(f);
  expect(transfer.observedIdentities).toEqual(observed);
  expect(transfer.observedIdentities).toHaveLength(1);
  expect(transfer.projection.identities).toHaveLength(2);
  expect(transfer.projection.identities).not.toEqual(observed);
  const result = transfer.finish(f.destroy);
  expect(result).toEqual({ kind: "activated", recovery: f.editing.recovery() });
  if (result.kind !== "activated") throw new Error("No activation");
  expect(result.recovery.source).toBe(transfer.projection.source);
  expect(result.recovery.identities).toEqual(transfer.observedIdentities);
});
