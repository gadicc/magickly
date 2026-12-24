import { history, redoDepth, undo } from "@codemirror/commands";
import {
  Compartment,
  EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ritualSourceIdentityHistory } from "./ritualSourceIdentities";
import { RITUAL_SOURCE_V2_MAX_BYTES } from "./ritualSourceIdentityContract";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { ritualSourceV2Folding } from "./ritualSourceV2Folding";
import {
  type RitualSourceV2Flush,
  type RitualSourceV2HandoffCheck,
  RitualSourceV2Session,
  type RitualSourceV2Validated,
} from "./ritualSourceV2Session";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
} from "./ritualSourceV2Work";

const head = "//- magickli-ritual-pug 2\n";
function fixture(source = head + "note words") {
  vi.useFakeTimers();
  const requests: {
    source: string;
    identities: Parameters<typeof processRitualSourceV2Work>[0]["identities"];
    resolve(result: RitualSourceV2Result): void;
    reject(error: Error): void;
  }[] = [];
  const client = {
    request: vi.fn(
      (source, identities) =>
        new Promise<RitualSourceV2Result>((resolve, reject) =>
          requests.push({ source, identities, resolve, reject }),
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
  const lock = new Compartment();
  const host = {
    state: EditorState.create({
      doc: source,
      extensions: [
        history(),
        ritualSourceIdentityHistory,
        ritualSourceV2Folding(),
        lock.of(EditorState.readOnly.of(false)),
      ],
    }),
    composing: false,
    compositionStarted: false,
    hasFocus: true,
    dispatch(spec: TransactionSpec) {
      const transaction = this.state.update(spec);
      this.state = transaction.state;
      if (transaction.docChanged) session.changed();
      else if (transaction.selection) session.selectionChanged();
    },
  };
  const session = new RitualSourceV2Session(host, options);
  return {
    session,
    host,
    client,
    options,
    requests,
    setReadOnly(value: boolean) {
      host.dispatch({
        effects: lock.reconfigure(EditorState.readOnly.of(value)),
      });
      session.refresh();
    },
    undo() {
      undo({
        state: host.state,
        dispatch(transaction) {
          host.state = transaction.state;
          session.changed(true);
        },
      });
    },
    switchAccount: () => {
      current = false;
      session.refresh();
    },
    reply(index = requests.length - 1) {
      const r = requests[index];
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
  };
}
afterEach(() => vi.useRealTimers());

describe("source v2 editor session", () => {
  it("does not cancel an in-flight Save for a caret-only change", async () => {
    const f = fixture();
    const saving = f.session.flush();
    const invalidations = f.client.invalidate.mock.calls.length;
    f.host.dispatch({ selection: { anchor: 1 } });
    expect(f.client.invalidate.mock.calls.length).toBe(invalidations);
    f.reply();
    expect((await saving).kind).toBe("valid");
    f.session.destroy();
  });

  it("reports snapshot callback errors without stopping later edit capture", async () => {
    const f = fixture();
    f.options.onSnapshot.mockImplementationOnce(() => {
      throw Error("draft callback failed");
    });
    expect(() =>
      f.host.dispatch({
        changes: { from: f.host.state.doc.length, insert: " edited" },
      }),
    ).not.toThrow();
    expect(f.options.onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "draft callback failed" }),
    );
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    expect(f.client.dispose).not.toHaveBeenCalled();
    f.session.destroy();
  });

  it("reports background adoption failures and permits a caret-triggered retry", async () => {
    const f = fixture();
    f.options.onValidated.mockImplementationOnce(() => {
      throw Error("background callback failed");
    });
    f.session.refresh();
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    await Promise.resolve();
    expect(f.options.onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "background callback failed" }),
    );
    f.host.dispatch({ selection: { anchor: 1 } });
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(2);
    f.reply();
    await Promise.resolve();
    expect(f.options.onStatus).toHaveBeenLastCalledWith("valid");
    f.session.destroy();
  });

  it("defers a writing reply that arrives after blur, then retries after focus", async () => {
    const f = fixture();
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " edited" },
    });
    vi.advanceTimersByTime(200);
    f.host.hasFocus = false;
    f.reply();
    await Promise.resolve();
    expect(f.host.state.doc.toString()).not.toContain("note#");
    f.host.hasFocus = true;
    f.host.dispatch({ selection: { anchor: 1 } });
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(f.host.state.doc.toString()).toContain("note#");
    f.session.destroy();
  });

  it("recovers after an oversized edit without terminating the worker", async () => {
    const f = fixture(head + "note " + "x".repeat(RITUAL_SOURCE_V2_MAX_BYTES));
    expect(await f.session.flush()).toEqual({ kind: "invalid" });
    expect(f.requests).toHaveLength(0);
    expect(f.client.dispose).not.toHaveBeenCalled();
    f.host.dispatch({
      changes: { from: head.length + 15, to: f.host.state.doc.length },
    });
    const saving = f.session.flush();
    f.reply();
    expect((await saving).kind).toBe("valid");
    expect(f.client.dispose).not.toHaveBeenCalled();
    f.session.destroy();
  });

  it("keeps the worker alive when a host adoption callback throws", async () => {
    const f = fixture();
    f.options.onValidated.mockImplementationOnce(() => {
      throw Error("host adoption failed");
    });
    const rejected = expect(f.session.flush()).rejects.toThrow(
      "host adoption failed",
    );
    f.reply();
    await rejected;
    expect(f.client.dispose).not.toHaveBeenCalled();
    const saving = f.session.flush();
    f.reply();
    expect((await saving).kind).toBe("valid");
    f.session.destroy();
  });

  it("reports busy guards separately and discards a reply during read-only", async () => {
    const f = fixture();
    f.host.compositionStarted = true;
    expect(await f.session.flush()).toEqual({
      kind: "busy",
      reason: "composition",
    });
    f.host.compositionStarted = false;
    const saving = f.session.flush();
    f.setReadOnly(true);
    f.reply();
    expect((await saving).kind).toBe("busy");
    expect(await f.session.flush()).toEqual({
      kind: "busy",
      reason: "read-only",
    });
    expect(f.options.onValidated).not.toHaveBeenCalled();
    f.setReadOnly(false);
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    f.session.destroy();
  });

  it("keeps untouched recovered raw bytes and saved buffers through passive refreshes", async () => {
    const raw = head.replaceAll("\n", "\r\n") + "note words\r\n";
    const f = fixture(raw);
    let retained = raw;
    f.options.onSnapshot.mockImplementation((snapshot, sourceChanged) => {
      if (sourceChanged) retained = snapshot.sourceBuffer;
    });
    f.session.refresh();
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(retained).toBe(raw);
    expect(f.options.onSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceIdentities: expect.any(Array) }),
      false,
    );
    const saving = f.session.flush();
    f.reply();
    const checked = await saving;
    expect(checked.kind).toBe("valid");
    if (checked.kind !== "valid") throw Error("Expected valid snapshot");
    const again = processRitualSourceV2Work({
      id: 99,
      source: checked.value.snapshot.sourceBuffer,
      identities: checked.value.snapshot.sourceIdentities,
    });
    expect(
      again.ok && readRitualSourceV2Document(again.projection.documentJson),
    ).toEqual(checked.value.document);
    f.setReadOnly(true);
    f.setReadOnly(false);
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(retained).toBe(raw);
    expect(f.host.state.doc.toString()).not.toMatch(/note#/);
    f.session.destroy();
  });

  it("writes deferred IDs only after a real edit and preserves Redo after Undo", async () => {
    const f = fixture();
    f.host.dispatch({ selection: { anchor: head.length + 4 } });
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " edited" },
    });
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    const deferredSource = f.host.state.doc.toString();
    expect(deferredSource).not.toContain("note#");
    f.host.dispatch({ selection: { anchor: 0 } });
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(f.host.state.doc.toString()).toContain("note#");
    f.undo();
    const before = redoDepth(f.host.state);
    expect(before).toBeGreaterThan(0);
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    f.host.dispatch({ selection: { anchor: 1 } });
    vi.advanceTimersByTime(200);
    expect(f.host.state.doc.toString()).toBe(deferredSource);
    expect(redoDepth(f.host.state)).toBe(before);
    f.session.destroy();
  });

  it("reconciles an omitted compositionend when the host's live flags clear", async () => {
    const f = fixture();
    f.session.compositionChanged(true);
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " typed" },
    });
    f.session.reconcileComposition();
    vi.advanceTimersByTime(200);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    f.session.destroy();
  });

  it("debounces edits, captures raw buffers immediately and adopts one checked model without a parse loop", async () => {
    const f = fixture();
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " one" },
    });
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " two" },
    });
    expect(f.options.onSnapshot).toHaveBeenCalledTimes(2);
    expect(f.client.request).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(1);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    expect(f.options.onStatus).toHaveBeenLastCalledWith("valid");
    expect(f.host.state.doc.toString()).toMatch(
      /note#[A-Za-z0-9]{16} words one two/,
    );
    expect(f.options.onValidated.mock.calls[0][0].snapshot.sourceBuffer).toBe(
      f.host.state.doc.toString(),
    );
    vi.advanceTimersByTime(1000);
    expect(f.requests).toHaveLength(1);
    f.session.destroy();
  });

  it("rejects stale buffers and old-account replies even if cancellation is ineffective", async () => {
    const f = fixture();
    f.session.refresh();
    vi.advanceTimersByTime(200);
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: "!" },
    });
    f.reply(0);
    await Promise.resolve();
    expect(f.options.onValidated).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    f.switchAccount();
    f.reply(1);
    await Promise.resolve();
    expect(f.options.onValidated).not.toHaveBeenCalled();
    f.session.destroy();
  });

  it("retains IME input immediately and resumes after CM clears compositionend flags", async () => {
    const f = fixture();
    f.host.composing = f.host.compositionStarted = true;
    f.session.compositionChanged(true);
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: "\ud800" },
    });
    expect(f.options.onSnapshot.mock.calls.at(-1)![0].sourceBuffer).toContain(
      "\ud800",
    );
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(0);
    f.host.dispatch({
      changes: {
        from: f.host.state.doc.length - 1,
        to: f.host.state.doc.length,
        insert: " text",
      },
    });
    f.session.compositionChanged(false);
    f.host.composing = f.host.compositionStarted = false;
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(1);
    f.reply();
    await Promise.resolve();
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    f.session.destroy();
  });

  it("flushes exact current source and hints without injecting ID text at Save", async () => {
    const f = fixture();
    const source = f.host.state.doc.toString();
    const saving = f.session.flush();
    f.reply();
    const checked = await saving;
    expect(
      checked.kind === "valid" ? checked.value.snapshot.sourceBuffer : null,
    ).toBe(source);
    expect(
      checked.kind === "valid" ? checked.value.snapshot.sourceIdentities : [],
    ).toHaveLength(1);
    expect(f.host.state.doc.toString()).toBe(source);
    f.session.destroy();
  });

  it("blocks saving invalid source and preserves the raw input", async () => {
    const f = fixture(head + "note(incomplete=");
    const saving = f.session.flush();
    f.reply();
    expect(await saving).toEqual({ kind: "invalid" });
    expect(f.options.onStatus).toHaveBeenLastCalledWith("invalid");
    expect(f.host.state.doc.toString()).toBe(head + "note(incomplete=");
    expect(f.options.onValidated).not.toHaveBeenCalled();
    f.session.destroy();
  });

  it("ignores aborts, reports terminal failures and destroys all scheduled work", async () => {
    const f = fixture();
    const aborted = f.session.flush();
    f.requests[0].reject(new DOMException("superseded", "AbortError"));
    expect(await aborted).toEqual({ kind: "busy", reason: "superseded" });
    expect(f.options.onStatus).not.toHaveBeenCalledWith("unavailable");
    const failed = f.session.flush();
    f.requests[1].reject(Error("worker failed"));
    expect(await failed).toEqual({ kind: "unavailable" });
    expect(f.options.onStatus).toHaveBeenLastCalledWith("unavailable");
    expect(f.client.dispose).toHaveBeenCalledTimes(1);
    f.session.refresh();
    vi.advanceTimersByTime(200);
    expect(f.requests).toHaveLength(2);
    f.session.destroy();
    f.session.changed();
    f.session.refresh();
    vi.advanceTimersByTime(1000);
    expect(f.requests).toHaveLength(2);
  });
});

