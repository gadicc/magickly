// @vitest-environment jsdom

import { undo, undoDepth } from "@codemirror/commands";
import { openLintPanel } from "@codemirror/lint";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { EditorView } from "@uiw/react-codemirror";
import { afterEach, expect, it, vi } from "vitest";
import LocaleProvider, { useUiLanguage } from "@/i18n/LocaleProvider";
import { messages as english } from "@/locales/en/messages.js";
import { messages as hebrew } from "@/locales/he/messages.js";
import RitualSourceEditor, {
  type RitualSourceV2Ready,
} from "./RitualSourceEditor";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
afterEach(cleanup);
const first = "Person0000000001",
  second = "Person0000000002";
const source = `//- magickli-ritual-pug 2\nnote#${first} Words\nnote#${second} More\n`;
function options() {
  return {
    current: () => true,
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
    onSnapshot: vi.fn(),
    onValidated: vi.fn(),
    onStatus: vi.fn(),
    onError: vi.fn(),
  };
}
function Choose() {
  const { choose } = useUiLanguage();
  return (
    <button type="button" onClick={() => void choose("he")}>
      Hebrew UI
    </button>
  );
}
it("localizes v2 ID widgets while preserving mounted source, ownership, Ready and Undo", async () => {
  const port = options();
  const mounted = { ready: null as RitualSourceV2Ready | null };
  const { container } = render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <Choose />
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-locale-v2",
          options: port,
          onReady: (value) => {
            mounted.ready = value;
          },
        }}
      />
    </LocaleProvider>,
  );
  await screen.findByRole("button", { name: `Show identity ${first}` });
  const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
  fireEvent.click(
    screen.getByRole("button", { name: `Show identity ${first}` }),
  );
  act(() =>
    view.dispatch({
      changes: { from: source.indexOf("Words") + 5, insert: " unsaved" },
      selection: { anchor: 2, head: 9 },
    }),
  );
  await waitFor(() =>
    expect(port.onValidated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        snapshot: expect.objectContaining({
          sourceBuffer: expect.stringContaining("unsaved"),
        }),
      }),
    ),
  );
  expect(port.createClient).toHaveBeenCalledTimes(1);
  const remainingWidget = screen.getByRole("button", {
    name: `Show identity ${second}`,
  });
  act(() => {
    openLintPanel(view);
  });
  const panel = screen.getByRole("listbox", { name: "Problems" });
  expect(panel.textContent).toContain("No problems");
  const before = mounted.ready!.snapshot(),
    handle = mounted.ready,
    depth = undoDepth(view.state);
  expect(depth).toBeGreaterThan(0);
  const dispatched = vi.spyOn(view, "dispatch"),
    replaced = vi.spyOn(view, "setState");
  const validated = port.onValidated.mock.calls.length,
    statuses = port.onStatus.mock.calls.length;
  fireEvent.click(
    screen.getByRole("button", { name: "Hebrew UI", hidden: true }),
  );
  await screen.findByRole("button", { name: "הצגת מזהים" });
  await act(async () => {});
  expect(EditorView.findFromDOM(container.querySelector(".cm-editor")!)).toBe(
    view,
  );
  expect(mounted.ready).toBe(handle);
  expect(mounted.ready!.snapshot().document).toBe(before.document);
  expect(mounted.ready!.snapshot().ownership).toBe(before.ownership);
  expect(view.state.doc.toString()).toBe(before.sourceBuffer);
  expect(view.state.selection.main).toMatchObject({ anchor: 2, head: 9 });
  expect(undoDepth(view.state)).toBe(depth);
  expect(screen.getByRole("listbox", { name: "בעיות" })).toBe(panel);
  expect(panel.textContent).toContain("אין בעיות");
  expect(screen.getByRole("button", { name: "סגירה" })).toBeTruthy();
  expect(port.createClient).toHaveBeenCalledTimes(1);
  expect(dispatched).not.toHaveBeenCalled();
  expect(replaced).not.toHaveBeenCalled();
  expect(port.onValidated).toHaveBeenCalledTimes(validated);
  expect(port.onStatus).toHaveBeenCalledTimes(statuses);
  expect(
    screen.queryByRole("button", { name: `הצגת המזהה ${first}` }),
  ).toBeNull();
  expect(screen.getByRole("button", { name: `הצגת המזהה ${second}` })).toBe(
    remainingWidget,
  );
  expect(view.contentDOM.getAttribute("aria-label")).toBe("מקור הטקס הסמנטי");
  fireEvent.click(screen.getByRole("button", { name: "הצגת מזהים" }));
  expect(dispatched).toHaveBeenCalled();
  act(() => {
    expect(undo(view)).toBe(true);
  });
  expect(view.state.doc.toString()).toBe(source);
});
it("translates unsupported v2 recovery without making the retained source editable", async () => {
  const port = options();
  const { container } = render(
    <LocaleProvider locale="he" messages={hebrew} policy="private">
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-invalid-locale",
          initialIdentities: [{ at: -1, id: first }],
          options: port,
        }}
      />
    </LocaleProvider>,
  );
  expect(screen.getByRole("alert").textContent).toContain(
    "נתוני שחזור המקור אינם נתמכים",
  );
  const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
  expect(view.state.readOnly).toBe(true);
  expect(view.state.doc.toString()).toBe(source);
  await waitFor(() => expect(port.onError).toHaveBeenCalledTimes(1));
  expect(port.createClient).not.toHaveBeenCalled();
});
