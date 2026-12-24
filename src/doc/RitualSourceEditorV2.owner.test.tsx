// @vitest-environment jsdom
import { redo, undo, undoDepth } from "@codemirror/commands";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { EditorView, ViewPlugin } from "@uiw/react-codemirror";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import RitualSourceEditor from "./RitualSourceEditor";
import { captureRitualSourceIdentitySnapshot } from "./ritualSourceIdentities";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import * as editingModule from "./ritualSourceV2Editing";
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
it("retains a Source transaction committed by CM destruction blur across Activity hide/reveal", async () => {
  const source = "//- magickli-ritual-pug 2\nnote#Person0000000001 Words";
  const onSnapshot = vi.fn(),
    onValidated = vi.fn(),
    onError = vi.fn();
  const options = {
    current: () => true,
    adopt: readRitualSourceV2Document,
    createClient: () => ({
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
    }),
    onSnapshot,
    onValidated,
    onStatus() {},
    onError,
  };
  const props: React.ComponentProps<typeof RitualSourceEditor> = {
    value: source,
    dialect: "pug-v2",
    disabled: false,
    v2: { generation: "synthetic-blur-activity", options },
  };
  const root = (visible: boolean) => (
    <React.Activity mode={visible ? "visible" : "hidden"}>
      <RitualSourceEditor {...props} />
    </React.Activity>
  );
  const { container, rerender } = render(root(true));
  await waitFor(() => expect(onValidated).toHaveBeenCalled());
  const validatedBeforeHide = onValidated.mock.calls.length;
  const view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
  view.contentDOM.tabIndex = 0;
  act(() => view.focus());
  expect(document.activeElement).toBe(view.contentDOM);
  const finalInput = vi.fn(() =>
    view.dispatch({
      changes: { from: view.state.doc.length, insert: " final" },
      selection: { anchor: view.state.doc.length + " final".length },
    }),
  );
  view.contentDOM.addEventListener("blur", finalInput, { once: true });
  rerender(root(false));
  expect(finalInput).toHaveBeenCalledTimes(1);
  expect(onSnapshot).toHaveBeenLastCalledWith(
    expect.objectContaining({ sourceBuffer: source + " final" }),
    true,
  );
  rerender(root(true));
  const restored = EditorView.findFromDOM(
    container.querySelector(".cm-editor")!,
  )!;
  expect(restored).not.toBe(view);
  expect(restored.state.doc.toString()).toBe(source + " final");
  expect(restored.state.selection.main.head).toBe(
    source.length + " final".length,
  );
  expect(undoDepth(restored.state)).toBeGreaterThan(0);
  act(() => {
    expect(undo(restored)).toBe(true);
  });
  expect(restored.state.doc.toString()).toBe(source);
  act(() => {
    expect(redo(restored)).toBe(true);
  });
  expect(restored.state.doc.toString()).toBe(source + " final");
  await waitFor(() =>
    expect(onValidated.mock.calls.length).toBeGreaterThan(validatedBeforeHide),
  );
  expect(onError).not.toHaveBeenCalled();
});

