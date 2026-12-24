// @vitest-environment jsdom
import { undoDepth } from "@codemirror/commands";
import { codeFolding, foldEffect } from "@codemirror/language";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { undoDepth as visualUndoDepth } from "@tiptap/pm/history";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorView, StateEffect } from "@uiw/react-codemirror";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ritualHeldRecoveryPermission } from "../../tests/fixtures/ritualHeldRecoveryV2";
import LocaleProvider, { useUiLanguage } from "../i18n/LocaleProvider";
import { createUuidV7 } from "../lib/ids";
import { messages as english } from "../locales/en/messages.js";
import { LockedRecoveryQueue } from "../offline/recovery";
import * as blockModule from "./blocks";
import DocContext from "./context";
import { createParticipantReadingFixture } from "./fixtures/ritualParticipantReading";
import { RitualEditorHostV2 } from "./RitualEditorHostV2";
import {
  RitualEditorProtectedViewV2,
  RitualEditorProtectionV2,
} from "./RitualEditorProtectedViewV2";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { RitualEditorHostOwnerV2 } from "./ritualEditorHostV2Owner";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import type { RitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";
import * as visualModule from "./ritualEditorHostV2Visual";
import { prepareRitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";
import { getRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";
import { printRitualPugV2 } from "./ritualPugV2";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import * as destinationModule from "./ritualSourceV2Destination";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import * as reverseModule from "./ritualVisualV2SourceTransfer";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const ownedWriters: RitualDraftWriterV2[] = [];
const protectedErrorChecks: Array<() => void> = [];
function monitorProtectedCommitErrors() {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const browserErrors = vi.fn();
  window.addEventListener("error", browserErrors);
  protectedErrorChecks.push(() => {
    window.removeEventListener("error", browserErrors);
    expect(errors).not.toHaveBeenCalled();
    expect(browserErrors).not.toHaveBeenCalled();
  });
}
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const check of protectedErrorChecks.splice(0)) check();
  for (const writer of ownedWriters.splice(0)) await writer.dispose();
  vi.restoreAllMocks();
});
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useServerInsertedHTML: () => {},
}));
const context = { vars: {}, roles: {} };
function fixture(
  participants = false,
  recovery?: React.ComponentProps<typeof RitualEditorHostV2>["recovery"],
  downloadRecovery?: React.ComponentProps<
    typeof RitualEditorHostV2
  >["downloadRecovery"],
  protection?: RitualEditorProtectionV2,
) {
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic combined host",
    documentJson: participants
      ? JSON.stringify(createParticipantReadingFixture())
      : '{"format":"magickli-ritual","version":2,"nodes":[]}',
  };
  let row: SemanticDraftV2 | undefined;
  const reveal = vi.fn();
  const writers: RitualDraftWriterV2[] = [];
  const ports: RitualSourceHostPortsV2 = {
    store: {
      namespace: "magickli-harness-combined-host",
      load: async () => structuredClone(row),
      save: vi.fn(async (draft) => {
        row = structuredClone(draft);
      }),
      confirm: async () => false,
      clear: async () => false,
    },
    transport: {
      save: vi.fn(async () => ({
        ok: false as const,
        code: "UNAVAILABLE" as const,
        message: "Synthetic unknown",
        retryable: true,
      })),
    },
    print: async () =>
      participants
        ? printRitualPugV2(createParticipantReadingFixture())
        : "//- magickli-ritual-pug 2\r\n",
    createWriter: vi.fn((name) => {
      const writer = new RitualDraftWriterV2(name, {
        request: async (_name, _options, callback) => callback({}),
      });
      writers.push(writer);
      ownedWriters.push(writer);
      return writer;
    }),
    createParser: vi.fn(() => ({
      request: async (source, identities) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
      invalidate() {},
      dispose() {},
    })),
    operationId: createUuidV7,
    now: () => 1,
  };
  const panel = (
    hidden = false,
    generation = "synthetic-combined-a",
    admit?: React.ComponentProps<typeof RitualEditorHostV2>["admit"],
  ) => (
    <React.StrictMode>
      <DocContext.Provider value={context}>
        <React.Activity mode={hidden ? "hidden" : "visible"}>
          {protection ? (
            <RitualEditorProtectedViewV2 protection={protection}>
              <RitualEditorHostV2
                generation={generation}
                base={base}
                ports={ports}
                revealForRecovery={reveal}
                admit={admit}
                recovery={recovery}
                downloadRecovery={downloadRecovery}
              />
            </RitualEditorProtectedViewV2>
          ) : (
            <RitualEditorHostV2
              generation={generation}
              base={base}
              ports={ports}
              revealForRecovery={reveal}
              admit={admit}
              recovery={recovery}
              downloadRecovery={downloadRecovery}
            />
          )}
        </React.Activity>
      </DocContext.Provider>
    </React.StrictMode>
  );
  return {
    base,
    ports,
    panel,
    reveal,
    writers,
    seed(value: SemanticDraftV2) {
      row = structuredClone(value);
    },
    get row() {
      return row;
    },
  };
}
async function open(
  f: ReturnType<typeof fixture>,
  content: React.ReactNode = f.panel(),
) {
  const rendered = render(content);
  await waitFor(() =>
    expect(rendered.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await act(async () => {});
  const cm = EditorView.findFromDOM(
    rendered.container.querySelector(".cm-editor")!,
  )!;
  return { ...rendered, cm, destroy: vi.spyOn(cm, "destroy") };
}
it("uses actual CM-to-PM transfer, persists typing/title, and saves Visual from its own proof", async () => {
  const f = fixture(),
    ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: { from: ui.cm.state.doc.length, insert: "note Words\n" },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("Words"));
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "Latest shared title" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  expect(ui.destroy).toHaveBeenCalledTimes(1);
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(
    (screen.getByLabelText("Ritual title") as HTMLInputElement).value,
  ).toBe("Latest shared title");
  await waitFor(() =>
    expect(f.row?.visualRecovery?.editorJson).toContain("Words"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
  await waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledTimes(1));
  const request = vi.mocked(f.ports.transport.save).mock.calls[0][0];
  expect(request.title).toBe("Latest shared title");
  expect(request.source).toContain("Words");
  expect(f.row?.pending?.operationId).toBe(request.operationId);
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
});
it.each([false, true])(
  "requests focus for the activated visible Visual destination (delayed UI: %s)",
  async (delayed) => {
    const f = fixture(true);
    const prepare = visualModule.prepareRitualEditorVisualSurfaceV2;
    const requests: { current: boolean; hidden: boolean }[] = [];
    let deliverVisual: (() => void) | null = null;
    if (delayed) {
      const connect = RitualEditorHostOwnerV2.prototype.connect;
      let released = false;
      vi.spyOn(RitualEditorHostOwnerV2.prototype, "connect").mockImplementation(
        function (this: RitualEditorHostOwnerV2, node, version, publish) {
          return connect.call(this, node, version, (snapshot) => {
            if (!released && snapshot.view?.mode === "visual") {
              deliverVisual = () => {
                released = true;
                publish(snapshot);
              };
            } else publish(snapshot);
          });
        },
      );
    }
    vi.spyOn(
      visualModule,
      "prepareRitualEditorVisualSurfaceV2",
    ).mockImplementation((...args) => {
      const surface = prepare(...args);
      if (surface)
        vi.spyOn(surface.target.editor.view, "focus").mockImplementation(() => {
          requests.push({
            current: surface.current(),
            hidden: Boolean(surface.target.editor.view.dom.closest("[hidden]")),
          });
        });
      return surface;
    });
    const ui = await open(f);
    fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
    await waitFor(() =>
      expect(
        ui.container.querySelector(".tiptap[contenteditable=true]"),
      ).not.toBeNull(),
    );
    if (delayed) {
      await waitFor(() => expect(deliverVisual).not.toBeNull());
      expect(requests).toEqual([]);
      // Core has adopted the destination; its React presentation is still Source.
      // Focus must wait until that same visual section is actually visible.
      act(() => deliverVisual!());
    }
    await waitFor(() =>
      expect(requests).toEqual([{ current: true, hidden: false }]),
    );
    ui.rerender(f.panel());
    expect(requests).toEqual([{ current: true, hidden: false }]);
  },
);
it("keeps the owner and exact recovery across Activity hide/reveal and releases after hidden deletion", async () => {
  const f = fixture(),
    ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: { from: ui.cm.state.doc.length, insert: "note Still here\n" },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("Still here"));
  ui.rerender(f.panel(true));
  expect(ui.destroy).toHaveBeenCalledTimes(1);
  expect(f.writers[0].active).toBe(true);
  ui.rerender(f.panel());
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  const successor = EditorView.findFromDOM(
    ui.container.querySelector(".cm-editor")!,
  )!;
  expect(successor).not.toBe(ui.cm);
  expect(successor.state.doc.toString()).toContain("Still here");
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
  ui.rerender(f.panel(true));
  ui.unmount();
  await waitFor(() => expect(f.writers[0].active).toBe(false));
  expect(f.row?.sourceBuffer).toContain("Still here");
});
it("refuses invalid Source without retiring its actual view", async () => {
  const f = fixture(),
    ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "notARitualTag Something\n",
      },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("notARitualTag"));
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await screen.findByText(
    "The visual view could not be opened. Your source remains available.",
  );
  expect(ui.destroy).not.toHaveBeenCalled();
  expect(ui.container.querySelector(".tiptap")).toBeNull();
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});

