// @vitest-environment jsdom

import { redoDepth, undo, undoDepth } from "@codemirror/commands";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { EditorView } from "@uiw/react-codemirror";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RitualSourceEditor, {
  type RitualSourceV2Ready,
} from "./RitualSourceEditor";
import { ritualSourceIdentities } from "./ritualSourceIdentities";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
} from "./ritualSourceV2Work";

const head = "//- magickli-ritual-pug 2\n",
  id = "Person0000000001";
Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  try {
    expect(console.error).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});

function workers() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const clients: {
    requests: {
      source: string;
      identities: Parameters<typeof processRitualSourceV2Work>[0]["identities"];
      resolve(result: RitualSourceV2Result): void;
    }[];
    request: ReturnType<typeof vi.fn>;
    invalidate: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }[] = [];
  const createClient = () => {
    const requests: (typeof clients)[number]["requests"] = [];
    const client = {
      requests,
      request: vi.fn(
        (source, identities) =>
          new Promise<RitualSourceV2Result>((resolve) =>
            requests.push({ source, identities, resolve }),
          ),
      ),
      invalidate: vi.fn(),
      dispose: vi.fn(),
    };
    clients.push(client);
    return client;
  };
  return {
    clients,
    createClient,
    reply(clientIndex = clients.length - 1) {
      const client = clients[clientIndex],
        request = client.requests.at(-1)!;
      request.resolve(
        structuredClone(
          processRitualSourceV2Work({
            id: 1,
            source: request.source,
            identities: request.identities,
          }),
        ),
      );
    },
  };
}

