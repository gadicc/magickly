// @vitest-environment jsdom
import { Editor, Extension } from "@tiptap/core";
import { EditorState, Plugin } from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { prepareRitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";
import { stringifyVisualV2Json } from "./ritualVisualV2Json";
import { prepareRitualVisualV2 } from "./ritualVisualV2Mount";
import { parseRitualSemanticV2Json } from "./semanticV2";

const cleanup: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) close();
  document.body.replaceChildren();
});
const model = parseRitualSemanticV2Json(
  JSON.stringify({
    format: "magickli-ritual",
    version: 2,
    nodes: [
      {
        kind: "element",
        tag: "title",
        id: "Head000000000001",
        attrs: { text: "Words" },
        children: [{ kind: "text", text: "Words" }],
      },
    ],
  }),
)!;
function fixture(mode: "dispatch" | "direct" | "event" | "none" = "none") {
  const host = document.createElement("div");
  document.body.append(host);
  let current = true,
    teardown = false,
    armed = false,
    close = () => {};
  const updates = vi.fn(() => {
    if (armed) {
      armed = false;
      close();
    }
  });
  const prepared = prepareRitualVisualV2(model, {
    element: host,
    label: "Synthetic retired Main",
    current: () => current,
    onUpdate: updates,
    createEditor: (options) =>
      new Editor({
        ...options,
        extensions: [
          ...options.extensions!,
          Extension.create({
            name: "syntheticRetirement",
            onDestroy() {
              if (mode === "event")
                this.editor.commands.insertContent(" destroy event");
            },
            addProseMirrorPlugins() {
              const owner = this.editor;
              return [
                new Plugin({
                  view(view) {
                    return {
                      destroy() {
                        if (teardown) return;
                        teardown = true;
                        if (mode === "dispatch")
                          owner.commands.insertContent(" plugin late");
                        else if (mode === "direct")
                          view.updateState(
                            view.state.apply(
                              view.state.tr.insertText(" direct late", 2),
                            ),
                          );
                      },
                    };
                  },
                }),
              ];
            },
          }),
        ],
      }),
  });
  if (prepared.status !== "ready") throw Error("Expected actual Main");
  close = prepared.dispose;
  cleanup.push(prepared.dispose);
  const view = prepared.editor.view;
  return {
    prepared,
    view,
    updates,
    host,
    lose: () => {
      current = false;
    },
    arm: () => {
      armed = true;
    },
  };
}
it.each(["dispatch", "direct"] as const)(
  "retains actual PM teardown %s data after its view is retired",
  (mode) => {
    const f = fixture(mode);
    expect(f.prepared.activate()).toBe(true);
    expect(f.prepared.recovery()).toBeNull();
    const count = f.updates.mock.calls.length;
    f.prepared.dispose();
    const actual = stringifyVisualV2Json(f.view.state.doc.toJSON());
    const state = vi
      .spyOn(f.prepared.editor, "state", "get")
      .mockImplementation(() => {
        throw Error("Do not read retired Tiptap cache");
      });
    const result = f.prepared.recovery();
    expect(result).not.toBeNull();
    expect(result!.rawJson).toBe(actual);
    expect(result!.rawJson).toContain(
      mode === "dispatch" ? "plugin late" : "direct late",
    );
    expect(result).not.toHaveProperty("document");
    expect(result).not.toHaveProperty("rawNode");
    expect(state).not.toHaveBeenCalled();
    expect(f.updates.mock.calls.length).toBe(count);
  },
);
it("retains an extension destroy event's applied text without live authority", () => {
  const f = fixture("event");
  f.prepared.activate();
  f.lose();
  const count = f.updates.mock.calls.length;
  f.prepared.dispose();
  const result = f.prepared.recovery();
  expect(result?.rawJson).toContain("destroy event");
  expect(result?.rawJson).toBe(
    stringifyVisualV2Json(f.view.state.doc.toJSON()),
  );
  expect(f.updates.mock.calls.length).toBe(count);
});
it("retains the triggering input and teardown input when the active update listener retires Main", () => {
  const f = fixture("dispatch");
  f.prepared.activate();
  f.arm();
  f.prepared.editor.on("transaction", () => {
    if (f.prepared.editor.isDestroyed)
      try {
        f.prepared.editor.commands.insertContent(" phantom continuation");
      } catch {
        /* Closed commands may refuse. */
      }
  });
  try {
    f.view.dispatch(f.view.state.tr.insertText(" outer", 2));
  } catch {
    /* Physical owner may end the outer dispatcher. */
  }
  const result = f.prepared.recovery();
  expect(result?.rawJson).toContain("outer");
  expect(result?.rawJson).toContain("plugin late");
  expect(result?.rawJson).toBe(
    stringifyVisualV2Json(f.view.state.doc.toJSON()),
  );
  expect(result?.rawJson).not.toContain("phantom continuation");
});
it("keeps a memoized frozen data result across repeated close and cache-only phantom dispatch", () => {
  const f = fixture();
  f.prepared.activate();
  f.prepared.dispose();
  const result = f.prepared.recovery();
  expect(result).not.toBeNull();
  expect(Object.isFrozen(result)).toBe(true);
  try {
    f.view.dispatch(f.view.state.tr.insertText(" phantom", 2));
  } catch {
    /* Unsupported retired dispatcher cannot authorize new data. */
  }
  try {
    f.prepared.editor.commands.insertContent(" command phantom");
  } catch {
    /* Closed commands may refuse. */
  }
  expect(f.prepared.recovery()).toBe(result);
  f.prepared.dispose();
  expect(f.prepared.recovery()).toBe(result);
  expect(result?.rawJson).not.toContain("phantom");
});
it("does not treat a failed physical close as authority even while retaining its applied data", () => {
  const f = fixture();
  f.prepared.activate();
  const destroy = vi
    .spyOn(f.prepared.editor, "destroy")
    .mockImplementationOnce(() => {
      f.view.updateState(
        f.view.state.apply(f.view.state.tr.insertText(" failed close", 2)),
      );
      throw Error("Synthetic physical close failure");
    });
  f.prepared.dispose();
  expect(f.prepared.editor.isDestroyed).toBe(false);
  expect(f.host.childElementCount).toBe(0);
  const result = f.prepared.recovery();
  expect(result?.rawJson).toContain("failed close");
  destroy.mockRestore();
  f.view.updateState(
    f.view.state.apply(f.view.state.tr.insertText(" later attempt", 2)),
  );
  f.prepared.dispose();
  expect(f.prepared.editor.isDestroyed).toBe(true);
  const final = f.prepared.recovery();
  expect(final).not.toBe(result);
  expect(final?.rawJson).toContain("later attempt");
  expect(final?.rawJson).toContain("failed close");
});
it("invalidates already retained data when a failed-close view is remounted", () => {
  const f = fixture();
  f.prepared.activate();
  const destroy = vi
    .spyOn(f.prepared.editor, "destroy")
    .mockImplementationOnce(() => {
      throw Error("Synthetic close failure");
    });
  f.prepared.dispose();
  expect(f.prepared.recovery()).not.toBeNull();
  destroy.mockRestore();
  const other = document.createElement("div");
  document.body.append(other);
  f.prepared.editor.unmount();
  f.prepared.editor.mount(other);
  expect(f.prepared.recovery()).toBeNull();
});
it("freezes the successful close result against unsupported direct post-close state writes", () => {
  const f = fixture();
  f.prepared.activate();
  f.prepared.dispose();
  const result = f.prepared.recovery();
  expect(result).not.toBeNull();
  try {
    f.view.updateState(
      f.view.state.apply(f.view.state.tr.insertText(" post-close", 2)),
    );
  } catch {
    /* PM can assign the state before refusing to render its destroyed view. */
  }
  f.prepared.dispose();
  expect(f.prepared.recovery()).toBe(result);
  expect(result?.rawJson).not.toContain("post-close");
});
it.each(["scope", "fence"] as const)(
  "refuses a custom constructor that omits its required %s plugin",
  (missing) => {
    const host = document.createElement("div");
    document.body.append(host);
    const fence = new Plugin({});
    let removed = 0;
    const result = prepareRitualVisualV2(model, {
      element: host,
      label: "Synthetic missing plugin",
      current: () => true,
      inputFence: fence,
      createEditor: (options) => {
        const editor = new Editor(options);
        const before = editor.state.plugins.length;
        if (missing === "scope")
          editor.unregisterPlugin("ritualVisualPhysicalScopeV2");
        else
          editor.view.updateState(
            editor.state.reconfigure({
              plugins: editor.state.plugins.filter((p) => p !== fence),
            }),
          );
        removed = before - editor.state.plugins.length;
        return editor;
      },
    });
    expect(removed).toBe(1);
    expect(result).toEqual({ status: "unsupported" });
    expect(host.childElementCount).toBe(0);
  },
);
it("requires trusted Main disposal after an external Editor.destroy before exposing retired data", () => {
  const f = fixture();
  f.prepared.activate();
  f.prepared.editor.destroy();
  expect(f.prepared.recovery()).toBeNull();
  f.prepared.dispose();
  expect(f.prepared.recovery()).not.toBeNull();
});
it("refuses a constructor that returns a destroyed Editor rather than retaining its unmounted proxy", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const result = prepareRitualVisualV2(model, {
    element: host,
    label: "Synthetic closed constructor",
    current: () => true,
    createEditor: (options) => {
      const editor = new Editor(options);
      editor.destroy();
      return editor;
    },
  });
  expect(result).toEqual({ status: "unsupported" });
  expect(host.childElementCount).toBe(0);
});

