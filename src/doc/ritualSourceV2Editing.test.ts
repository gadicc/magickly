// @vitest-environment jsdom

import { Compartment, EditorState } from "@codemirror/state";
import { basicSetup, EditorView } from "@uiw/react-codemirror";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ritualSourceIdentities } from "./ritualSourceIdentities";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { createRitualSourceV2Editing } from "./ritualSourceV2Editing";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
} from "./ritualSourceV2Work";

const head = "//- magickli-ritual-pug 2\n";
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

function fixture(initial?: {
  source: string;
  identities: readonly { at: number; id: string }[];
}) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const requests: {
    source: string;
    identities: Parameters<typeof processRitualSourceV2Work>[0]["identities"];
    resolve(result: RitualSourceV2Result): void;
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
  const editing = createRitualSourceV2Editing(options, initial),
    lock = new Compartment();
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: initial?.source ?? head + "note words",
      extensions: [
        basicSetup({ foldGutter: false }),
        editing.extension,
        lock.of(EditorState.readOnly.of(false)),
      ],
    }),
  });
  views.push(view);
  return {
    view,
    editing,
    client,
    options,
    requests,
    lock,
    deactivate() {
      current = false;
    },
    reply(index = requests.length - 1) {
      const work = requests[index];
      work.resolve(
        structuredClone(
          processRitualSourceV2Work({
            id: index + 1,
            source: work.source,
            identities: work.identities,
          }),
        ),
      );
    },
  };
}

describe("real CodeMirror source v2 session lifecycle", () => {
  it("restores initial ownership before the first passive worker request and preserves raw bytes", async () => {
    const raw = head.replaceAll("\n", "\r\n") + "note words\r\n";
    const f = fixture({
      source: raw,
      identities: [{ at: head.length + 4, id: "Person0000000001" }],
    });
    await Promise.resolve();
    expect(ritualSourceIdentities(f.view.state)).toEqual([
      { at: head.length + 4, id: "Person0000000001" },
    ]);
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(1);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    expect(f.options.onSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceBuffer: raw.replace(/\r\n?/g, "\n") }),
      false,
    );
    expect(f.view.state.doc.toString()).not.toContain("note#");
  });

  it("captures edits synchronously, applies minimal IDs and avoids metadata-triggered parse loops", async () => {
    const f = fixture();
    await Promise.resolve();
    f.view.focus();
    f.view.dispatch({
      changes: { from: f.view.state.doc.length, insert: " edited" },
    });
    expect(f.options.onSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ sourceBuffer: head + "note words edited" }),
      true,
    );
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(1);
    f.reply();
    await Promise.resolve();
    expect(f.view.state.doc.toString()).toMatch(
      /note#[A-Za-z0-9]{16} words edited/,
    );
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(f.requests).toHaveLength(1);
    expect(f.options.onError).not.toHaveBeenCalled();
  });

  it("invalidates read-only transitions and rejects old replies", async () => {
    const f = fixture();
    await Promise.resolve();
    vi.advanceTimersByTime(200);
    f.view.dispatch({
      effects: f.lock.reconfigure(EditorState.readOnly.of(true)),
    });
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).not.toHaveBeenCalled();
    f.view.dispatch({
      effects: f.lock.reconfigure(EditorState.readOnly.of(false)),
    });
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
  });

  it("does not start background work after destruction or an account change", async () => {
    for (const stop of ["destroy", "account"]) {
      const f = fixture({
        source: head + "note words",
        identities: [{ at: head.length + 4, id: "Person0000000001" }],
      });
      if (stop === "destroy") {
        f.view.destroy();
        views.splice(views.indexOf(f.view), 1);
      } else f.deactivate();
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      expect(f.requests).toHaveLength(0);
      if (stop === "destroy") expect(f.client.dispose).toHaveBeenCalledTimes(1);
      else
        expect(ritualSourceIdentities(f.view.state)).toEqual([
          { at: head.length + 4, id: "Person0000000001" },
        ]);
    }
  });

  it("preserves synchronously initialized ownership through immediate edits", async () => {
    const f = fixture({
      source: head + "note words",
      identities: [{ at: head.length + 4, id: "Person0000000001" }],
    });
    f.view.dispatch({
      changes: { from: f.view.state.doc.length, insert: "!" },
    });
    await Promise.resolve();
    expect(ritualSourceIdentities(f.view.state)).toEqual([
      { at: head.length + 4, id: "Person0000000001" },
    ]);
  });
});