describe("version-aware source panel", () => {
  it("publishes a ready handle with recovery ownership already initialized", () => {
    const worker = workers(),
      observed = vi.fn();
    render(
      <RitualSourceEditor
        value={head + "note words"}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-a",
          initialIdentities: [{ at: head.length + 4, id }],
          onReady(handle) {
            if (handle) observed(handle.snapshot().sourceIdentities);
          },
          options: {
            current: () => true,
            adopt: readRitualSourceV2Document,
            createClient: worker.createClient,
            onSnapshot() {},
            onValidated() {},
            onStatus() {},
            onError: (error) => {
              throw error;
            },
          },
        }}
      />,
    );
    expect(observed).toHaveBeenCalledWith([{ at: head.length + 4, id }]);
  });

  it("keeps unsupported recovery read-only and reports once across StrictMode and Activity", async () => {
    const worker = workers(),
      errors = vi.fn(),
      source = head + "note retained";
    const panel = (
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-a",
          initialIdentities: [{ at: -1, id }],
          options: {
            current: () => true,
            adopt: readRitualSourceV2Document,
            createClient: worker.createClient,
            onSnapshot() {},
            onValidated() {},
            onStatus() {},
            onError: errors,
          },
        }}
      />
    );
    const wrap = (visible: boolean) => (
      <React.StrictMode>
        <React.Activity mode={visible ? "visible" : "hidden"}>
          {panel}
        </React.Activity>
      </React.StrictMode>
    );
    const { container, rerender } = render(wrap(true));
    const view = EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!;
    expect(view.state.doc.toString()).toBe(source);
    expect(view.state.readOnly).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("read-only");
    expect(worker.clients).toHaveLength(0);
    expect(errors).toHaveBeenCalledTimes(1);
    await act(async () => rerender(wrap(false)));
    await act(async () => rerender(wrap(true)));
    expect(errors).toHaveBeenCalledTimes(1);
    expect(worker.clients).toHaveLength(0);
  });

  it("preserves deferred IDs, source, Undo and fold visibility across Activity hide/show", async () => {
    const worker = workers(),
      initial = head + "note#Other00000000001 explicit\nnote words",
      at = initial.lastIndexOf("note") + 4;
    const ready = vi.fn();
    function Controlled() {
      const [visible, setVisible] = React.useState(true);
      return (
        <>
          <button
            type="button"
            onClick={() => setVisible((current) => !current)}
          >
            Toggle panel
          </button>
          <React.Activity mode={visible ? "visible" : "hidden"}>
            <RitualSourceEditor
              value={initial}
              dialect="pug-v2"
              disabled={false}
              v2={{
                generation: "synthetic-a",
                initialIdentities: [{ at, id }],
                onReady: ready,
                options: {
                  current: () => true,
                  adopt: readRitualSourceV2Document,
                  createClient: worker.createClient,
                  onSnapshot() {},
                  onValidated() {},
                  onStatus() {},
                  onError: (error) => {
                    throw error;
                  },
                },
              }}
            />
          </React.Activity>
        </>
      );
    }
    const { container } = render(<Controlled />);
    let view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    fireEvent.click(screen.getByRole("button", { name: "Show IDs" }));
    await act(async () => {
      view.focus();
      view.dispatch({ selection: { anchor: at } });
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " typed" },
      });
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    const text = view.state.doc.toString(),
      hints = ritualSourceIdentities(view.state),
      depth = undoDepth(view.state);
    expect(text).toBe(initial + " typed");
    expect(hints.some((entry) => entry.id === id)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Toggle panel" }));
    expect(worker.clients[0].dispose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Toggle panel" }));
    view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    expect(view.state.doc.toString()).toBe(text);
    expect(ritualSourceIdentities(view.state)).toEqual(hints);
    expect(undoDepth(view.state)).toBe(depth);
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    expect(screen.getByRole("button", { name: "Fold IDs" })).toBeTruthy();
    expect(container.querySelectorAll(".ritual-folded-id")).toHaveLength(0);
    expect(worker.clients).toHaveLength(2);
  });

  it("loads a changed generation while hidden without restoring the previous actor's buffer", async () => {
    const worker = workers(),
      ready = vi.fn(),
      options = {
        current: () => true,
        adopt: readRitualSourceV2Document,
        createClient: worker.createClient,
        onSnapshot() {},
        onValidated() {},
        onStatus() {},
        onError: (error: unknown) => {
          throw error;
        },
      };
    function Panel({
      visible,
      generation,
    }: {
      visible: boolean;
      generation: string;
    }) {
      return (
        <React.Activity mode={visible ? "visible" : "hidden"}>
          <RitualSourceEditor
            value={head + `note ${generation}`}
            dialect="pug-v2"
            disabled={false}
            v2={{
              generation,
              initialIdentities: [
                {
                  at: head.length + 4,
                  id: generation === "a" ? id : "Person0000000002",
                },
              ],
              options,
              onReady: ready,
            }}
          />
        </React.Activity>
      );
    }
    const { container, rerender } = render(<Panel visible generation="a" />);
    const previous = ready.mock.calls.at(-1)![0] as RitualSourceV2Ready;
    const view = EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!;
    act(() =>
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " private-a" },
      }),
    );
    rerender(<Panel visible={false} generation="a" />);
    rerender(<Panel visible={false} generation="b" />);
    rerender(<Panel visible generation="b" />);
    const resumed = EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!;
    expect(resumed.state.doc.toString()).toBe(head + "note b");
    expect(ritualSourceIdentities(resumed.state)).toEqual([
      { at: head.length + 4, id: "Person0000000002" },
    ]);
    expect(undoDepth(resumed.state)).toBe(0);
    expect(() => previous.snapshot()).toThrow("no longer active");
    await expect(previous.flush()).resolves.toEqual({
      kind: "busy",
      reason: "inactive",
    });
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    expect(worker.clients.at(-1)!.requests[0].source).toBe(head + "note b");
  });

  it.each(["generation", "dialect"] as const)(
    "drops a retained hidden state after an observed %s round trip",
    async (roundTrip) => {
      const worker = workers(),
        ready = vi.fn(),
        nextId = "Person0000000002";
      const options = {
        current: () => true,
        adopt: readRitualSourceV2Document,
        createClient: worker.createClient,
        onSnapshot() {},
        onValidated() {},
        onStatus() {},
        onError(error: unknown) {
          throw error;
        },
      };
      function Panel({
        visible,
        generation,
        value,
        legacy = false,
      }: {
        visible: boolean;
        generation: string;
        value: string;
        legacy?: boolean;
      }) {
        return (
          <React.Activity mode={visible ? "visible" : "hidden"}>
            {legacy ? (
              <RitualSourceEditor
                dialect="pug"
                value="//- magickli-ritual-pug 1\nnote other"
                disabled={false}
                onChange={() => {}}
              />
            ) : (
              <RitualSourceEditor
                dialect="pug-v2"
                value={head + `note ${value}`}
                disabled={false}
                v2={{
                  generation,
                  initialIdentities: [
                    {
                      at: head.length + 4,
                      id: value === "fresh" ? nextId : id,
                    },
                  ],
                  options,
                  onReady: ready,
                }}
              />
            )}
          </React.Activity>
        );
      }
      const { container, rerender } = render(
        <Panel visible generation="a" value="old" />,
      );
      const oldHandle = ready.mock.calls.at(-1)![0] as RitualSourceV2Ready;
      let view = EditorView.findFromDOM(
        container.querySelector(".cm-editor")!,
      )!;
      act(() =>
        view.dispatch({
          changes: { from: view.state.doc.length, insert: " stale" },
        }),
      );
      await act(async () =>
        rerender(<Panel visible={false} generation="a" value="old" />),
      );
      await act(async () =>
        rerender(
          <Panel
            visible={false}
            generation="b"
            value="other"
            legacy={roundTrip === "dialect"}
          />,
        ),
      );
      await act(async () =>
        rerender(<Panel visible={false} generation="a" value="fresh" />),
      );
      await act(async () =>
        rerender(<Panel visible generation="a" value="fresh" />),
      );
      view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
      expect(view.state.doc.toString()).toBe(head + "note fresh");
      expect(undoDepth(view.state)).toBe(0);
      expect(ritualSourceIdentities(view.state)).toEqual([
        { at: head.length + 4, id: nextId },
      ]);
      expect(() => oldHandle.snapshot()).toThrow("no longer active");
      expect(
        worker.clients.filter(
          (client) => client.dispose.mock.calls.length === 0,
        ),
      ).toHaveLength(1);
    },
  );

  it("clears the host composition guard when hidden during IME", async () => {
    const worker = workers(),
      changed = vi.fn();
    const panel = (
      <RitualSourceEditor
        value={head + "note words"}
        dialect="pug-v2"
        disabled={false}
        onCompositionChange={changed}
        v2={{
          generation: "a",
          options: {
            current: () => true,
            adopt: readRitualSourceV2Document,
            createClient: worker.createClient,
            onSnapshot() {},
            onValidated() {},
            onStatus() {},
            onError(error) {
              throw error;
            },
          },
        }}
      />
    );
    const { container, rerender } = render(
      <React.Activity mode="visible">{panel}</React.Activity>,
    );
    fireEvent.compositionStart(container.querySelector(".cm-content")!);
    expect(changed).toHaveBeenLastCalledWith(true);
    await act(async () =>
      rerender(<React.Activity mode="hidden">{panel}</React.Activity>),
    );
    expect(changed).toHaveBeenLastCalledWith(false);
    expect(worker.clients[0].dispose).toHaveBeenCalledTimes(1);
  });

  it("starts only one live client under StrictMode and keeps synchronous ready ownership", async () => {
    const worker = workers(),
      snapshots: unknown[] = [];
    const { unmount } = render(
      <React.StrictMode>
        <RitualSourceEditor
          value={head + "note words"}
          dialect="pug-v2"
          disabled={false}
          v2={{
            generation: "synthetic-a",
            initialIdentities: [{ at: head.length + 4, id }],
            onReady(handle) {
              if (handle) snapshots.push(handle.snapshot().sourceIdentities);
            },
            options: {
              current: () => true,
              adopt: readRitualSourceV2Document,
              createClient: worker.createClient,
              onSnapshot() {},
              onValidated() {},
              onStatus() {},
              onError: (error) => {
                throw error;
              },
            },
          }}
        />
      </React.StrictMode>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      snapshots.every(
        (snapshot) =>
          JSON.stringify(snapshot) ===
          JSON.stringify([{ at: head.length + 4, id }]),
      ),
    ).toBe(true);
    expect(
      worker.clients.filter((client) => client.dispose.mock.calls.length === 0),
    ).toHaveLength(1);
    unmount();
    expect(
      worker.clients.every((client) => client.dispose.mock.calls.length === 1),
    ).toBe(true);
  });

  it("keeps typed source and history when capture fails and another prop changes", async () => {
    const worker = workers();
    function Controlled() {
      const [value, setValue] = React.useState(head + "note words");
      const [label, setLabel] = React.useState("Source");
      const failed = React.useRef(false);
      return (
        <RitualSourceEditor
          value={value}
          dialect="pug-v2"
          disabled={false}
          label={label}
          v2={{
            generation: "synthetic-a",
            options: {
              current: () => true,
              adopt: readRitualSourceV2Document,
              createClient: worker.createClient,
              onSnapshot(snapshot, changed) {
                if (changed && !failed.current) {
                  failed.current = true;
                  throw Error("Synthetic capture failure");
                }
                if (changed) setValue(snapshot.sourceBuffer);
              },
              onValidated() {},
              onStatus() {},
              onError() {
                setLabel("Source recovery error");
              },
            },
          }}
        />
      );
    }
    const { container } = render(<Controlled />),
      view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      await Promise.resolve();
      view.focus();
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " typed" },
      });
    });
    expect(view.state.doc.toString()).toBe(head + "note words typed");
    expect(undoDepth(view.state)).toBe(1);
  });

  it("captures edits in the committed generation while a new generation suspends", async () => {
    const worker = workers(),
      attempted = vi.fn(),
      captured = vi.fn(),
      pending = new Promise<void>(() => {});
    function Block({ generation }: { generation: string }) {
      attempted(generation);
      if (generation === "b") throw pending;
      return null;
    }
    function Controlled() {
      const [generation, setGeneration] = React.useState("a");
      const [values, setValues] = React.useState({
        a: head + "note a",
        b: head + "note b",
      });
      return (
        <React.Suspense fallback={<span>Loading</span>}>
          <button
            type="button"
            onClick={() => React.startTransition(() => setGeneration("b"))}
          >
            Switch generation
          </button>
          <RitualSourceEditor
            value={values[generation]}
            dialect="pug-v2"
            disabled={false}
            v2={{
              generation,
              options: {
                current: () => true,
                adopt: readRitualSourceV2Document,
                createClient: worker.createClient,
                onSnapshot(snapshot, changed) {
                  if (changed) {
                    captured(generation, snapshot.sourceBuffer);
                    setValues((value) => ({
                      ...value,
                      [generation]: snapshot.sourceBuffer,
                    }));
                  }
                },
                onValidated() {},
                onStatus() {},
                onError: (error) => {
                  throw error;
                },
              },
            }}
          />
          <Block generation={generation} />
        </React.Suspense>
      );
    }
    const { container } = render(<Controlled />),
      view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      await Promise.resolve();
      fireEvent.click(
        screen.getByRole("button", { name: "Switch generation" }),
      );
    });
    expect(attempted).toHaveBeenCalledWith("b");
    await act(async () => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " typed" },
      });
    });
    expect(captured).toHaveBeenCalledWith("a", head + "note a typed");
  });

  it("retains CRLF source and ownership through metadata-only controlled rerenders", async () => {
    const worker = workers(),
      raw = head.replaceAll("\n", "\r\n") + "note words\r\n";
    const changed = vi.fn(),
      checked = vi.fn(),
      ready = vi.fn();
    function Controlled() {
      const [value, setValue] = React.useState(raw);
      const [, refresh] = React.useState(0);
      return (
        <>
          <output data-testid="raw">{JSON.stringify(value)}</output>
          <RitualSourceEditor
            value={value}
            dialect="pug-v2"
            disabled={false}
            v2={{
              generation: "synthetic-a",
              initialIdentities: [{ at: head.length + 4, id }],
              onReady: ready,
              options: {
                current: () => true,
                adopt: readRitualSourceV2Document,
                createClient: worker.createClient,
                onSnapshot(snapshot, sourceChanged) {
                  changed(snapshot, sourceChanged);
                  if (sourceChanged) setValue(snapshot.sourceBuffer);
                  else refresh((n) => n + 1);
                },
                onValidated: checked,
                onStatus: () => refresh((n) => n + 1),
                onError: (error) => {
                  throw error;
                },
              },
            }}
          />
        </>
      );
    }
    const { container } = render(<Controlled />);
    const view = EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!;
    const document = view.state.doc;
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    expect(checked).toHaveBeenCalledTimes(1);
    expect(view.state.doc).toBe(document);
    expect(ritualSourceIdentities(view.state)).toEqual([
      { at: head.length + 4, id },
    ]);
    expect(JSON.parse(screen.getByTestId("raw").textContent!)).toBe(raw);
    expect(changed.mock.calls.every((call) => call[1] === false)).toBe(true);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(worker.clients).toHaveLength(1);
  });

  it("keeps Undo/Redo while controlled value updates follow generated IDs", async () => {
    const worker = workers();
    function Controlled() {
      const [value, setValue] = React.useState(head + "note words");
      return (
        <RitualSourceEditor
          value={value}
          dialect="pug-v2"
          disabled={false}
          v2={{
            generation: "synthetic-a",
            options: {
              current: () => true,
              adopt: readRitualSourceV2Document,
              createClient: worker.createClient,
              onSnapshot(snapshot, changed) {
                if (changed) setValue(snapshot.sourceBuffer);
              },
              onValidated() {},
              onStatus() {},
              onError: (error) => {
                throw error;
              },
            },
          }}
        />
      );
    }
    const { container } = render(<Controlled />),
      view = EditorView.findFromDOM(container.querySelector(".cm-editor")!)!;
    await act(async () => {
      await Promise.resolve();
      view.focus();
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " edited" },
      });
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    expect(view.state.doc.toString()).toMatch(
      /note#[A-Za-z0-9]{16} words edited/,
    );
    await act(async () => {
      expect(undo(view)).toBe(true);
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    expect(view.state.doc.toString()).toBe(head + "note words edited");
    expect(redoDepth(view.state)).toBeGreaterThan(0);
  });

  it("matches error navigation to the live buffer when the prop echo lags", () => {
    const worker = workers(),
      source = head + "note words";
    const v2 = {
      generation: "a",
      options: {
        current: () => true,
        adopt: readRitualSourceV2Document,
        createClient: worker.createClient,
        onSnapshot() {},
        onValidated() {},
        onStatus() {},
        onError(error: unknown) {
          throw error;
        },
      },
    };
    const { container, rerender } = render(
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={v2}
      />,
    );
    const view = EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!;
    act(() =>
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " typed" },
      }),
    );
    rerender(
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={v2}
        diagnostic={{
          source: source + " typed",
          message: "Synthetic error",
          line: 2,
        }}
      />,
    );
    expect(screen.getByRole("button", { name: "Go to error" })).toBeTruthy();
    expect(view.contentDOM.getAttribute("aria-invalid")).toBe("true");
    act(() =>
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " more" },
      }),
    );
    expect(screen.queryByRole("button", { name: "Go to error" })).toBeNull();
    expect(view.contentDOM.getAttribute("aria-invalid")).toBe("false");
    expect(view.state.doc.toString()).toBe(source + " typed more");
  });

  it("toggles checked folds without parsing or changing source/history", async () => {
    const worker = workers(),
      source = head + `note#${id} words`;
    const { container } = render(
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-a",
          options: {
            current: () => true,
            adopt: readRitualSourceV2Document,
            createClient: worker.createClient,
            onSnapshot() {},
            onValidated() {},
            onStatus() {},
            onError: (error) => {
              throw error;
            },
          },
        }}
      />,
    );
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      worker.reply();
    });
    const view = EditorView.findFromDOM(
        container.querySelector(".cm-editor")!,
      )!,
      before = view.state.doc;
    expect(container.querySelectorAll(".ritual-folded-id")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Show IDs" }));
    expect(container.querySelectorAll(".ritual-folded-id")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Fold IDs" }));
    expect(container.querySelectorAll(".ritual-folded-id")).toHaveLength(1);
    expect(view.state.doc).toBe(before);
    expect(worker.clients[0].requests).toHaveLength(1);
  });

  it("resets ownership for a new generation and disables stale imperative handles", async () => {
    const worker = workers(),
      source = head + "note words",
      ready = vi.fn(),
      checked = vi.fn();
    const options = {
      current: () => true,
      adopt: readRitualSourceV2Document,
      createClient: worker.createClient,
      onSnapshot() {},
      onValidated: checked,
      onStatus() {},
      onError: (error) => {
        throw error;
      },
    };
    const { container, rerender, unmount } = render(
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-a",
          initialIdentities: [{ at: head.length + 4, id }],
          options,
          onReady: ready,
        }}
      />,
    );
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(200);
    });
    const previous = ready.mock.calls[0][0] as RitualSourceV2Ready;
    const nextId = "Person0000000002";
    rerender(
      <RitualSourceEditor
        value={source}
        dialect="pug-v2"
        disabled={false}
        v2={{
          generation: "synthetic-b",
          initialIdentities: [{ at: head.length + 4, id: nextId }],
          options,
          onReady: ready,
        }}
      />,
    );
    expect(() => previous.snapshot()).toThrow("no longer active");
    await expect(previous.flush()).resolves.toEqual({
      kind: "busy",
      reason: "inactive",
    });
    await act(async () => {
      await Promise.resolve();
      worker.reply(0);
      vi.advanceTimersByTime(200);
      worker.reply(1);
    });
    expect(checked).toHaveBeenCalledTimes(1);
    const view = EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!;
    expect(ritualSourceIdentities(view.state)).toEqual([
      { at: head.length + 4, id: nextId },
    ]);
    expect(worker.clients[0].dispose).toHaveBeenCalledTimes(1);
    const latest = ready.mock.calls.at(-1)![0] as RitualSourceV2Ready;
    unmount();
    expect(() => latest.snapshot()).toThrow("no longer active");
  });
});