function ChooseHebrew() {
  const { choose } = useUiLanguage();
  return (
    <button type="button" onClick={() => void choose("he")}>
      Hebrew UI
    </button>
  );
}
it("retains source ownership and unfinished participant settings through Hebrew UI and Visual adoption", async () => {
  const f = fixture(true);
  const ui = render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <ChooseHebrew />
      {f.panel()}
    </LocaleProvider>,
  );
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  // Finish StrictMode's replay of the asynchronously mounted Source subtree
  // before recording the physical identity used by the locale assertion.
  await act(async () => {});
  const cm = EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!)!;
  const title = screen.getByLabelText("Form of address") as HTMLInputElement;
  fireEvent.change(title, { target: { value: "Unapplied local title" } });
  const parserCount = vi.mocked(f.ports.createParser).mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Hebrew UI" }));
  const switchButton = await screen.findByRole("button", {
    name: "מעבר לתצוגה חזותית",
  });
  expect(
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
  ).toBe(cm);
  expect(f.ports.createParser).toHaveBeenCalledTimes(parserCount);
  expect(cm.dom.closest("[lang]")?.getAttribute("lang")).toBe("en");
  expect(cm.dom.closest("[dir]")?.getAttribute("dir")).toBe("ltr");
  const ritualTitle = screen.getByLabelText("כותרת הטקס");
  expect(ritualTitle.getAttribute("lang")).toBe("en");
  expect(ritualTitle.getAttribute("dir")).toBe("ltr");
  expect(screen.getByLabelText("צורת פנייה")).toBe(title);
  expect(title.value).toBe("Unapplied local title");
  fireEvent.click(switchButton);
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  const pm = ui.container.querySelector(".tiptap")!;
  expect(pm.getAttribute("aria-label")).toBe("עורך הטקס החזותי");
  expect(pm.closest("[lang]")?.getAttribute("lang")).toBe("en");
  expect(pm.closest("[dir]")?.getAttribute("dir")).toBe("ltr");
  expect(screen.getByLabelText("צורת פנייה")).toBe(title);
  expect(title.value).toBe("Unapplied local title");
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
  expect(f.row?.title).toBe(f.base.title);
});

it("keeps page-exit protection for hidden memory-only work and requests recovery reveal", async () => {
  const f = fixture(),
    ui = await open(f);
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "Durable title" },
  });
  await waitFor(() => expect(f.row?.title).toBe("Durable title"));
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "x".repeat(40_001) },
  });
  ui.rerender(f.panel(true));
  const link = document.createElement("a");
  link.href = "http://localhost/synthetic-departure";
  link.textContent = "Synthetic departure";
  ui.container.append(link);
  expect(fireEvent.click(link)).toBe(false);
  await waitFor(() => expect(f.reveal).toHaveBeenCalledTimes(1));
  expect(f.writers[0].active).toBe(true);
  expect(f.row?.title).toBe("Durable title");
});
it("restores exact invalid Visual recovery without mounting Source and keeps the actual PM through Activity", async () => {
  const f = fixture();
  f.base.documentJson = JSON.stringify({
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
  });
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = prepareRitualEditorVisualSurfaceV2(
    {
      kind: "source",
      document: parseRitualSemanticV2Json(f.base.documentJson)!,
    },
    {
      element: parent,
      label: "Synthetic recovery setup",
      current: () => true,
      capture: () => true,
    },
  )!;
  surface.activate();
  surface.target.editor.view.dispatch(
    surface.target.editor.state.tr.delete(2, 7),
  );
  const exactText = surface.target.editor.view.dom.textContent;
  const input = surface.inspect();
  expect(input.validation).toBe("invalid");
  surface.dispose();
  parent.remove();
  f.seed({
    ...f.base,
    sourceDialect: "pug-v2",
    sourceBuffer: "stale cache is never parsed",
    sourceDirty: false,
    sourceConflict: false,
    sourceIdentities: [],
    visualRecovery: input.recovery!,
    pending: null,
    updatedAt: 1,
  });
  const ui = render(f.panel());
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  const pm = ui.container.querySelector(".tiptap")!;
  expect(pm.textContent).toBe(exactText);
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(f.ports.createParser).not.toHaveBeenCalled();
  expect(
    screen.getByText(
      "The preview shows the last valid ritual because the current visual edit is not ready to read.",
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
  await screen.findByText(
    "The ritual could not be saved. Check the current edit and title before trying again.",
  );
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  ui.rerender(f.panel(true));
  ui.rerender(f.panel());
  expect(ui.container.querySelector(".tiptap")).toBe(pm);
  expect(pm.textContent).toBe(exactText);
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "Title with invalid recovery" },
  });
  await waitFor(() => expect(f.row?.title).toBe("Title with invalid recovery"));
  expect(f.row?.visualRecovery?.editorJson).toBe(input.rawJson);
});

it("keeps input editable and focused during a slow network Save while retaining the sealed request", async () => {
  const f = fixture(),
    ui = await open(f);
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(f.ports.transport.save).mockImplementation(async () => {
    await waiting;
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "Synthetic unknown",
      retryable: true,
    };
  });
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "note Before slow save\n",
      },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
  await waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledTimes(1));
  expect(ui.cm.contentDOM.getAttribute("contenteditable")).toBe("true");
  expect(
    (screen.getByLabelText("Ritual title") as HTMLInputElement).disabled,
  ).toBe(false);
  act(() => {
    ui.cm.focus();
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "note Typed during slow save\n",
      },
    });
  });
  expect(document.activeElement).toBe(ui.cm.contentDOM);
  await waitFor(() =>
    expect(f.row?.sourceBuffer).toContain("Typed during slow save"),
  );
  expect(
    vi.mocked(f.ports.transport.save).mock.calls[0][0].source,
  ).not.toContain("Typed during slow save");
  await act(async () => {
    release();
    await waiting;
  });
  await screen.findByRole("button", { name: "Retry pending save" });
  expect(document.activeElement).toBe(ui.cm.contentDOM);
  expect(ui.cm.contentDOM.getAttribute("contenteditable")).toBe("true");
});
it("requires explicit recovery acknowledgement to leave and re-arms on further input", async () => {
  const f = fixture(),
    ui = await open(f);
  f.reveal.mockImplementation(() => {
    throw Error("Synthetic reveal failure");
  });
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "x".repeat(40_001) },
  });
  const link = document.createElement("a");
  link.href = "http://localhost/synthetic-acknowledged-departure";
  const reached = vi.fn((event: Event) => event.preventDefault());
  link.addEventListener("click", reached);
  ui.container.append(link);
  fireEvent.click(link);
  await waitFor(() => expect(f.reveal).toHaveBeenCalledTimes(1));
  expect(reached).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", {
      name: "I have copied or exported my work; allow leaving",
    }),
  );
  fireEvent.click(link);
  expect(reached).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "x".repeat(40_002) },
  });
  fireEvent.click(link);
  await waitFor(() => expect(f.reveal).toHaveBeenCalledTimes(2));
  expect(reached).toHaveBeenCalledTimes(1);
});

it("does not freeze Source for a diagnostic from a destination that never adopts", async () => {
  const f = fixture(),
    ui = await open(f);
  const prepare = vi
    .spyOn(visualModule, "prepareRitualEditorVisualSurfaceV2")
    .mockImplementation((_input, options) => {
      options.onIssue?.("snapshot");
      return null;
    });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await screen.findByText(
    "The visual view could not be opened. Your source remains available.",
  );
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(ui.destroy).not.toHaveBeenCalled();
  expect(ui.cm.contentDOM.getAttribute("contenteditable")).toBe("true");
  expect(
    screen.queryByText(
      "The latest editor input could not be captured. Keep the editor open and copy or export your work before reopening it.",
    ),
  ).toBeNull();
});
it("drains an old keyed generation before its replacement loads the latest draft", async () => {
  const f = fixture(),
    ui = await open(f);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const save = vi.mocked(f.ports.store.save).getMockImplementation()!;
  vi.mocked(f.ports.store.save).mockImplementationOnce(async (value) => {
    await gate;
    return save(value);
  });
  fireEvent.change(screen.getByLabelText("Ritual title"), {
    target: { value: "Draining predecessor" },
  });
  await waitFor(() =>
    expect(vi.mocked(f.ports.store.save).mock.lastCall![0].title).toBe(
      "Draining predecessor",
    ),
  );
  ui.rerender(f.panel(false, "synthetic-combined-b"));
  await waitFor(() => expect(f.ports.createWriter).toHaveBeenCalledTimes(2));
  expect(f.writers[0].active).toBe(false);
  expect(f.writers[1].active).toBe(false);
  await act(async () => {
    release();
    await gate;
  });
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Ritual title") as HTMLInputElement).value,
    ).toBe("Draining predecessor"),
  );
  expect(f.writers[1].active).toBe(true);
  expect(ui.destroy).toHaveBeenCalledTimes(1);
  expect(
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
  ).not.toBe(ui.cm);
});