it("refuses a custom constructor mounted outside the owned Main child", () => {
  const host = document.createElement("div"),
    elsewhere = document.createElement("div");
  document.body.append(host, elsewhere);
  const result = prepareRitualVisualV2(model, {
    element: host,
    label: "Synthetic wrong mount",
    current: () => true,
    createEditor: (options) => new Editor({ ...options, element: elsewhere }),
  });
  expect(result).toEqual({ status: "unsupported" });
  expect(host.childElementCount).toBe(0);
  expect(elsewhere.childElementCount).toBe(0);
});

it("keeps the failed activation's data stable through the real Surface cleanup repeat", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const surface = prepareRitualEditorVisualSurfaceV2(
    { kind: "source", document: model },
    {
      element: host,
      label: "Synthetic failed activation",
      current: () => true,
      capture: () => true,
    },
  )!;
  cleanup.push(surface.dispose);
  surface.target.editor.commands.insertContent(" pending changed");
  expect(surface.activate()).toBe(false);
  const result = surface.target.recovery();
  expect(result?.rawJson).toContain("pending changed");
  expect(surface.target.editor.isDestroyed).toBe(true);
  surface.dispose();
  expect(surface.target.recovery()).toBe(result);
});
it("refuses an unmounted constructor before consulting its editor.view proxy", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const result = prepareRitualVisualV2(model, {
    element: host,
    label: "Synthetic unmounted constructor",
    current: () => true,
    createEditor: (options) => new Editor({ ...options, element: null }),
  });
  expect(result).toEqual({ status: "unsupported" });
  expect(host.childElementCount).toBe(0);
});