it("forwards the committed latest adopter and reports a new generation's mismatch once", async () => {
  const worker = workers(),
    ready = vi.fn(),
    errors = vi.fn(),
    snapshots = vi.fn();
  const first = vi.fn(readRitualSourceV2Document),
    latest = vi.fn(readRitualSourceV2Document);
  const missing = vi.fn(() => null);
  const panel = (
    generation: string,
    adopt: typeof readRitualSourceV2Document,
  ) => (
    <RitualSourceEditor
      value={head + "note Retained"}
      dialect="pug-v2"
      disabled={false}
      v2={{
        generation,
        onReady: ready,
        options: {
          current: () => true,
          adopt,
          createClient: worker.createClient,
          onSnapshot: snapshots,
          onValidated() {},
          onStatus() {},
          onError: errors,
        },
      }}
    />
  );
  const { container, rerender } = render(panel("a", first));
  const previous = ready.mock.calls.at(-1)![0] as RitualSourceV2Ready;
  const checking = previous.flush();
  rerender(panel("a", latest));
  await act(async () => {
    worker.reply();
    await checking;
  });
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  expect((await checking).kind).toBe("valid");
  rerender(panel("b", missing));
  snapshots.mockClear();
  const current = ready.mock.calls.at(-1)![0] as RitualSourceV2Ready;
  const failing = current.flush();
  await act(async () => {
    worker.reply();
    await failing;
  });
  expect((await failing).kind).toBe("unavailable");
  expect(missing).toHaveBeenCalledTimes(1);
  expect(errors).toHaveBeenCalledExactlyOnceWith(
    new Error("Ritual source worker model mismatch"),
  );
  expect(snapshots).not.toHaveBeenCalled();
  expect(
    EditorView.findFromDOM(
      container.querySelector(".cm-editor")!,
    )!.state.doc.toString(),
  ).toBe(head + "note Retained");
  expect(worker.clients[1].dispose).toHaveBeenCalledTimes(1);
  await expect(current.flush()).resolves.toEqual({ kind: "unavailable" });
  expect(errors).toHaveBeenCalledTimes(1);
  await expect(previous.flush()).resolves.toEqual({
    kind: "busy",
    reason: "inactive",
  });
});