describe("projection holds, separate from input capture", () => {
  it("refuses duplicate owners and keeps capture active while ordinary checks are held", async () => {
    const f = fixture(),
      held = f.session.holdProjection()!;
    expect(held).not.toBeNull();
    expect(f.session.holdProjection()).toBeNull();
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " edited" },
    });
    expect(f.options.onSnapshot).toHaveBeenCalledTimes(1);
    expect(f.options.onSnapshot.mock.calls[0][0].sourceBuffer).toContain(
      " edited",
    );
    await vi.advanceTimersByTimeAsync(200);
    expect(f.client.request).not.toHaveBeenCalled();
    expect(await f.session.flush()).toEqual({
      kind: "busy",
      reason: "inactive",
    });
    f.session.destroy();
  });
  it("refuses an ordinary result already resolving when a hold is acquired", async () => {
    const f = fixture(),
      dispatch = vi.spyOn(f.host, "dispatch"),
      work = f.session.flush();
    f.reply();
    const held = f.session.holdProjection()!;
    expect(await work).toEqual({ kind: "busy", reason: "superseded" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(f.options.onValidated).not.toHaveBeenCalled();
    held.release();
    f.session.destroy();
  });
  it("rechecks the hold after strict adoption before any projection dispatch", async () => {
    const f = fixture(),
      dispatch = vi.spyOn(f.host, "dispatch");
    let held: ReturnType<typeof f.session.holdProjection>;
    f.options.adopt = (json) => {
      held = f.session.holdProjection();
      return readRitualSourceV2Document(json);
    };
    const work = f.session.flush();
    f.reply();
    expect(await work).toEqual({ kind: "busy", reason: "superseded" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(held!).not.toBeNull();
    f.session.destroy();
  });
  it("returns exact original snapshot and owned base identities as data without dispatch or validated echo", async () => {
    const f = fixture(),
      held = f.session.holdProjection()!,
      before = f.host.state,
      dispatch = vi.spyOn(f.host, "dispatch");
    const check = held.check();
    f.reply();
    const result = await check;
    expect(result.kind).toBe("prepared");
    if (result.kind !== "prepared") throw Error("Expected checked source");
    expect(result.value.observed.document).toBe(before.doc);
    expect(result.value.observed.sourceBuffer).toBe(before.doc.toString());
    expect(result.value.projection.sourceIdentities).toHaveLength(1);
    expect(result.value.observed.sourceIdentities).toEqual([]);
    const repeated = processRitualSourceV2Work({
      id: 99,
      source: result.value.projection.sourceBuffer,
      identities: result.value.projection.sourceIdentities,
    });
    expect(repeated.ok).toBe(true);
    if (!repeated.ok) throw Error("Expected projection roundtrip");
    expect(
      readRitualSourceV2Document(repeated.projection.documentJson),
    ).toEqual(result.value.document);
    // @ts-expect-error Unapplied projection must not become adopted Save authority.
    const adopted: RitualSourceV2Validated = result.value;
    void adopted;
    // @ts-expect-error Handoff checks cannot be passed as ordinary Save flushes.
    const flush: () => Promise<RitualSourceV2Flush> = held.check;
    void flush;
    const prepared: RitualSourceV2HandoffCheck = result;
    void prepared;

    expect(result.value.document.nodes[0].kind).toBe("element");
    expect(f.host.state).toBe(before);
    expect(dispatch).not.toHaveBeenCalled();
    expect(f.options.onSnapshot).not.toHaveBeenCalled();
    expect(f.options.onValidated).not.toHaveBeenCalled();
    expect(f.options.onStatus).not.toHaveBeenCalledWith("valid");
    f.session.destroy();
  });
  it("keeps later input captured and refuses the older held snapshot", async () => {
    const f = fixture(),
      held = f.session.holdProjection()!,
      check = held.check();
    f.host.dispatch({
      changes: { from: f.host.state.doc.length, insert: " final input" },
    });
    f.reply();
    expect(await check).toEqual({ kind: "busy", reason: "superseded" });
    expect(f.options.onSnapshot).toHaveBeenCalledTimes(1);
    expect(f.options.onValidated).not.toHaveBeenCalled();
    expect(f.host.state.doc.toString()).toContain(" final input");
    f.session.destroy();
  });
  it("makes the release tick passive, then resumes ordinary deferred materialization on caret movement", async () => {
    const f = fixture(),
      raw = f.host.state.doc.toString(),
      held = f.session.holdProjection()!;
    f.session.changed();
    held.release();
    await vi.advanceTimersByTimeAsync(200);
    f.reply();
    await Promise.resolve();
    expect(f.host.state.doc.toString()).toBe(raw);
    expect(f.options.onValidated).toHaveBeenCalledTimes(1);
    f.host.dispatch({ selection: { anchor: 0 } });
    await vi.advanceTimersByTimeAsync(200);
    f.reply();
    await Promise.resolve();
    expect(f.host.state.doc.toString()).not.toBe(raw);
    expect(f.options.onValidated).toHaveBeenCalledTimes(2);
    f.session.destroy();
  });
  it("does not let an old release or check interfere with a later hold", async () => {
    const f = fixture(),
      old = f.session.holdProjection()!;
    old.release();
    const active = f.session.holdProjection()!;
    old.release();
    expect(await old.check()).toEqual({ kind: "busy", reason: "superseded" });
    expect(await f.session.flush()).toEqual({
      kind: "busy",
      reason: "inactive",
    });
    const check = active.check();
    f.reply();
    expect((await check).kind).toBe("prepared");
    f.session.destroy();
  });
  it("supersedes an already-resolving held check when the next check starts", async () => {
    const f = fixture(),
      held = f.session.holdProjection()!,
      first = held.check();
    f.reply();
    const second = held.check();
    f.reply();
    expect(await first).toEqual({ kind: "busy", reason: "superseded" });
    expect((await second).kind).toBe("prepared");
    f.session.destroy();
  });
  it("refuses held work after release, actor replacement and destruction", async () => {
    for (const action of ["release", "replace", "destroy"] as const) {
      const f = fixture(),
        held = f.session.holdProjection()!,
        check = held.check();
      if (action === "release") held.release();
      else if (action === "replace") f.switchAccount();
      else f.session.destroy();
      f.reply();
      expect(await check).toEqual({
        kind: "busy",
        reason: action === "release" ? "superseded" : "inactive",
      });
      if (action === "destroy") expect(f.session.holdProjection()).toBeNull();
      f.session.destroy();
    }
  });
  it("preserves composition and read-only guards without sending held work", async () => {
    for (const reason of ["composition", "read-only"] as const) {
      const f = fixture(),
        held = f.session.holdProjection()!;
      if (reason === "composition") f.host.composing = true;
      else f.setReadOnly(true);
      expect(await held.check()).toEqual({ kind: "busy", reason });
      expect(f.client.request).not.toHaveBeenCalled();
      f.session.destroy();
    }
  });
  it("refuses malformed returned base hints without dispatching them", async () => {
    const f = fixture(),
      held = f.session.holdProjection()!,
      check = held.check();
    const r = f.requests[0],
      result = processRitualSourceV2Work({
        id: 1,
        source: r.source,
        identities: r.identities,
      });
    if (!result.ok) throw Error("Expected compiled fixture");
    r.resolve({
      ...result,
      projection: {
        ...result.projection,
        baseIdentities: [{ id: "bad", from: -1, to: 0 }] as never,
      },
    });
    expect(await check).toEqual({ kind: "unavailable" });
    expect(f.options.onValidated).not.toHaveBeenCalled();
    expect(f.client.dispose).toHaveBeenCalledTimes(1);
    expect(f.options.onStatus).toHaveBeenCalledWith("unavailable");
    expect(f.options.onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Ritual source worker identity mismatch",
      }),
    );
    f.session.destroy();
  });
});