it("updates live Visual furniture to Hebrew without replacing PM or its Undo history", async () => {
  const f = fixture(),
    holder: { surface: RitualEditorVisualSurfaceV2 | null } = { surface: null };
  const prepare = visualModule.prepareRitualEditorVisualSurfaceV2;
  vi.spyOn(
    visualModule,
    "prepareRitualEditorVisualSurfaceV2",
  ).mockImplementation((input, options) => {
    return (holder.surface = prepare(input, options));
  });
  const ui = render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <ChooseHebrew />
      {f.panel()}
    </LocaleProvider>,
  );
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  const pm = ui.container.querySelector(".tiptap")!,
    surface = holder.surface!;
  act(() => {
    surface.target.editor.commands.insertContent("Visual Undo retained");
  });
  await waitFor(() =>
    expect(f.row?.visualRecovery?.editorJson).toContain("Visual Undo retained"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Hebrew UI" }));
  await screen.findByRole("button", { name: "שמירת הטקס" });
  expect(ui.container.querySelector(".tiptap")).toBe(pm);
  expect(pm.getAttribute("aria-label")).toBe("עורך הטקס החזותי");
  expect(surface.target.editor.isEditable).toBe(true);
  act(() => {
    expect(surface.target.editor.commands.undo()).toBe(true);
  });
  expect(surface.inspect().rawJson).not.toContain("Visual Undo retained");
});
it("freezes an adopted PM when its first committed destination diagnostic arrives", async () => {
  const f = fixture(),
    ui = await open(f);
  const prepare = visualModule.prepareRitualEditorVisualSurfaceV2;
  vi.spyOn(
    visualModule,
    "prepareRitualEditorVisualSurfaceV2",
  ).mockImplementation((input, options) => {
    const surface = prepare(input, options)!;
    const activate = surface.target.activate;
    surface.target.activate = () => {
      const accepted = activate();
      if (accepted) queueMicrotask(() => options.onIssue?.("capture"));
      return accepted;
    };
    return surface;
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await screen.findByText(
    "The latest editor input could not be captured. Keep the editor open and copy or export your work before reopening it.",
  );
  const pm = ui.container.querySelector(".tiptap")!;
  expect(pm.getAttribute("contenteditable")).toBe("false");
  expect(pm.getAttribute("aria-readonly")).toBe("true");
  expect(
    (screen.getByRole("button", { name: "Save ritual" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

it("recreates Source when cancellation occurs inside actual CM destruction", async () => {
  const f = fixture(),
    ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "note Latest before cancellation\n",
      },
    }),
  );
  const switchSource = RitualEditorHostSessionV2.prototype.switchSourceToVisual;
  let activeCore: RitualEditorHostSessionV2 | null = null;
  vi.spyOn(
    RitualEditorHostSessionV2.prototype,
    "switchSourceToVisual",
  ).mockImplementation(function (bridge, timeout) {
    activeCore = this;
    return switchSource.call(this, bridge, timeout);
  });
  ui.destroy.mockImplementation(() => {
    // React suppresses its click handlers during commit. Inject the cancellation
    // at the actual physical boundary rather than pretending a click ran there.
    activeCore!.cancelSourceToVisual();
    EditorView.prototype.destroy.call(ui.cm);
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await screen.findByText(
    "The source was recovered after the view switch stopped. Your latest text is kept; source Undo history has been reset.",
  );
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  const restored = EditorView.findFromDOM(
    ui.container.querySelector(".cm-editor")!,
  )!;
  expect(restored).not.toBe(ui.cm);
  expect(restored.state.doc.toString()).toContain("Latest before cancellation");
  expect(ui.container.querySelector(".tiptap")).toBeNull();
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});
it("remounts Source when a retired checker restart is refused without changing generation", async () => {
  const f = fixture();
  let checks = 0;
  vi.mocked(f.ports.createParser).mockImplementationOnce(() => ({
    request: async (source, identities) => {
      if (++checks === 1)
        return structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        );
      throw Error("Synthetic checker unavailable");
    },
    invalidate() {},
    dispose() {},
  }));
  const ui = render(f.panel());
  await screen.findByRole("button", { name: "Restart source checker" });
  const old = EditorView.findFromDOM(
    ui.container.querySelector(".cm-editor")!,
  )!;
  const restart = vi
    .spyOn(RitualEditorHostSessionV2.prototype, "replaceParser")
    .mockReturnValueOnce(false);
  fireEvent.click(
    screen.getByRole("button", { name: "Restart source checker" }),
  );
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  const restored = EditorView.findFromDOM(
    ui.container.querySelector(".cm-editor")!,
  )!;
  expect(restored).not.toBe(old);
  expect(restored.state.doc.toString()).toBe(old.state.doc.toString());
  expect(restart).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole("button", { name: "Restart source checker" }),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(f.ports.createParser).toHaveBeenCalledTimes(2);
});

/** Synthetic integration uses real Core, PM and CM. */
async function reverseFixture() {
  const f = fixture();
  let print: RitualSourceHostPortsV2["print"] = async (json) =>
    printRitualPugV2(readRitualSourceV2Document(json)!);
  f.ports.print = (json, signal) => print(json, signal);
  const mount = visualModule.prepareRitualEditorVisualSurfaceV2;
  let surface: RitualEditorVisualSurfaceV2 | null = null;
  vi.spyOn(
    visualModule,
    "prepareRitualEditorVisualSurfaceV2",
  ).mockImplementation((...args) => {
    surface = mount(...args);
    return surface;
  });
  const ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: { from: ui.cm.state.doc.length, insert: "note First words\n" },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("First words"));
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Source",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(surface).not.toBeNull();
  return {
    f,
    ui,
    surface: surface!,
    setPrint(value: RitualSourceHostPortsV2["print"]) {
      print = value;
    },
  };
}
it("round trips actual PM into the same staged Source view and worker, then reloads its newest input", async () => {
  const { f, ui, surface } = await reverseFixture();
  act(() => surface.target.editor.commands.insertContent(" visual change"));
  const parsers = vi.mocked(f.ports.createParser).mock.calls.length;
  const native = reverseModule.prepareRitualVisualV2SourceTransfer;
  let staged: EditorView | null = null,
    depth = -1,
    promoted = false;
  const createDestination = destinationModule.createRitualSourceV2Destination;
  vi.spyOn(
    destinationModule,
    "createRitualSourceV2Destination",
  ).mockImplementation((options) => {
    const destination = createDestination(options),
      bind = destination.bind;
    destination.bind = (owned) =>
      bind({
        ...owned,
        activated() {
          expect(owned.view).toBe(staged);
          expect(undoDepth(owned.view.state)).toBe(depth);
          promoted = true;
          owned.activated();
        },
      });
    return destination;
  });
  let core: RitualEditorHostSessionV2 | null = null;
  const switchSource = RitualEditorHostSessionV2.prototype.switchVisualToSource;
  vi.spyOn(
    RitualEditorHostSessionV2.prototype,
    "switchVisualToSource",
  ).mockImplementation(function (bridge, timeout) {
    core = this;
    return switchSource.call(this, bridge, timeout);
  });
  vi.spyOn(
    reverseModule,
    "prepareRitualVisualV2SourceTransfer",
  ).mockImplementation(async (options) => {
    let pinned: { sequence: number; raw: string; status: string } | null = null;
    const p = await native({
      ...options,
      mountDestination(destination, seed, signal) {
        pinned = {
          sequence: core!.view.sequence,
          raw: core!.view.capture!.sourceBuffer,
          status: core!.view.sourceStatus,
        };
        return options.mountDestination(destination, seed, signal);
      },
    });
    expect(core!.view.mode).toBe("visual");
    expect(pinned).not.toBeNull();
    expect(core!.view.sequence).toBe(pinned!.sequence);
    expect(core!.view.capture!.sourceBuffer).toBe(pinned!.raw);
    expect(core!.view.sourceStatus).toBe(pinned!.status);
    if (p.kind === "prepared") {
      staged = EditorView.findFromDOM(
        ui.container.querySelector(".cm-editor")!,
      )!;
      expect(staged.state.readOnly).toBe(true);
      depth = undoDepth(staged.state);
    }
    return p;
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".cm-content[contenteditable=true]"),
    ).not.toBeNull(),
  );
  await act(async () => {});
  const source = EditorView.findFromDOM(
    ui.container.querySelector(".cm-editor")!,
  )!;
  // StrictMode may replay the new view after first enablement. Its stable
  // controller retains editing/history and renews only the parser wrapper.
  expect(promoted).toBe(true);
  expect(undoDepth(source.state)).toBe(depth);
  expect(source.state.doc.toString()).toContain("visual change");
  expect(f.ports.createParser).toHaveBeenCalledTimes(parsers + 1);
  expect(surface.target.editor.isDestroyed).toBe(true);
  expect(ui.container.querySelector(".tiptap")).toBeNull();
  act(() =>
    source.dispatch({
      changes: {
        from: source.state.doc.length,
        insert: "note Newest source\n",
      },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("Newest source"));
  expect(f.row?.visualRecovery).toBeUndefined();
  expect(f.row?.sourceConflict).toBe(false);
  ui.unmount();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const again = render(f.panel());
  await waitFor(() =>
    expect(again.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  expect(
    EditorView.findFromDOM(
      again.container.querySelector(".cm-editor")!,
    )!.state.doc.toString(),
  ).toContain("Newest source");
  expect(again.container.querySelector(".tiptap")).toBeNull();
});
it("cancels reverse preparation on Activity hide while keeping the same Core and latest Visual", async () => {
  const { f, ui, surface, setPrint } = await reverseFixture();
  let resolve!: (source: string) => void,
    signal: AbortSignal | null = null;
  const pending = new Promise<string>((yes) => {
    resolve = yes;
  });
  setPrint(async (_json, abort) => {
    signal = abort;
    return pending;
  });
  const parsers = vi.mocked(f.ports.createParser).mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await waitFor(() => expect(signal).not.toBeNull());
  ui.rerender(f.panel(true));
  expect(signal!.aborted).toBe(true);
  act(() =>
    surface.target.editor.commands.insertContent(" retained hidden text"),
  );
  resolve(printRitualPugV2(readRitualSourceV2Document(f.base.documentJson)!));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  ui.rerender(f.panel());
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Cancel view switch" }),
    ).toBeNull(),
  );
  expect(surface.target.editor.isDestroyed).toBe(false);
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(f.ports.createParser).toHaveBeenCalledTimes(parsers);
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(f.row?.visualRecovery?.editorJson).toContain("retained hidden text"),
  );
});
it("retains both actual forms when the first Source enablement changes input", async () => {
  const { f, ui } = await reverseFixture(),
    create = destinationModule.createRitualSourceV2Destination;
  vi.spyOn(
    destinationModule,
    "createRitualSourceV2Destination",
  ).mockImplementation((options) => {
    const destination = create(options),
      bind = destination.bind;
    destination.bind = (owned) =>
      bind({
        ...owned,
        activated() {
          owned.activated();
          owned.view.dispatch({
            changes: {
              from: owned.view.state.doc.length,
              insert: "note First enabled input\n",
            },
          });
        },
      });
    return destination;
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await screen.findByText(
    "The editor could not finish switching views. Export your work before reopening it.",
  );
  await waitFor(() => expect(f.row?.sourceConflict).toBe(true));
  expect(f.row?.sourceBuffer).toContain("First enabled input");
  expect(f.row?.sourceDirty).toBe(true);
  expect(f.row?.visualRecovery?.editorJson).toContain("First words");
  expect(
    ui.container.querySelector(".cm-content[contenteditable=true]"),
  ).toBeNull();
  expect(
    (
      screen.getByRole("button", {
        name: "Export recovery",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});
it("does not retry a rejected switch-focus request on a later Activity reveal", async () => {
  const { f, ui } = await reverseFixture(),
    create = destinationModule.createRitualSourceV2Destination;
  const focus = vi.fn(() => false);
  vi.spyOn(
    destinationModule,
    "createRitualSourceV2Destination",
  ).mockImplementation((options) => {
    const destination = create(options);
    destination.surface.focus = focus;
    return destination;
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await waitFor(() => expect(focus).toHaveBeenCalledOnce());
  await act(async () => {});
  ui.rerender(f.panel(true));
  await act(async () => {});
  ui.rerender(f.panel());
  await waitFor(() =>
    expect(
      ui.container.querySelector(".cm-content[contenteditable=true]"),
    ).not.toBeNull(),
  );
  expect(focus).toHaveBeenCalledOnce();
});
it("retains the same actual PM and Undo if Source reports failure at the final retirement boundary", async () => {
  const { ui, surface } = await reverseFixture(),
    native = reverseModule.prepareRitualVisualV2SourceTransfer;
  act(() => surface.target.editor.commands.insertContent(" Undo must stay"));
  const view = surface.target.editor.view,
    depth = visualUndoDepth(view.state);
  vi.spyOn(
    reverseModule,
    "prepareRitualVisualV2SourceTransfer",
  ).mockImplementation(async (options) => {
    const p = await native(options);
    if (p.kind !== "prepared") return p;
    return {
      ...p,
      finish(retire, closed) {
        p.seed.lease.status("unavailable");
        return p.finish(retire, closed);
      },
    };
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await screen.findByText(
    "The source view could not be opened. Your visual edit remains available.",
  );
  expect(surface.target.editor.isDestroyed).toBe(false);
  expect(surface.target.editor.view).toBe(view);
  expect(visualUndoDepth(view.state)).toBe(depth);
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(view.state.doc.textContent).toContain("Undo must stay");
});
it("settles a stale staged mount promptly when its slot never binds", async () => {
  const { ui, surface } = await reverseFixture(),
    native = reverseModule.prepareRitualVisualV2SourceTransfer;
  const held: { core: RitualEditorHostSessionV2 | null } = { core: null };
  const switchSource = RitualEditorHostSessionV2.prototype.switchVisualToSource;
  vi.spyOn(
    RitualEditorHostSessionV2.prototype,
    "switchVisualToSource",
  ).mockImplementation(function (bridge, timeout) {
    held.core = this;
    return switchSource.call(this, bridge, timeout);
  });
  vi.spyOn(
    reverseModule,
    "prepareRitualVisualV2SourceTransfer",
  ).mockImplementation((options) =>
    native({
      ...options,
      mountDestination(destination, seed, signal) {
        const waiting = options.mountDestination(destination, seed, signal);
        act(() => {
          held.core!.captureTitle("Changed before Source binding");
        });
        return waiting;
      },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await screen.findByText(
    "The source view could not be opened. Your visual edit remains available.",
  );
  expect(held.core!.view.switching).toBe(false);
  expect(surface.target.editor.isDestroyed).toBe(false);
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(
    (screen.getByLabelText("Ritual title") as HTMLInputElement).value,
  ).toBe("Changed before Source binding");
});
function addSyntheticClosingInput(surface: RitualEditorVisualSurfaceV2) {
  let entered = false;
  surface.target.editor.registerPlugin(
    new Plugin({
      view: (view) => ({
        destroy() {
          if (entered) return;
          entered = true;
          view.updateState(
            view.state.apply(
              view.state.tr.insertText(" final closing text ", 2),
            ),
          );
        },
      }),
    }),
  );
}
it("recreates changed final Visual as a writable labelled view and focuses it", async () => {
  const { f, ui, surface } = await reverseFixture();
  addSyntheticClosingInput(surface);
  const previous = surface.target.editor.view.dom;
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await screen.findByText(
    "The visual edit was recovered after the view switch stopped. Your latest changes are kept; visual Undo history has been reset.",
  );
  const recreated = ui.container.querySelector(".tiptap")!;
  expect(recreated).not.toBe(previous);
  expect(surface.target.editor.isDestroyed).toBe(true);
  expect(recreated.getAttribute("contenteditable")).toBe("true");
  expect(recreated.getAttribute("aria-label")).toBe("Ritual visual editor");
  expect(recreated.textContent).toContain("final closing text");
  await waitFor(() =>
    expect(recreated.contains(document.activeElement)).toBe(true),
  );
  await waitFor(() =>
    expect(f.row?.visualRecovery?.editorJson).toContain("final closing text"),
  );
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
});
it("drops a rejected recreated Visual before subsequent owner cleanup", async () => {
  const mount = visualModule.prepareRitualEditorVisualSurfaceV2;
  const { f, ui, surface } = await reverseFixture();
  addSyntheticClosingInput(surface);
  const rejected: {
    surface: RitualEditorVisualSurfaceV2 | null;
    capture: ReturnType<typeof vi.spyOn> | null;
  } = { surface: null, capture: null };
  vi.mocked(visualModule.prepareRitualEditorVisualSurfaceV2).mockImplementation(
    (input, options) => {
      const fresh = mount(input, options);
      if (input.kind === "recovery" && fresh) {
        rejected.surface = fresh;
        rejected.capture = vi.spyOn(fresh, "captureNow");
        vi.spyOn(fresh, "canActivate").mockReturnValue(false);
      }
      return fresh;
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await screen.findByText(
    "The editor could not finish switching views. Export your work before reopening it.",
  );
  expect(rejected.surface).not.toBeNull();
  expect(rejected.surface!.current()).toBe(false);
  expect(ui.container.querySelector(".tiptap")).toBeNull();
  await waitFor(() =>
    expect(f.row?.visualRecovery?.editorJson).toContain("final closing text"),
  );
  ui.unmount();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(rejected.capture).not.toHaveBeenCalled();
});
it.each(["hide", "detach"] as const)(
  "releases a bound readonly Source candidate on %s while its parser check waits",
  async (kind) => {
    const { f, ui, surface } = await reverseFixture();
    let release!: () => void;
    const gate = new Promise<void>((yes) => {
      release = yes;
    });
    const parser = {
      request: vi.fn(
        async (
          source: string,
          identities: Parameters<
            typeof processRitualSourceV2Work
          >[0]["identities"],
        ) => {
          await gate;
          return structuredClone(
            processRitualSourceV2Work({ id: 1, source, identities }),
          );
        },
      ),
      invalidate: vi.fn(),
      dispose: vi.fn(),
    };
    vi.mocked(f.ports.createParser).mockReturnValueOnce(parser);
    fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
    await waitFor(() => expect(parser.request).toHaveBeenCalled());
    const staged = EditorView.findFromDOM(
      ui.container.querySelector(".cm-editor")!,
    )!;
    expect(staged.state.readOnly).toBe(true);
    if (kind === "hide") ui.rerender(f.panel(true));
    else ui.unmount();
    expect(parser.dispose).toHaveBeenCalledOnce();
    await act(async () => {
      release();
      await gate;
    });
    if (kind === "hide") {
      ui.rerender(f.panel());
      await waitFor(() =>
        expect(
          screen.queryByRole("button", { name: "Cancel view switch" }),
        ).toBeNull(),
      );
      expect(surface.target.editor.isDestroyed).toBe(false);
    }
    expect(ui.container.querySelector(".cm-editor")).toBeNull();
    await waitFor(() =>
      expect(f.row?.visualRecovery?.editorJson).toContain("First words"),
    );
  },
);
it("keeps local reading settings and drafts across invalid Source input and both physical transfers", async () => {
  const f = fixture(true);
  f.ports.print = async (json) =>
    printRitualPugV2(readRitualSourceV2Document(json)!);
  const ui = await open(f);
  fireEvent.click(
    screen.getByText("Stolistes", { selector: "bdi" }).closest("summary")!,
  );
  fireEvent.change(screen.getByLabelText("Form of address"), {
    target: { value: "Soror" },
  });
  fireEvent.change(screen.getByLabelText("Pronouns"), {
    target: { value: "she" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Apply to this reading" }),
  );
  const title = screen.getByLabelText("Form of address") as HTMLInputElement;
  fireEvent.change(title, { target: { value: "Unfinished during transfer" } });
  const source = ui.cm.state.doc.toString();
  const invalidSource = source.replace(
    "magickli-ritual-pug 2",
    "magickli-ritual-pug 9",
  );
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: 0,
        to: ui.cm.state.doc.length,
        insert: invalidSource,
      },
    }),
  );
  await screen.findByText(
    "The preview shows the last valid ritual while the source has errors.",
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toBe(invalidSource));
  expect(screen.getByLabelText("Form of address")).toBe(title);
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Soror Stolistes. She is ready.");
  act(() =>
    ui.cm.dispatch({
      changes: { from: 0, to: ui.cm.state.doc.length, insert: source },
    }),
  );
  await waitFor(() => {
    expect(
      screen.queryByText(
        "The preview shows the last valid ritual while the source has errors.",
      ),
    ).toBeNull();
    expect(
      screen.queryByText(
        "The preview shows the last valid ritual while the source is being checked.",
      ),
    ).toBeNull();
  });
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Source",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Switch to Source" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".cm-content[contenteditable=true]"),
    ).not.toBeNull(),
  );
  expect(screen.getByLabelText("Form of address")).toBe(title);
  expect(title.value).toBe("Unfinished during transfer");
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Soror Stolistes. She is ready.");
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
});
it("contains reader rendering failures while keeping the actual Source owner and latest input", async () => {
  const f = fixture(true),
    ui = await open(f);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const legacy = blockModule.Render;
  const renderReading = vi
    .spyOn(blockModule, "Render")
    .mockImplementation(() => {
      throw Error("Synthetic reading render failure");
    });
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "note Input survives reader failure\n",
      },
    }),
  );
  await screen.findByText(
    "This reading is unavailable. Check the document or open it again.",
  );
  expect(
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
  ).toBe(ui.cm);
  expect(ui.cm.contentDOM.getAttribute("contenteditable")).toBe("true");
  await waitFor(() =>
    expect(f.row?.sourceBuffer).toContain("Input survives reader failure"),
  );
  renderReading.mockImplementation(legacy);
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "note Continued after reader failure\n",
      },
    }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole("region", { name: "Ritual reading" }).textContent,
    ).toContain("Continued after reader failure"),
  );
  expect(
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
  ).toBe(ui.cm);
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
});

it("converts an explicitly selected literal through the Visual button and preserves refusal input", async () => {
  const f = fixture(true);
  const prepare = visualModule.prepareRitualEditorVisualSurfaceV2;
  let mounted: RitualEditorVisualSurfaceV2 | null = null;
  vi.spyOn(
    visualModule,
    "prepareRitualEditorVisualSurfaceV2",
  ).mockImplementation((...args) => {
    mounted = prepare(...args);
    return mounted;
  });
  const ui = await open(f);
  expect(
    screen.queryByRole("button", { name: "Convert selected address" }),
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector('.tiptap[contenteditable="true"]'),
    ).not.toBeNull(),
  );
  const surface = mounted!;
  const editor = surface.target.editor;
  const select = (text: string) => {
    let from = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text!.includes(text))
        from = pos + node.text!.indexOf(text);
    });
    expect(from).toBeGreaterThan(0);
    act(() => {
      editor.commands.setTextSelection({ from, to: from + text.length });
      editor.view.focus();
    });
  };
  const people = () =>
    JSON.stringify(editor.getJSON()).split('"tag":"person"').length;
  select("Frater Stolistes");
  const before = editor.getJSON(),
    count = people();
  const button = screen.getByRole("button", {
    name: "Convert selected address",
  });
  // A keyboard-focused button can be activated immediately after composition
  // ends, before PM's delayed commit has settled. Refuse without touching text.
  act(() => {
    editor.view.dispatch(editor.state.tr.setMeta("composition", 0));
    fireEvent.compositionEnd(editor.view.dom);
    button.focus();
  });
  expect(ritualVisualV2TransactionKey.getState(editor.state)?.deferred).toBe(
    true,
  );
  fireEvent.click(button);
  expect(editor.getJSON()).toEqual(before);
  expect(screen.getByRole("status").textContent).toBe(
    "Finish the current edit and try converting the address again.",
  );
  await waitFor(() =>
    expect(ritualVisualV2TransactionKey.getState(editor.state)?.deferred).toBe(
      false,
    ),
  );
  expect(fireEvent.mouseDown(button, { button: 0 })).toBe(false);
  fireEvent.click(button);
  await waitFor(() => expect(people()).toBe(count + 1));
  expect(editor.state.selection.empty).toBe(true);
  await waitFor(() =>
    expect(editor.view.dom.contains(document.activeElement)).toBe(true),
  );
  await waitFor(() =>
    expect(f.row?.visualRecovery?.editorJson).toBe(
      JSON.stringify(editor.getJSON()),
    ),
  );
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.ports.createWriter).toHaveBeenCalledTimes(1);
  act(() => {
    expect(editor.commands.undo()).toBe(true);
  });
  expect(editor.getJSON()).toEqual(before);
  select("Address");
  const refused = editor.getJSON();
  fireEvent.click(button);
  await screen.findByText(
    "Select one complete supported address with a matching ritual default.",
  );
  expect(editor.getJSON()).toEqual(refused);
  expect(screen.getByRole("status").textContent).toBe(
    "Select one complete supported address with a matching ritual default.",
  );
});

it("passes the captured admission guard through the actual React owner before enabling Save", async () => {
  const f = fixture(),
    admit = vi.fn(async () => false);
  const ui = render(f.panel(false, "synthetic-guarded-owner", admit));
  await waitFor(() => expect(admit).toHaveBeenCalledOnce());
  expect(admit).toHaveBeenCalledWith({ kind: "fresh", base: f.base });
  expect(
    screen
      .getByRole("button", { name: "Save ritual" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.ports.store.save).not.toHaveBeenCalled();
  ui.unmount();
  await Promise.all(f.writers.map((writer) => writer.dispose()));
});

it("reads the actual title input during owned layout cleanup before its ref detaches", async () => {
  const physical = vi.spyOn(
    RitualEditorHostSessionV2.prototype,
    "retainPhysicalTitle",
  );
  const f = fixture(),
    ui = await open(f);
  const input = screen.getByLabelText("Ritual title") as HTMLInputElement;
  // A pending DOM value deliberately has no React change event or semantic capture.
  input.value = "Physical title שלום😀";
  fireEvent.compositionStart(input);
  physical.mockClear();
  const capture = vi
    .spyOn(RitualEditorHostSessionV2.prototype, "captureTitle")
    .mockImplementation(() => {
      throw Error("Synthetic title capture failure");
    });
  ui.unmount();
  expect(physical).toHaveBeenCalledWith("Physical title שלום😀", true);
  expect(capture).toHaveBeenCalledWith("Physical title שלום😀");
});

it.each(["First\nSecond", "First\r\nSecond", "First\rSecond"])(
  "keeps an untouched multiline title exact through ordinary Save and physical cleanup (%#)",
  async (title) => {
    const physical = vi.spyOn(
      RitualEditorHostSessionV2.prototype,
      "retainPhysicalTitle",
    );
    const f = fixture();
    f.base.title = title;
    const ui = await open(f);
    const input = screen.getByLabelText("Ritual title") as HTMLTextAreaElement;
    expect(input.tagName).toBe("TEXTAREA");
    expect(input.value).toBe(title.replace(/\r\n?/g, "\n"));
    fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
    await waitFor(() => expect(f.ports.transport.save).toHaveBeenCalled());
    expect(vi.mocked(f.ports.transport.save).mock.calls[0][0].title).toBe(
      title,
    );
    physical.mockClear();
    ui.unmount();
    expect(physical).toHaveBeenCalledWith(title, false);
  },
);

it("keeps Source and Visual physical copies separately and refuses the old Source after actual handoff", async () => {
  const leases = vi.spyOn(RitualEditorHostSessionV2.prototype, "leaseSource");
  const f = fixture(),
    ui = await open(f);
  const old = leases.mock.results.at(-1)!.value as ReturnType<
    RitualEditorHostSessionV2["leaseSource"]
  >;
  const core = leases.mock.contexts.at(-1)! as RitualEditorHostSessionV2;
  expect(
    old.retainPhysical({
      text: "earlier Source physical",
      encoding: "pug-v2-source",
      identities: null,
      lineEndings: "normalized",
      unsettled: null,
    }),
  ).toBe(true);
  act(() =>
    ui.cm.dispatch({
      changes: { from: ui.cm.state.doc.length, insert: "note Words\n" },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("Words"));
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  expect(
    old.retainPhysical({
      text: "stale Source callback",
      encoding: "pug-v2-source",
      identities: null,
      lineEndings: "normalized",
      unsettled: null,
    }),
  ).toBe(false);
  const ordinary = core.exportJson();
  const handle = core.captureRetirementRecovery({ captureFailed: true })!;
  ui.unmount();
  // Actual PM disposal delivers its physical snapshot without modifying the
  // frozen ordinary v2 recovery format or adopting the departed Source again.
  expect(core.exportJson()).toBe(ordinary);
  const file = JSON.parse(core.exportRetirementJson(handle).json);
  expect(file.physical).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ surface: "source", current: false }),
      expect.objectContaining({
        surface: "visual",
        current: true,
        encoding: "pm-json",
      }),
    ]),
  );
  expect(
    file.physical.some(
      (entry: { text: string }) => entry.text === "stale Source callback",
    ),
  ).toBe(false);
});

it("settles clean actual Source teardown with matching identities and no new draft", async () => {
  const leases = vi.spyOn(RitualEditorHostSessionV2.prototype, "leaseSource");
  const f = fixture(),
    ui = await open(f);
  const core = leases.mock.contexts.at(-1)! as RitualEditorHostSessionV2;
  const handle = core.captureRetirementRecovery()!;
  ui.unmount();
  expect(core.exportRetirementJson(handle).complete).toBe(true);
  await handle.persist();
  expect(core.retirementInfo(handle)?.status).toBe("complete");
  expect(f.ports.store.save).not.toHaveBeenCalled();
  expect(f.row).toBeUndefined();
  expect(f.writers.every((writer) => !writer.active)).toBe(true);
});
it("settles clean actual restored Visual teardown without rewriting its durable row", async () => {
  const f = fixture();
  const ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: { from: ui.cm.state.doc.length, insert: "note Words\n" },
    }),
  );
  await waitFor(() => expect(f.row?.sourceBuffer).toContain("Words"));
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() => expect(f.row?.visualRecovery).toBeTruthy());
  ui.unmount();
  await waitFor(() =>
    expect(f.writers.every((writer) => !writer.active)).toBe(true),
  );
  const starts = vi.spyOn(RitualEditorHostSessionV2.prototype, "start");
  const page = render(f.panel());
  await waitFor(() =>
    expect(
      page.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  const core = starts.mock.contexts.at(-1)! as RitualEditorHostSessionV2;
  const durable = structuredClone(f.row);
  vi.mocked(f.ports.store.save).mockClear();
  const handle = core.captureRetirementRecovery()!;
  page.unmount();
  expect(core.exportRetirementJson(handle).complete).toBe(true);
  await handle.persist();
  expect(core.retirementInfo(handle)?.status).toBe("complete");
  expect(f.ports.store.save).not.toHaveBeenCalled();
  expect(f.row).toEqual(durable);
});