it.each([false, true])(
  "applies current guards before constructing an Activity-retained view (initial disabled=%s)",
  async (initialDisabled) => {
    const constructed: { readOnly: boolean; editable: boolean }[] = [];
    const create = editingModule.createRitualSourceV2Editing;
    vi.spyOn(editingModule, "createRitualSourceV2Editing").mockImplementation(
      (options, initial) => {
        const editing = create(options, initial);
        return {
          ...editing,
          extension: [
            editing.extension,
            ViewPlugin.fromClass(
              class {
                constructor(view: EditorView) {
                  constructed.push({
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
    const options = {
      current: () => true,
      adopt: readRitualSourceV2Document,
      createClient: () => ({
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
      }),
      onSnapshot() {},
      onValidated() {},
      onStatus() {},
      onError: vi.fn(),
    };
    const source = "//- magickli-ritual-pug 2\nnote Words";
    const parsed = processRitualSourceV2Work({ id: 1, source, identities: [] });
    if (!parsed.ok) throw Error("Synthetic initial identities missing");
    const v2 = {
      generation: "synthetic-readonly-before-construction",
      options,
      initialIdentities: parsed.projection.baseIdentities,
    };
    const panel = (visible: boolean, disabled: boolean) => (
      <React.Activity mode={visible ? "visible" : "hidden"}>
        <RitualSourceEditor
          value={source}
          dialect="pug-v2"
          disabled={disabled}
          v2={v2}
        />
      </React.Activity>
    );
    const ui = render(panel(true, initialDisabled));
    expect(constructed[0]).toEqual({
      readOnly: initialDisabled,
      editable: !initialDisabled,
    });
    const original = EditorView.findFromDOM(
      ui.container.querySelector(".cm-editor")!,
    )!;
    if (!initialDisabled)
      act(() =>
        original.dispatch({
          changes: { from: original.state.doc.length, insert: " typed" },
          selection: { anchor: original.state.doc.length + 6 },
        }),
      );
    const before = captureRitualSourceIdentitySnapshot(original.state);
    const selection = original.state.selection;
    ui.rerender(panel(false, !initialDisabled));
    const count = constructed.length;
    ui.rerender(panel(true, !initialDisabled));
    expect(constructed).toHaveLength(count + 1);
    expect(constructed[count]).toEqual({
      readOnly: !initialDisabled,
      editable: initialDisabled,
    });
    const view = EditorView.findFromDOM(
      ui.container.querySelector(".cm-editor")!,
    )!;
    expect(view.state.readOnly).toBe(!initialDisabled);
    const after = captureRitualSourceIdentitySnapshot(view.state);
    expect(after.document).toBe(before.document);
    expect(after.ownership).toBe(before.ownership);
    expect(after.sourceIdentities).toEqual(before.sourceIdentities);
    expect(view.state.selection.eq(selection)).toBe(true);
    if (!initialDisabled) {
      ui.rerender(panel(true, false));
      expect(
        EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
      ).toBe(view);
      expect(undoDepth(view.state)).toBeGreaterThan(0);
      act(() => {
        expect(undo(view)).toBe(true);
      });
      expect(view.state.doc.toString()).toBe(source);
      expect(
        captureRitualSourceIdentitySnapshot(view.state).sourceIdentities,
      ).toEqual(parsed.projection.baseIdentities);
      act(() => {
        expect(redo(view)).toBe(true);
      });
      expect(view.state.doc.toString()).toBe(source + " typed");
    }
    expect(options.onError).not.toHaveBeenCalled();
  },
);

it.each(["semantic", "remember", "recovery"] as const)(
  "delivers final physical text despite semantic capture failure (failure=%s)",
  async (failure) => {
    const create = editingModule.createRitualSourceV2Editing;
    let rejectCapture = false;
    if (failure !== "semantic")
      vi.spyOn(editingModule, "createRitualSourceV2Editing").mockImplementation(
        (options, initial) => {
          const editing = create(options, initial);
          return {
            ...editing,
            ...(failure === "remember"
              ? {
                  remember() {
                    throw Error("Synthetic identity failure");
                  },
                }
              : {
                  recovery() {
                    if (rejectCapture)
                      throw Error("Synthetic retained recovery failure");
                    return editing.recovery();
                  },
                }),
          };
        },
      );
    const onValidated = vi.fn(),
      onError = vi.fn(),
      onPhysical = vi.fn();
    const options = {
      current: () => true,
      adopt: readRitualSourceV2Document,
      createClient: () => ({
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
      }),
      onSnapshot() {
        if (rejectCapture) throw Error("Synthetic semantic capture failure");
      },
      onValidated,
      onStatus() {},
      onError,
    };
    const source = "//- magickli-ritual-pug 2\r\nnote Words";
    const page = render(
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{ generation: "synthetic-physical-final", options, onPhysical }}
      />,
    );
    await waitFor(() => expect(onValidated).toHaveBeenCalled());
    const view = EditorView.findFromDOM(
      page.container.querySelector(".cm-editor")!,
    )!;
    const destroy = vi.spyOn(view, "destroy");
    view.contentDOM.tabIndex = 0;
    act(() => view.focus());
    view.contentDOM.addEventListener(
      "blur",
      () =>
        view.dispatch({
          changes: { from: view.state.doc.length, insert: " final 😀" },
        }),
      { once: true },
    );
    rejectCapture = true;
    page.unmount();
    expect(destroy).toHaveBeenCalledOnce();
    expect(onPhysical).toHaveBeenCalledOnce();
    expect(onPhysical.mock.lastCall![0]).toMatchObject({
      text: source.replaceAll("\r\n", "\n") + " final 😀",
      encoding: "pug-v2-source",
      ...(failure !== "semantic"
        ? { identities: null, lineEndings: "normalized" }
        : {}),
    });
    expect(onError).toHaveBeenCalled();
  },
);