it.each([false, true])(
  "refuses stale recovery after public remount, with external destruction=%s",
  (external) => {
    const f = fixture();
    f.prepared.activate();
    const other = document.createElement("div");
    document.body.append(other);
    f.prepared.editor.unmount();
    f.prepared.editor.mount(other);
    f.prepared.editor.commands.insertContent(" remounted");
    if (external) f.prepared.editor.destroy();
    f.prepared.dispose();
    expect(f.prepared.editor.isDestroyed).toBe(true);
    expect(f.prepared.recovery()).toBeNull();
    expect(other.childElementCount).toBe(0);
  },
);
it("retains recovery when plugin views are reconfigured on the same physical view", () => {
  const f = fixture();
  f.prepared.activate();
  f.prepared.editor.registerPlugin(new Plugin({}));
  expect(f.prepared.editor.view).toBe(f.view);
  f.prepared.editor.commands.insertContent(" same physical view");
  f.prepared.dispose();
  expect(f.prepared.recovery()?.rawJson).toContain("same physical view");
});
it("routes unserializable retired Main state to the explicit unavailable result", () => {
  const f = fixture();
  f.prepared.activate();
  const state = f.view.state;
  const doc = state.tr.setNodeAttribute(0, "attrs", {
    invalid: Number.NaN,
  }).doc;
  const poisoned = EditorState.create({
    schema: state.schema,
    doc,
    plugins: state.plugins,
  });
  try {
    f.view.updateState(poisoned);
  } catch {
    /* Rendering may refuse non-JSON state. */
  }
  f.prepared.dispose();
  expect(f.prepared.recovery()).toEqual({
    durability: "unavailable",
    recovery: null,
    rawJson: null,
  });
});