it.each(["saved", "discard"] as const)(
  "retains actual Source recovery after unmount and releases after fresh verification via %s",
  async (resolution) => {
    const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
    const f = fixture(false, recovery),
      ui = await open(f);
    vi.mocked(f.ports.store.save).mockRejectedValue(
      new Error("Synthetic quota"),
    );
    act(() =>
      ui.cm.dispatch({
        changes: {
          from: ui.cm.state.doc.length,
          insert: "note Held after unmount שלום\n",
        },
      }),
    );
    await waitFor(() => expect(f.ports.store.save).toHaveBeenCalled());
    ui.unmount();
    await waitFor(() => expect(recovery.queue.state.failed).toBe(1));
    const [held] = recovery.retired.has(f.base.ownerId, f.base.ritualId);
    expect(held).toMatchObject({ exportable: true });
    expect(f.writers[0].active).toBe(true);
    const successor = render(f.panel(false, "synthetic-held-successor"));
    await waitFor(() => expect(f.writers).toHaveLength(2));
    expect(await f.writers[1].ready).toBe("occupied");
    await waitFor(() =>
      expect(successor.container.querySelector(".cm-editor")).not.toBeNull(),
    );
    const readOnly = EditorView.findFromDOM(
      successor.container.querySelector(".cm-editor")!,
    )!;
    expect(readOnly.state.readOnly).toBe(true);
    successor.unmount();
    const separate = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
    expect(separate.retired.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
    const verify = vi.fn(async (request) =>
      ritualHeldRecoveryPermission(request),
    );
    const access = recovery.retired.open(f.base.ownerId, f.base.ritualId, {
      verify,
      current: () => true,
    });
    const exported = await access.exportJson(
      held.entryId,
      new AbortController().signal,
    );
    expect(exported).toContain("Held after unmount שלום");
    expect(JSON.parse(exported!).complete).toBe(true);
    expect(f.writers[0].active).toBe(true);
    expect(
      await access[
        resolution === "saved" ? "confirmSavedAndRelease" : "discard"
      ](held.entryId, new AbortController().signal),
    ).toBe(true);
    expect(verify).toHaveBeenCalledTimes(2);
    const requests = verify.mock.calls.map(([request]) => request);
    expect(new Set(requests.map((request) => request.requestId)).size).toBe(2);
    for (const request of requests)
      expect(request).toMatchObject({
        expectedActorId: f.base.ownerId,
        ritualId: f.base.ritualId,
      });
    expect(recovery.queue.state.pending).toBe(0);
    expect(f.writers[0].active).toBe(false);
    expect(recovery.retired.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
  },
);
it("settles a clean actual injected host without leaving a held copy or local draft", async () => {
  const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
  const f = fixture(false, recovery),
    ui = await open(f);
  ui.unmount();
  await waitFor(() => expect(f.writers[0].active).toBe(false));
  expect(recovery.queue.state.pending).toBe(0);
  expect(recovery.retired.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
  expect(f.ports.store.save).not.toHaveBeenCalled();
});

it.each(["started", "refused", "throws"] as const)(
  "uses only the supplied recovery download capability (%s)",
  async (outcome) => {
    const start = vi.spyOn(RitualEditorHostSessionV2.prototype, "start");
    const initiate = vi.fn<
      NonNullable<
        React.ComponentProps<typeof RitualEditorHostV2>["downloadRecovery"]
      >
    >(() => {
      if (outcome === "throws") throw Error("Synthetic initiation failure");
      return outcome === "started";
    });
    const f = fixture(false, undefined, initiate),
      ui = await open(f);
    const core = start.mock.contexts.at(-1)! as RitualEditorHostSessionV2;
    const make = vi.fn(() => "blob:should-not-be-created");
    const NativeURL = URL;
    vi.stubGlobal(
      "URL",
      class extends NativeURL {
        static createObjectURL = make;
      },
    );
    try {
      const expected = core.exportJson();
      fireEvent.click(screen.getByRole("button", { name: "Export recovery" }));
      expect(initiate).toHaveBeenCalledExactlyOnceWith(
        expected,
        expect.any(Function),
      );
      expect(make).not.toHaveBeenCalled();
      const failure = screen.queryByText(
        "The recovery download could not start. Keep this editor open and copy your work. Unsupported recovery data may require a compatible editor.",
      );
      expect(failure !== null).toBe(outcome !== "started");
      expect(core.view.capture).not.toBeNull();
      const current = initiate.mock.calls[0][1];
      expect(current()).toBe(true);
      ui.unmount();
      expect(current()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      ui.unmount();
      start.mockRestore();
    }
  },
);

it("keeps Core export guards ahead of the injected initiation capability", async () => {
  const start = vi.spyOn(RitualEditorHostSessionV2.prototype, "start");
  const initiate = vi.fn(() => true),
    f = fixture(false, undefined, initiate),
    ui = await open(f);
  const core = start.mock.contexts.at(-1)! as RitualEditorHostSessionV2;
  vi.spyOn(core, "exportJson").mockImplementationOnce(() => {
    throw Error("Synthetic unexportable recovery");
  });
  fireEvent.click(screen.getByRole("button", { name: "Export recovery" }));
  expect(initiate).not.toHaveBeenCalled();
  expect(
    screen.getByText(/The recovery download could not start/),
  ).not.toBeNull();
  expect(core.view.capture).not.toBeNull();
  ui.unmount();
});

it.each([false, true])(
  "redacts the actual Source host synchronously and retains quota-failed work (hidden=%s)",
  async (hidden) => {
    monitorProtectedCommitErrors();
    const protection = new RitualEditorProtectionV2();
    const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
    const f = fixture(false, recovery, undefined, protection),
      ui = await open(f);
    vi.mocked(f.ports.store.save).mockRejectedValue(Error("Synthetic quota"));
    act(() =>
      ui.cm.dispatch({
        changes: {
          from: ui.cm.state.doc.length,
          insert: "note Protected final Source שלום\n",
        },
      }),
    );
    await waitFor(() => expect(f.ports.store.save).toHaveBeenCalled());
    const enclosure = protection.getSnapshot();
    expect(document.body.textContent).toContain("Protected final Source שלום");
    expect(screen.queryByLabelText("Ritual title")).not.toBeNull();
    if (hidden) ui.rerender(f.panel(true));
    expect(enclosure?.isConnected).toBe(true);
    expect(f.writers).toHaveLength(1);
    act(() => {
      protection.retire();
      expect(document.body.textContent).not.toContain(
        "Protected final Source שלום",
      );
      expect(screen.queryByLabelText("Ritual title")).toBeNull();
      expect(enclosure?.isConnected).toBe(false);
    });
    await waitFor(() => expect(recovery.queue.state.failed).toBe(1));
    const [held] = recovery.retired.has(f.base.ownerId, f.base.ritualId);
    expect(held).toMatchObject({ exportable: true });
    const access = recovery.retired.open(f.base.ownerId, f.base.ritualId, {
      current: () => true,
      verify: async (request) => ritualHeldRecoveryPermission(request),
    });
    expect(
      await access.exportJson(held.entryId, new AbortController().signal),
    ).toContain("Protected final Source שלום");
    ui.rerender(f.panel(false));
    expect(f.writers).toHaveLength(1);
    expect(document.body.textContent).not.toContain(
      "Protected final Source שלום",
    );
    expect(() => ui.unmount()).not.toThrow();
    expect(
      await access.discard(held.entryId, new AbortController().signal),
    ).toBe(true);
    expect(f.writers[0].active).toBe(false);
  },
);

it("removes a hidden actual Visual host immediately without losing its final PM recovery", async () => {
  monitorProtectedCommitErrors();
  const protection = new RitualEditorProtectionV2();
  const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
  const prepared = vi.spyOn(visualModule, "prepareRitualEditorVisualSurfaceV2");
  const f = fixture(false, recovery, undefined, protection),
    ui = await open(f);
  act(() =>
    ui.cm.dispatch({
      changes: {
        from: ui.cm.state.doc.length,
        insert: "note Protected Visual body\n",
      },
    }),
  );
  await waitFor(() =>
    expect(f.row?.sourceBuffer).toContain("Protected Visual body"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(".tiptap[contenteditable=true]"),
    ).not.toBeNull(),
  );
  const surface = prepared.mock.results.at(-1)!.value!;
  const destroy = vi.spyOn(surface.target.editor, "destroy");
  vi.mocked(f.ports.store.save).mockRejectedValue(Error("Synthetic quota"));
  act(() =>
    surface.target.editor.commands.insertContent("Held final Visual שלום"),
  );
  await waitFor(() =>
    expect(surface.target.editor.getText()).toContain("Held final Visual שלום"),
  );
  expect(document.body.textContent).toContain("Held final Visual שלום");
  ui.rerender(f.panel(true));
  expect(destroy).not.toHaveBeenCalled();
  act(() => {
    protection.retire();
    expect(document.body.textContent).not.toContain("Held final Visual שלום");
    expect(document.querySelector(".tiptap")).toBeNull();
  });
  await waitFor(() => expect(recovery.queue.state.failed).toBe(1));
  expect(destroy).toHaveBeenCalledTimes(1);
  const [held] = recovery.retired.has(f.base.ownerId, f.base.ritualId);
  const access = recovery.retired.open(f.base.ownerId, f.base.ritualId, {
    current: () => true,
    verify: async (request) => ritualHeldRecoveryPermission(request),
  });
  expect(
    await access.exportJson(held.entryId, new AbortController().signal),
  ).toContain("Held final Visual שלום");
  ui.rerender(f.panel(false));
  expect(document.querySelector(".tiptap")).toBeNull();
  expect(f.writers).toHaveLength(1);
  expect(destroy).toHaveBeenCalledTimes(1);
  ui.unmount();
  expect(await access.discard(held.entryId, new AbortController().signal)).toBe(
    true,
  );
});

it.each(["source", "visual"] as const)(
  "retains a visible %s DOM edit made immediately before enclosure removal",
  async (mode) => {
    monitorProtectedCommitErrors();
    const protection = new RitualEditorProtectionV2();
    const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
    const prepared = vi.spyOn(
      visualModule,
      "prepareRitualEditorVisualSurfaceV2",
    );
    const f = fixture(false, recovery, undefined, protection),
      ui = await open(f);
    act(() =>
      ui.cm.dispatch({
        changes: {
          from: ui.cm.state.doc.length,
          insert: "note State-backed baseline\nnote Second manual block\n",
        },
      }),
    );
    await waitFor(() =>
      expect(f.row?.sourceBuffer).toContain("State-backed baseline"),
    );
    if (mode === "visual") {
      fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
      await waitFor(() =>
        expect(
          ui.container.querySelector(".tiptap[contenteditable=true]"),
        ).not.toBeNull(),
      );
    }
    if (mode === "visual")
      await waitFor(() => expect(f.row?.visualRecovery).toBeTruthy());
    await act(async () => {});
    vi.mocked(f.ports.store.save).mockRejectedValue(Error("Synthetic quota"));
    // The DOM-only edit is the new obligation; no already-failed title edit
    // supplies an unrelated dirty handle that could mask a lost physical edit.
    const physical =
      mode === "source"
        ? Array.from(ui.cm.contentDOM.querySelectorAll(".cm-line")).find(
            (line) => line.textContent?.includes("State-backed"),
          )!
        : prepared.mock.results
            .at(-1)!
            .value!.target.editor.view.dom.querySelector("p")!;
    expect(physical).toBeTruthy();
    act(() => {
      physical.textContent = "Unparsed native DOM edit שלום";
      protection.retire();
      expect(document.body.textContent).not.toContain(
        "Unparsed native DOM edit שלום",
      );
    });
    await waitFor(() => expect(recovery.queue.state.failed).toBe(1));
    const [held] = recovery.retired.has(f.base.ownerId, f.base.ritualId);
    const access = recovery.retired.open(f.base.ownerId, f.base.ritualId, {
      current: () => true,
      verify: async (request) => ritualHeldRecoveryPermission(request),
    });
    const exported = await access.exportJson(
      held.entryId,
      new AbortController().signal,
    );
    expect(exported).toContain("Unparsed native DOM edit שלום");
    const file = JSON.parse(exported!);
    expect(file.complete).toBe(false);
    const lines = file.physical
      .find((entry) => entry.surface === mode)
      .unsettled.domText.split("\n") as string[];
    const changedLine = lines.findIndex((line) =>
      line.includes("Unparsed native DOM edit שלום"),
    );
    const nextLine = lines.findIndex((line) =>
      line.includes("Second manual block"),
    );
    expect(changedLine).toBeGreaterThanOrEqual(0);
    expect(nextLine).toBeGreaterThan(changedLine);
    ui.unmount();
    expect(
      await access.discard(held.entryId, new AbortController().signal),
    ).toBe(true);
  },
);

it("retires a clean actual Source enclosure without inventing a draft or holding its writer", async () => {
  monitorProtectedCommitErrors();
  const protection = new RitualEditorProtectionV2();
  const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
  const f = fixture(false, recovery, undefined, protection),
    ui = await open(f);
  expect(f.row).toBeUndefined();
  act(() => protection.retire());
  await waitFor(() => expect(f.writers[0].active).toBe(false));
  expect(f.ports.store.save).not.toHaveBeenCalled();
  expect(f.row).toBeUndefined();
  expect(recovery.queue.state.pending).toBe(0);
  expect(recovery.retired.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
  ui.unmount();
});

it.each(["source", "visual"] as const)(
  "does not invent recovery after %s presentation changes and Hebrew UI reconfiguration",
  async (mode) => {
    monitorProtectedCommitErrors();
    const protection = new RitualEditorProtectionV2();
    const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
    const prepared = vi.spyOn(
      visualModule,
      "prepareRitualEditorVisualSurfaceV2",
    );
    const f = fixture(false, recovery, undefined, protection);
    let setHidden!: React.Dispatch<React.SetStateAction<boolean>>;
    function PresentationFixture() {
      const [hidden, update] = React.useState(false);
      setHidden = update;
      return (
        <LocaleProvider locale="en" messages={english} policy="private">
          <ChooseHebrew />
          {f.panel(hidden)}
        </LocaleProvider>
      );
    }
    const ui = await open(f, <PresentationFixture />);
    act(() =>
      ui.cm.dispatch({
        changes: {
          from: ui.cm.state.doc.length,
          insert: "note First block\nnote Nested paragraph\n",
        },
      }),
    );
    await waitFor(() =>
      expect(f.row?.sourceBuffer).toContain("Nested paragraph"),
    );
    if (mode === "source") {
      const before = ui.cm.contentDOM.textContent;
      act(() => {
        ui.cm.dispatch({ effects: StateEffect.appendConfig.of(codeFolding()) });
        ui.cm.dispatch({
          effects: foldEffect.of({
            from: ui.cm.state.doc.line(2).to,
            to: ui.cm.state.doc.line(3).to,
          }),
        });
      });
      expect(ui.cm.contentDOM.textContent).not.toBe(before);
    } else {
      fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
      await waitFor(() =>
        expect(
          ui.container.querySelector(".tiptap[contenteditable=true]"),
        ).not.toBeNull(),
      );
      await waitFor(() => expect(f.row?.visualRecovery).toBeTruthy());
      const editor = prepared.mock.results.at(-1)!.value!.target.editor;
      act(() => setHidden(true));
      act(() => setHidden(false));
      act(() => editor.commands.insertContent("Later accepted Visual frame"));
      await waitFor(() =>
        expect(f.row?.visualRecovery?.editorJson).toContain(
          "Later accepted Visual frame",
        ),
      );
      const key = new PluginKey<boolean>("syntheticPresentationWidget");
      act(() => {
        editor.registerPlugin(
          new Plugin({
            key,
            state: {
              init: () => false,
              apply: (transaction, shown) => transaction.getMeta(key) ?? shown,
            },
            props: {
              decorations: (state) =>
                key.getState(state)
                  ? DecorationSet.create(state.doc, [
                      Decoration.widget(0, () => {
                        const widget = document.createElement("span");
                        widget.textContent = "Synthetic presentation widget";
                        return widget;
                      }),
                    ])
                  : null,
            },
          }),
        );
        editor.view.dispatch(editor.state.tr.setMeta(key, true));
      });
      expect(editor.view.dom.textContent).toContain(
        "Synthetic presentation widget",
      );
    }
    fireEvent.click(screen.getByRole("button", { name: "Hebrew UI" }));
    await screen.findByRole("button", {
      name: mode === "source" ? "מעבר לתצוגה חזותית" : "מעבר למקור",
    });
    await act(async () => {});
    const durable = structuredClone(f.row);
    vi.mocked(f.ports.store.save).mockClear();
    act(() => protection.retire());
    await waitFor(() => expect(f.writers[0].active).toBe(false));
    expect(f.ports.store.save).not.toHaveBeenCalled();
    expect(f.row).toEqual(durable);
    expect(recovery.queue.state.pending).toBe(0);
    expect(recovery.retired.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
    ui.unmount();
  },
);

it.each(["source", "visual"] as const)(
  "retires a clean Activity-hidden %s without a draft or retained writer",
  async (mode) => {
    monitorProtectedCommitErrors();
    const protection = new RitualEditorProtectionV2();
    const recovery = getRitualEditorRecoveryV2(new LockedRecoveryQueue());
    const f = fixture(false, recovery, undefined, protection),
      ui = await open(f);
    if (mode === "visual") {
      fireEvent.click(screen.getByRole("button", { name: "Switch to Visual" }));
      await waitFor(() =>
        expect(
          ui.container.querySelector(".tiptap[contenteditable=true]"),
        ).not.toBeNull(),
      );
      await waitFor(() => expect(f.row?.visualRecovery).toBeTruthy());
    }
    ui.rerender(f.panel(true));
    await act(async () => {});
    const durable = structuredClone(f.row);
    vi.mocked(f.ports.store.save).mockClear();
    act(() => protection.retire());
    await waitFor(() => expect(f.writers[0].active).toBe(false));
    ui.unmount();
    expect(f.ports.store.save).not.toHaveBeenCalled();
    expect(f.row).toEqual(durable);
    expect(recovery.queue.state.pending).toBe(0);
    expect(recovery.retired.has(f.base.ownerId, f.base.ritualId)).toEqual([]);
  },
);

it("waits for the actual writer outcome before reporting initial occupancy", async () => {
  const f = fixture(),
    reported = vi.fn();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const requested = vi.fn();
  const createWriter: RitualSourceHostPortsV2["createWriter"] = (name) => {
    const writer = new RitualDraftWriterV2(name, {
      request: async (_name, _options, callback) => {
        requested();
        await pending;
        return callback(null);
      },
    });
    ownedWriters.push(writer);
    return writer;
  };
  render(
    <DocContext.Provider value={context}>
      <RitualEditorHostV2
        generation="synthetic-pending-writer"
        base={f.base}
        ports={{ ...f.ports, createWriter }}
        revealForRecovery={f.reveal}
        onInitialReadOnly={reported}
      />
    </DocContext.Provider>,
  );
  await waitFor(() => expect(requested).toHaveBeenCalledTimes(1));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(reported).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(reported).toHaveBeenCalledTimes(1));
  expect(f.ports.store.save).not.toHaveBeenCalled();
});

it("does not report a later writer loss as an initial read-only startup", async () => {
  monitorProtectedCommitErrors();
  const f = fixture(),
    reported = vi.fn();
  let lose!: () => void;
  const loss = new Promise<never>((_resolve, reject) => {
    lose = () => reject(Error("Synthetic lost writer"));
  });
  const createWriter: RitualSourceHostPortsV2["createWriter"] = (name) => {
    const writer = new RitualDraftWriterV2(name, {
      request: async (_name, _options, callback) =>
        Promise.race([callback({}), loss]),
    });
    ownedWriters.push(writer);
    return writer;
  };
  const ui = render(
    <DocContext.Provider value={context}>
      <RitualEditorHostV2
        generation="synthetic-later-loss"
        base={f.base}
        ports={{ ...f.ports, createWriter }}
        revealForRecovery={f.reveal}
        onInitialReadOnly={reported}
      />
    </DocContext.Provider>,
  );
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  const cm = EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!)!;
  act(() =>
    cm.dispatch({
      changes: {
        from: cm.state.doc.length,
        insert: "note Keep body after later writer loss\n",
      },
    }),
  );
  await waitFor(() =>
    expect(f.row?.sourceBuffer).toContain("Keep body after later writer loss"),
  );
  await act(async () => lose());
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Save ritual" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true),
  );
  expect(reported).not.toHaveBeenCalled();
  expect(ui.container.textContent).toContain(
    "Keep body after later writer loss",
  );
});
