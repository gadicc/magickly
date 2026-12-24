// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { RecoveryBlockedError } from "../offline/recovery";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import {
  RitualEditorHostSessionV2,
  type RitualEditorVisualInputV2,
  type RitualEditorVisualPortsV2,
  type RitualSourceHostOptionsV2,
} from "./ritualEditorHostV2Session";
import type { RitualPhysicalSnapshotV2 } from "./ritualPhysicalRecoveryV2";
import { captureRitualVisualRecovery } from "./ritualVisualRecovery";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import { prepareRitualVisualV2Restore } from "./ritualVisualV2Mount";
import * as visualTransactions from "./ritualVisualV2Transactions";
import { readRitualVisualV2Snapshot } from "./ritualVisualV2Transactions";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  document.body.replaceChildren();
});
function model(text = "Words") {
  return parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          tag: "title",
          id: "Head000000000001",
          attrs: { text },
          children: [{ kind: "text", text }],
        },
      ],
    }),
  )!;
}
function rawRecovery(text = "Words", invalid = false) {
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createRitualVisualV2EditorExtensions(),
    content: semanticV2ToTiptap(model(text)),
  });
  const valid = readRitualVisualV2Snapshot(editor.state);
  if (valid.status !== "valid") throw Error("Expected fixture");
  const documentJson = JSON.stringify(valid.document);
  if (invalid) editor.view.dispatch(editor.state.tr.delete(2, 2 + text.length));
  const recovery = captureRitualVisualRecovery(editor.state.doc)!;
  editor.destroy();
  element.remove();
  return { documentJson, recovery };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture(
  config: {
    invalid?: boolean;
    rawText?: string;
    lastValidText?: string;
    owns?: boolean;
    allow?: boolean;
    conflict?: boolean;
    pending?: boolean;
    olderBase?: boolean;
    alternateJson?: boolean;
    mutateOnActivation?: boolean;
    admit?: RitualSourceHostOptionsV2["admit"];
  } = {},
) {
  const valid = rawRecovery(config.lastValidText ?? "Words"),
    raw = rawRecovery(config.rawText ?? "Words", config.invalid);
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic visual draft",
    documentJson: valid.documentJson,
  };
  let current = true,
    row: SemanticDraftV2 = {
      ...base,
      ...(config.olderBase ? { baseVersion: 0 } : {}),
      ...(config.alternateJson
        ? {
            documentJson: JSON.stringify(
              JSON.parse(base.documentJson),
              null,
              2,
            ),
          }
        : {}),
      sourceBuffer: "stale invalid source cache",
      sourceIdentities: [],
      sourceDialect: "pug-v2",
      sourceDirty: false,
      sourceConflict: !!config.conflict,
      visualRecovery: raw.recovery,
      pending: config.pending
        ? {
            version: 4,
            kind: "save",
            expectedActorId: base.ownerId,
            operationId: createUuidV7(),
            ritualId: base.ritualId,
            expectedVersion: config.olderBase ? 0 : base.baseVersion,
            expectedRevisionId: base.baseRevisionId,
            title: "Earlier sealed operation",
            source: base.documentJson,
          }
        : null,
      updatedAt: 1,
    };
  const parent = document.createElement("div");
  document.body.append(parent);
  const loaded: Editor[] = [];
  const writer = new RitualDraftWriterV2("synthetic-visual-" + base.ritualId, {
    request: async (_name, _opts, callback) =>
      callback(config.owns === false ? null : {}),
  });
  const store = {
    namespace: "magickli-harness-visual-core",
    load: vi.fn(async () => structuredClone(row)),
    save: vi.fn(async (draft: SemanticDraftV2) => {
      const checked = readSemanticDraftV2(draft, base.ownerId, base.ritualId);
      if (!checked) throw Error("Invalid whole frame");
      row = checked;
    }),
    confirm: vi.fn(async () => false as const),
    clear: vi.fn(async () => false),
  };
  let session: RitualEditorHostSessionV2;
  let retainPhysical:
    | ((snapshot: RitualPhysicalSnapshotV2) => void)
    | undefined;
  const changed = vi.fn();
  const ports: RitualEditorVisualPortsV2 = {
    store,
    transport: {
      save: vi.fn(async () => {
        throw Error("No publication during visual restore/capture");
      }),
    },
    createWriter: vi.fn(() => writer),
    print: vi.fn(async () => {
      throw Error("No stale source printing");
    }),
    createParser: vi.fn(() => {
      throw Error("No stale source parsing");
    }),
    operationId: createUuidV7,
    now: () => 1,
    prepareVisual: vi.fn(async (recovery, _signal, scope, physical) => {
      retainPhysical = physical;
      const prepared = prepareRitualVisualV2Restore(recovery, {
        element: parent,
        label: "Synthetic visual recovery",
        current: scope,
        ...(config.mutateOnActivation
          ? {
              createEditor(options) {
                const editor = new Editor(options),
                  setEditable = editor.setEditable.bind(editor);
                editor.setEditable = (editable, emitUpdate) => {
                  setEditable(editable, emitUpdate);
                  if (editable)
                    editor.view.dispatch(
                      editor.state.tr.insertText("Activation mutation", 2),
                    );
                };
                return editor;
              },
            }
          : {}),
        onUpdate() {
          session.captureVisualContent(input());
        },
      });
      if (prepared.status !== "ready") return null;
      loaded.push(prepared.editor);
      const snapshot = readRitualVisualV2Snapshot(prepared.editor.state);
      return {
        restoredAs: prepared.restoredAs,
        documentJson:
          snapshot.status === "valid"
            ? JSON.stringify(snapshot.document)
            : null,
        canActivate: prepared.canActivate,
        activate: vi.fn(prepared.activate),
        dispose: vi.fn(prepared.dispose),
      };
    }),
  };
  session = new RitualEditorHostSessionV2(
    base,
    ports,
    {
      current: () => current,
      changed,
      ...(config.admit ? { admit: config.admit } : {}),
    },
    config.allow !== false,
  );
  function input(
    title = session.view.liveTitle ?? base.title,
  ): RitualEditorVisualInputV2 {
    const capture = inspectRitualVisualV2Capture(loaded.at(-1)!.state);
    return {
      title,
      rawJson: capture.rawJson,
      durability: capture.durability,
      validation: capture.validation,
      recovery: capture.recovery,
      documentJson: capture.document ? JSON.stringify(capture.document) : null,
    };
  }
  const drain = () => writer.run(async () => {});
  cleanups.push(() => session.dispose());
  return {
    base,
    changed,
    session,
    ports,
    store,
    writer,
    parent,
    loaded,
    input,
    drain,
    raw,
    valid,
    retainPhysical(snapshot: RitualPhysicalSnapshotV2) {
      if (!retainPhysical) throw Error("Visual has not prepared");
      retainPhysical(snapshot);
    },
    get row() {
      return row;
    },
    set row(value) {
      row = value;
    },
    replace() {
      current = false;
    },
  };
}
it("shares the close promise when actual Visual surface disposal re-enters Core", async () => {
  const f = fixture();
  await f.session.start();
  const surface = await vi.mocked(f.ports.prepareVisual!).mock.results[0].value;
  if (!surface) throw Error("Missing synthetic Visual surface");
  // Call the original implementation, not the same vi.fn through a bound
  // reference (which would count our own delegation as a second port call).
  const disposeSurface = vi.mocked(surface.dispose).getMockImplementation();
  if (!disposeSurface) throw Error("Missing synthetic surface disposer");
  let recursive: Promise<void> | undefined;
  const closeSurface = vi
    .spyOn(surface, "dispose")
    .mockImplementationOnce(() => {
      recursive = f.session.dispose();
      disposeSurface();
    });
  const closeWriter = vi.spyOn(f.writer, "dispose");
  const closing = f.session.dispose();
  expect(recursive).toBe(closing);
  await closing;
  expect(closeSurface).toHaveBeenCalledTimes(1);
  expect(closeWriter).toHaveBeenCalledTimes(1);
  expect(f.loaded[0].isDestroyed).toBe(true);
});
it("proves an actual visual recovery load without parsing or printing stale source", async () => {
  const f = fixture();
  await f.session.start();
  await f.drain();
  expect(f.session.view).toMatchObject({
    phase: "editing",
    mode: "visual",
    visualRestoring: false,
    writable: true,
  });
  expect(f.loaded[0].isEditable).toBe(true);
  expect(f.ports.createParser).not.toHaveBeenCalled();
  expect(f.ports.print).not.toHaveBeenCalled();
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.row.visualRecovery).toEqual(f.raw.recovery);
  f.session.status("unavailable");
  expect(f.session.replaceParser()).toBe(false);
  expect(() => f.session.leaseParser()).toThrow("inactive");
  expect(f.ports.createParser).not.toHaveBeenCalled();

  expect(
    await f.session.save(async () => {
      throw Error("No fake source flush");
    }),
  ).toBe("busy");
  expect(await f.session.retryPending()).toBe("busy");
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});
it("keeps actual invalid raw recovery and the last valid preview until ordinary correction", async () => {
  const f = fixture({ invalid: true });
  await f.session.start();
  expect(f.session.view.visualInput!.validation).toBe("invalid");
  expect(f.session.view.unsaved).toBe(true);
  expect(f.loaded[0].state.doc.textContent).toBe("");
  expect(f.session.document).toEqual(model("Words"));
  f.loaded[0].view.dispatch(f.loaded[0].state.tr.insertText("Fixed", 2));
  await f.drain();
  expect(f.session.view.visualInput!.validation).toBe("valid");
  expect(f.row.documentJson).toContain("Fixed");
  expect(f.row.visualRecovery!.editorJson).toContain("Fixed");
  expect(f.row.sourceBuffer).toBe("stale invalid source cache");
  expect(f.row.sourceDirty).toBe(false);
});
it("derives the valid recovered model from actual PM state instead of keeping stale last-valid JSON", async () => {
  const f = fixture({ rawText: "Recovered", lastValidText: "Words" });
  await f.session.start();
  await f.drain();
  expect(f.session.document).toEqual(model("Recovered"));
  expect(f.row.documentJson).toContain("Recovered");
  expect(f.row.visualRecovery).toEqual(f.raw.recovery);
  expect(f.session.view.unsaved).toBe(true);
  const prepared = await vi.mocked(f.ports.prepareVisual!).mock.results[0]
    .value;
  expect(
    vi.mocked(prepared!.activate).mock.invocationCallOrder[0],
  ).toBeLessThan(f.store.save.mock.invocationCallOrder[0]);
});
it("keeps newer lag and title input in memory without mixing it into an older recovery frame", async () => {
  const f = fixture();
  await f.session.start();
  await f.drain();
  const initial = structuredClone(f.row),
    before = f.store.save.mock.calls.length;
  const ready = f.input(),
    raw = JSON.parse(ready.rawJson!);
  raw.content[0].attrs.id = null;
  f.session.captureVisual({
    ...ready,
    rawJson: JSON.stringify(raw),
    recovery: null,
    durability: "lag",
    validation: "busy",
    documentJson: null,
  });
  f.session.updateVisualTitle("Title during lag");
  await f.drain();
  expect(f.store.save).toHaveBeenCalledTimes(before);
  expect(f.row).toEqual(initial);
  expect(f.session.view.liveTitle).toBe("Title during lag");
  expect(f.session.view.unsaved).toBe(true);
  expect(f.session.view.durableSequence).toBeLessThan(f.session.view.sequence);
  expect(JSON.parse(f.session.exportJson()).liveVisual.rawJson).toBe(
    JSON.stringify(raw),
  );
  f.session.captureVisual({ ...ready, title: "Title during lag" });
  await f.drain();
  expect(f.row).toMatchObject({
    title: "Title during lag",
    sourceDirty: false,
    sourceConflict: false,
    visualRecovery: ready.recovery,
  });
  expect(f.session.view.durableSequence).toBe(f.session.view.sequence);
});
it("refuses a false ready recovery echo and never marks the unmatched raw work clean", async () => {
  const f = fixture();
  await f.session.start();
  const ready = f.input();
  f.session.captureVisual({ ...ready, rawJson: ready.rawJson + " " });
  await f.drain();
  expect(f.session.view.visualInput!.durability).toBe("unrestorable");
  expect(f.session.view.unsaved).toBe(true);
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.row.visualRecovery).toEqual(f.raw.recovery);
});
it("preserves over-limit visual titles in memory and resumes complete-frame storage after correction", async () => {
  const f = fixture();
  await f.session.start();
  const ready = f.input();
  f.session.captureVisual({ ...ready, title: "x".repeat(40_001) });
  await f.drain();
  expect(f.session.view).toMatchObject({
    phase: "editing",
    writable: true,
    issue: "draft-limit",
    liveTitle: "x".repeat(40_001),
  });
  expect(f.row.title).toBe(f.base.title);
  expect(f.store.save).not.toHaveBeenCalled();
  f.session.updateVisualTitle("Corrected title");
  await f.drain();
  expect(f.row.title).toBe("Corrected title");
  expect(f.session.view.issue).toBeNull();
});
it("keeps source-only and conflicting recovery refused before any physical visual preparation", async () => {
  for (const config of [{ allow: false }, { conflict: true }]) {
    const f = fixture(config);
    await f.session.start();
    expect(f.session.view.phase).toBe("recovery");
    expect(f.ports.prepareVisual).not.toHaveBeenCalled();
    expect(f.ports.createParser).not.toHaveBeenCalled();
    expect(f.store.save).not.toHaveBeenCalled();
  }
});
it("disposes late physical preparation after actor replacement without activation or writes", async () => {
  const f = fixture(),
    gate = deferred(),
    prepare = f.ports.prepareVisual!;
  f.ports.prepareVisual = vi.fn(async (...args: Parameters<typeof prepare>) => {
    const result = await prepare(...args);
    await gate.promise;
    return result;
  });
  const starting = f.session.start();
  await vi.waitFor(() => expect(f.loaded).toHaveLength(1));
  expect(f.loaded[0].isEditable).toBe(false);
  expect(f.session.view.visualRestoring).toBe(true);
  f.replace();
  const closing = f.session.dispose();
  gate.resolve();
  await starting;
  await closing;
  expect(f.loaded[0].isDestroyed).toBe(true);
  expect(f.store.save).not.toHaveBeenCalled();
});
it("keeps occupied visual loads read-only and never activates their prepared editor", async () => {
  const f = fixture({ owns: false });
  await f.session.start();
  expect(f.session.view).toMatchObject({
    phase: "read-only",
    writable: false,
    issue: "ownership",
  });
  expect(f.loaded[0].isEditable).toBe(false);
  expect((f.parent.firstElementChild as HTMLElement).hidden).toBe(true);
  expect((f.parent.firstElementChild as HTMLElement).inert).toBe(true);
  expect(f.store.save).not.toHaveBeenCalled();
});
it("separates actual storage failure from newer visual memory and keeps raw export available", async () => {
  const f = fixture();
  await f.session.start();
  f.store.save.mockRejectedValueOnce(Error("Synthetic quota failure"));
  f.loaded[0].view.dispatch(f.loaded[0].state.tr.insertText(" New", 2));
  await f.drain();
  expect(f.session.view).toMatchObject({
    phase: "local-error",
    issue: "local-write",
    writable: false,
  });
  expect(JSON.parse(f.session.exportJson()).liveVisual.rawJson).toContain(
    "New",
  );
  expect(f.row.visualRecovery).toEqual(f.raw.recovery);
});

it("reports visual preparation failure as projection recovery and retains the row without parser work", async () => {
  const f = fixture(),
    original = structuredClone(f.row);
  f.ports.prepareVisual = vi.fn(async () => {
    throw Error("Synthetic visual preparation failure");
  });
  await f.session.start();
  expect(f.session.view).toMatchObject({
    phase: "recovery",
    issue: "projection",
    visualRestoring: false,
  });
  expect(JSON.parse(f.session.exportJson()).liveVisualUnavailable).toBe(true);
  expect(f.row).toEqual(original);
  expect(f.ports.createParser).not.toHaveBeenCalled();
  expect(f.store.save).not.toHaveBeenCalled();
});
it("rejects unsupported raw schema without substituting the last valid model", async () => {
  const f = fixture(),
    original = structuredClone(f.row);
  f.row = {
    ...f.row,
    visualRecovery: {
      ...f.row.visualRecovery!,
      editorJson: JSON.stringify({
        type: "doc",
        content: [{ type: "futureUnknownNode" }],
      }),
    },
  };
  const raw = f.row.visualRecovery!.editorJson;
  await f.session.start();
  expect(f.session.view).toMatchObject({
    phase: "recovery",
    issue: "projection",
  });
  expect(f.loaded).toHaveLength(0);
  expect(f.row.visualRecovery!.editorJson).toBe(raw);
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.session.document).toEqual(
    parseRitualSemanticV2Json(original.documentJson),
  );
});

it("preserves an unresolved operation verbatim beside newer complete visual frames and lag", async () => {
  const f = fixture({ pending: true });
  const pending = structuredClone(f.row.pending);
  await f.session.start();
  expect(f.session.view.phase).toBe("pending");
  const editor = f.loaded[0];
  editor.view.dispatch(editor.state.tr.insertText(" newer", 7));
  await f.drain();
  expect(f.row.pending).toEqual(pending);
  const newest = structuredClone(f.row);
  f.session.captureVisual({
    ...f.input("Memory only"),
    rawJson: '{"type":"doc","content":[]}',
    recovery: null,
    durability: "lag",
    validation: "busy",
    documentJson: null,
  });
  await f.drain();
  expect(f.row).toEqual(newest);
  expect(JSON.parse(f.session.exportJson()).pending).toEqual(pending);
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});
it("drains an accepted complete visual frame after immediate disposal", async () => {
  const f = fixture();
  await f.session.start();
  f.session.updateVisualTitle("Accepted before disposal");
  await f.session.dispose();
  expect(f.row.title).toBe("Accepted before disposal");
  expect(f.row.visualRecovery).toEqual(f.raw.recovery);
  expect(f.loaded[0].isDestroyed).toBe(true);
});

it("owns recovery envelopes independently of the caller's mutable capture", async () => {
  const f = fixture();
  await f.session.start();
  const ready = f.input();
  const recovery = { ...ready.recovery! };
  f.session.captureVisual({ ...ready, title: "Owned envelope", recovery });
  recovery.editorJson = "mutated outside coordinator";
  await f.drain();
  expect(f.row.visualRecovery?.editorJson).toBe(ready.rawJson);
  expect(f.session.view.visualInput?.recovery?.editorJson).toBe(ready.rawJson);
  expect(
    JSON.parse(f.session.exportJson()).liveVisual.recovery.editorJson,
  ).toBe(ready.rawJson);
});
it("does not start physical preparation after the restore notification disposes its generation", async () => {
  const f = fixture();
  f.changed.mockImplementation(() => {
    if (f.session.view.visualRestoring) void f.session.dispose();
  });
  await f.session.start();
  expect(f.ports.prepareVisual).not.toHaveBeenCalled();
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.session.view.phase).toBe("disposed");
});

it("keeps oversized actual PM state in memory with a capacity warning and no stale whole-frame write", async () => {
  const f = fixture();
  await f.session.start();
  const text = "x".repeat(4 * 1024 * 1024 - 100);
  const large = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [{ kind: "text", text }],
    }),
  )!;
  expect(large).not.toBeNull();
  f.loaded[0].commands.setContent(semanticV2ToTiptap(large));
  await f.drain();
  expect(f.session.view.visualInput).toMatchObject({
    // The current metadata decoder has the same cap and therefore marks
    // this oversized actual tree invalid; capacity remains the distinct cause.
    validation: "invalid",
    durability: "capacity",
  });
  expect(f.session.view.issue).toBe("draft-limit");
  expect(f.row.visualRecovery).toEqual(f.raw.recovery);
  expect(f.store.save).not.toHaveBeenCalled();
  expect(JSON.parse(f.session.exportJson()).liveVisual.rawJson).toContain(text);
  f.session.updateVisualTitle("Title while raw is too large");
  await f.drain();
  expect(f.store.save).not.toHaveBeenCalled();
  f.loaded[0].commands.setContent(semanticV2ToTiptap(model("Fixed")));
  await f.drain();
  expect(f.session.view.issue).toBeNull();
  expect(f.row.title).toBe("Title while raw is too large");
});
it("supersedes a cached ready frame after snapshot inspection fails before a title change", async () => {
  const f = fixture();
  await f.session.start();
  const before = structuredClone(f.row);
  const spy = vi
    .spyOn(visualTransactions, "readRitualVisualV2Snapshot")
    .mockImplementation(() => {
      throw Error("Synthetic inspection failure");
    });
  try {
    const editor = f.loaded[0];
    editor.view.dispatch(editor.state.tr.insertText("newer ", 2));
    expect(f.session.view.visualInput?.durability).toBe("unavailable");
    expect(f.session.view.visualInput?.rawJson).toContain("newer ");
    f.session.updateVisualTitle("Title after inspection failure");
    await f.drain();
    expect(f.row).toEqual(before);
    expect(f.store.save).not.toHaveBeenCalled();
    expect(JSON.parse(f.session.exportJson()).liveVisual.title).toBe(
      "Title after inspection failure",
    );
  } finally {
    spy.mockRestore();
  }
});
it.each(["local-error", "read-only", "reconcile"] as const)(
  "preserves the primary %s reason during later capacity input",
  async (phase) => {
    const f = fixture({
      owns: phase !== "read-only",
      olderBase: phase === "reconcile",
    });
    await f.session.start();
    if (phase === "local-error") {
      f.store.save.mockRejectedValueOnce(Error("Synthetic disk failure"));
      f.session.updateVisualTitle("Fails to store");
      await f.drain();
    }
    const issue = f.session.view.issue;
    f.session.captureVisual({
      ...f.input(),
      rawJson: '{"large":true}',
      recovery: null,
      durability: "capacity",
      validation: "unavailable",
      documentJson: null,
    });
    expect(f.session.view).toMatchObject({ phase, issue });
  },
);
it("does not rewrite a semantically identical recovery model with different JSON spelling", async () => {
  const f = fixture({ alternateJson: true });
  await f.session.start();
  await f.drain();
  expect(f.session.view).toMatchObject({ sequence: 0, durableSequence: 0 });
  expect(f.store.save).not.toHaveBeenCalled();
});
it("uses the shared lock identity and leaves a base-conflicting physical recovery hidden and inert", async () => {
  const f = fixture({ olderBase: true });
  await f.session.start();
  expect(f.ports.createWriter).toHaveBeenCalledWith(
    "magickli:ritual-editor-v2:" +
      JSON.stringify([f.store.namespace, f.base.ownerId, f.base.ritualId]),
  );
  expect(f.session.view).toMatchObject({
    phase: "reconcile",
    issue: "base-conflict",
  });
  expect(f.loaded[0].isEditable).toBe(false);
  expect((f.parent.firstElementChild as HTMLElement).hidden).toBe(true);
  expect((f.parent.firstElementChild as HTMLElement).inert).toBe(true);
  expect(f.store.save).not.toHaveBeenCalled();
});
it("exports retained recovery and pending metadata explicitly when the live raw cannot be serialized", async () => {
  const f = fixture({ pending: true });
  await f.session.start();
  f.session.captureVisual({
    ...f.input(),
    rawJson: null,
    recovery: null,
    durability: "unavailable",
    validation: "unavailable",
    documentJson: null,
  });
  const exported = JSON.parse(f.session.exportJson());
  expect(exported).toMatchObject({
    version: 2,
    mode: "visual",
    liveVisualUnavailable: true,
    pending: f.row.pending,
    pendingIntent: null,
    retained: f.row,
  });
});
it("releases its writer even if the visual dispose adapter throws", async () => {
  const f = fixture();
  const prepare = f.ports.prepareVisual!;
  f.ports.prepareVisual = async (...args) => {
    const p = await prepare(...args);
    return (
      p && {
        ...p,
        dispose() {
          p.dispose();
          throw Error("Synthetic cleanup failure");
        },
      }
    );
  };
  await f.session.start();
  await f.session.dispose();
  expect(f.writer.active).toBe(false);
  expect(f.loaded[0].isDestroyed).toBe(true);
});
it("cleans the prepared destination when its activation guard throws", async () => {
  const f = fixture();
  const prepare = f.ports.prepareVisual!;
  f.ports.prepareVisual = async (...args) => {
    const p = await prepare(...args);
    return (
      p && {
        ...p,
        canActivate() {
          throw Error("Synthetic guard failure");
        },
      }
    );
  };
  await f.session.start();
  expect(f.session.view.phase).toBe("recovery");
  expect(f.loaded[0].isDestroyed).toBe(true);
  expect(f.parent.children).toHaveLength(0);
});
it("destroys the activated surface if the initial editing notification fails", async () => {
  const f = fixture();
  f.changed.mockImplementation(() => {
    if (f.session.view.phase !== "loading") throw Error("Synthetic UI failure");
  });
  await expect(f.session.start()).resolves.toBeUndefined();
  expect(f.session.view.phase).toBe("recovery");
  expect(f.loaded[0].isDestroyed).toBe(true);
  expect(f.parent.children).toHaveLength(0);
  await f.session.dispose();
  expect(f.writer.active).toBe(false);
});

it("keeps the capacity axis when a supplied valid status lacks decodable semantic JSON", async () => {
  const f = fixture();
  await f.session.start();
  f.session.captureVisual({
    ...f.input(),
    durability: "capacity",
    recovery: null,
    documentJson: null,
  });
  expect(f.session.view.visualInput).toMatchObject({
    validation: "unavailable",
    durability: "capacity",
  });
  expect(f.session.view.issue).toBe("draft-limit");
  expect(f.store.save).not.toHaveBeenCalled();
});
it("preserves an older unresolved operation beside visual edits when the loaded server head is newer", async () => {
  const f = fixture({ pending: true, olderBase: true });
  const pending = structuredClone(f.row.pending);
  await f.session.start();
  expect(f.session.view.phase).toBe("pending");
  f.session.updateVisualTitle("Newer local title at unresolved base");
  await f.drain();
  expect(f.row.pending).toEqual(pending);
  expect(f.row.baseVersion).toBe(0);
  expect(f.ports.transport.save).not.toHaveBeenCalled();
});

it("refuses an actual checked mount's activation-time content mutation before a title can replay stale recovery", async () => {
  const f = fixture({ mutateOnActivation: true });
  const original = structuredClone(f.row);
  await f.session.start();
  expect(f.session.view).toMatchObject({
    phase: "recovery",
    issue: "projection",
  });
  expect(f.loaded[0].isDestroyed).toBe(true);
  expect(f.parent.children).toHaveLength(0);
  f.session.updateVisualTitle("Title after refused activation");
  await f.session.dispose();
  expect(f.row).toEqual(original);
  expect(f.store.save).not.toHaveBeenCalled();
});

it("routes a stable title handler through Core's actual mode and preserves latest PM input", async () => {
  const f = fixture(),
    titleInput = (title: string) => f.session.captureTitle(title);
  await f.session.start();
  const editor = f.loaded[0];
  editor.commands.insertContent(" later visual input");
  const doc = editor.state.doc,
    input = f.input();
  expect(titleInput("Title from an earlier render")).toBe(true);
  expect(editor.state.doc).toBe(doc);
  expect(f.session.view.visualInput).toMatchObject({
    ...input,
    title: "Title from an earlier render",
  });
  await f.drain();
  expect(f.row.title).toBe("Title from an earlier render");
  expect(f.row.visualRecovery?.editorJson).toBe(input.rawJson);
  expect(f.ports.print).not.toHaveBeenCalled();
});

it("a stale visual content callback cannot roll back a title edit", async () => {
  const f = fixture();
  await f.session.start();
  const oldTitle = f.input().title;
  f.session.captureTitle("New visual title");
  // Pause only this fixture callback to exercise the delayed content delivery.
  const capture = vi
    .spyOn(f.session, "captureVisualContent")
    .mockReturnValue(false);
  f.loaded[0].commands.insertContent(" latest content");
  const content = { ...f.input(), title: oldTitle };
  capture.mockRestore();
  expect(f.session.view.visualInput!.rawJson).not.toBe(content.rawJson);
  expect(f.session.captureVisualContent(content)).toBe(true);
  expect(f.session.view.visualInput).toMatchObject({
    title: "New visual title",
    rawJson: content.rawJson,
  });
  await f.drain();
  expect(f.row.title).toBe("New visual title");
  expect(f.row.visualRecovery?.editorJson).toBe(content.rawJson);
});
it.each(["lag", "capacity"] as const)(
  "title input stays memory-only during visual %s",
  async (durability) => {
    const f = fixture();
    await f.session.start();
    f.session.captureVisual({
      ...f.input(),
      durability,
      recovery: null,
      validation: "busy",
      documentJson: null,
    });
    const issue = f.session.view.issue,
      writes = f.store.save.mock.calls.length;
    expect(f.session.captureTitle("Memory title")).toBe(true);
    expect(f.session.view.visualInput).toMatchObject({
      title: "Memory title",
      durability,
    });
    expect(f.session.view.issue).toBe(issue);
    await f.drain();
    expect(f.store.save).toHaveBeenCalledTimes(writes);
  },
);

it("visual captures retain only declared input fields", async () => {
  const f = fixture();
  await f.session.start();
  const input = {
    ...f.input(),
    title: "Changed name",
    extraMetadata: "omit this",
  };
  expect(f.session.captureVisual(input)).toBe(true);
  await f.drain();
  const exported = JSON.parse(f.session.exportJson());
  expect(Object.hasOwn(f.session.view.visualInput!, "extraMetadata")).toBe(
    false,
  );
  expect(Object.hasOwn(exported.liveVisual, "extraMetadata")).toBe(false);
  expect(exported.retained).toStrictEqual(f.row);
  expect(exported.retained.visualRecovery).toBeTruthy();
  expect(Object.hasOwn(exported, "retainedRequiresCompatibleEditor")).toBe(
    false,
  );
});

it("does not invent an undurable edit when a read-only load re-derives a different valid model", async () => {
  const f = fixture({
    owns: false,
    lastValidText: "Previous model",
    rawText: "Actual durable recovery",
  });
  await f.session.start();
  expect(f.session.view).toMatchObject({
    phase: "read-only",
    sequence: 0,
    durableSequence: 0,
  });
  expect(JSON.stringify(f.session.document)).toContain(
    "Actual durable recovery",
  );
  expect(f.store.save).not.toHaveBeenCalled();
});

it.each([true, false])(
  "checks restored visual recovery admission before making the actual view editable (%s)",
  async (accepted) => {
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async (context) => {
        expect(context).toEqual({
          kind: "restored",
          ownerId: f.base.ownerId,
          ritualId: f.base.ritualId,
        });
        expect(f.loaded.at(-1)?.isEditable).toBe(false);
        return accepted;
      },
    );
    const f = fixture({ admit });
    const original = structuredClone(f.row);
    await f.session.start();
    expect(admit).toHaveBeenCalledTimes(1);
    expect(f.session.view).toMatchObject({
      phase: accepted ? "editing" : "recovery",
      issue: accepted ? null : "upgrade-operation",
    });
    expect(f.row).toEqual(original);
    expect(f.store.clear).not.toHaveBeenCalled();
    if (!accepted) expect(f.loaded.at(-1)?.isDestroyed).toBe(true);
  },
);

it.each(["read-only", "base-conflict"] as const)(
  "does not invoke visual admission for %s recovery",
  async (failure) => {
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => true,
    );
    const f = fixture({
      admit,
      ...(failure === "read-only" ? { owns: false } : { olderBase: true }),
    });
    await f.session.start();
    expect(admit).not.toHaveBeenCalled();
    expect(f.session.view.phase).not.toBe("editing");
  },
);

it.each([false, "throw"] as const)(
  "refuses changed visual restoration before activation or persistence (%s)",
  async (response) => {
    const admit = vi.fn<NonNullable<RitualSourceHostOptionsV2["admit"]>>(
      async () => {
        if (response === "throw")
          throw Error("Synthetic admission unavailable");
        return false;
      },
    );
    const f = fixture({ admit, rawText: "Changed", lastValidText: "Words" });
    const original = structuredClone(f.row);
    await f.session.start();
    expect(admit).toHaveBeenCalledExactlyOnceWith({
      kind: "restored",
      ownerId: f.base.ownerId,
      ritualId: f.base.ritualId,
    });
    expect(f.session.view).toMatchObject({
      phase: "recovery",
      issue: response === "throw" ? "handoff" : "upgrade-operation",
    });
    expect(f.loaded.at(-1)?.isDestroyed).toBe(true);
    expect(f.row).toEqual(original);
    expect(f.store.save).not.toHaveBeenCalled();
    expect(f.store.clear).not.toHaveBeenCalled();
  },
);

it("retains overbudget actual Visual input through retirement without storing a stale frame", async () => {
  const f = fixture();
  await f.session.start();
  const before = structuredClone(f.row),
    rawJson = '{"synthetic":"memory only"}';
  f.session.captureVisual({
    ...f.input(),
    rawJson,
    recovery: null,
    durability: "capacity",
    validation: "unavailable",
    documentJson: null,
  });
  const handle = f.session.captureRetirementRecovery()!;
  await f.session.dispose();
  await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
  expect(f.writer.active).toBe(true);
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.row).toEqual(before);
  expect(JSON.parse(f.session.exportJson()).liveVisual.rawJson).toBe(rawJson);
  // Explicitly release the test's terminal handle; no production resolution UI yet.
  await f.writer.dispose();
});

it("creates no retirement warning for an occupied Visual load whose initial projection is still pending", async () => {
  const f = fixture({ owns: false }),
    gate = deferred(),
    prepare = f.ports.prepareVisual!;
  f.ports.prepareVisual = vi.fn(async (...args: Parameters<typeof prepare>) => {
    const result = await prepare(...args);
    await gate.promise;
    return result;
  });
  const starting = f.session.start();
  await vi.waitFor(() => expect(f.loaded).toHaveLength(1));
  expect(f.session.view.visualRestoring).toBe(true);
  expect(f.session.view.sequence).toBe(f.session.view.durableSequence);
  expect(f.session.captureRetirementRecovery()).toBeNull();
  const closing = f.session.dispose();
  gate.resolve();
  await starting;
  await closing;
  expect(f.loaded[0].isDestroyed).toBe(true);
  expect(f.store.save).not.toHaveBeenCalled();
});

it.each(["redundant", "divergent"] as const)(
  "exports exact unrestorable Visual bytes after considering a %s settled physical copy",
  async (kind) => {
    const f = fixture();
    // Harness-only release of an intentionally blocked original writer.
    cleanups.push(() => f.writer.dispose());
    await f.session.start();
    const current = f.input(),
      durable = structuredClone(f.row);
    const rawJson = `${current.rawJson} `;
    const physicalText =
      kind === "redundant"
        ? rawJson
        : '{"unique":"Divergent physical PM copy שלום"}';
    f.retainPhysical({
      text: physicalText,
      encoding: "pm-json",
      identities: null,
      lineEndings: "exact",
      unsettled: null,
    });
    expect(f.session.captureVisual({ ...current, rawJson })).toBe(true);
    expect(f.session.view.visualInput!.durability).toBe("unrestorable");
    await f.drain();
    expect(JSON.parse(f.session.exportJson()).liveVisual.rawJson).toBe(rawJson);
    const handle = f.session.captureRetirementRecovery()!;
    const file = JSON.parse(f.session.exportRetirementJson(handle).json);
    expect(file.semantic.liveVisual.rawJson).toBe(rawJson);
    expect(file.semantic.liveVisual.durability).toBe("unrestorable");
    if (kind === "redundant") {
      expect(file.physical.some((entry) => entry.surface === "visual")).toBe(
        false,
      );
    } else {
      expect(file.complete).toBe(false);
      expect(
        file.physical.find((entry) => entry.surface === "visual").text,
      ).toBe(physicalText);
    }
    await f.session.dispose();
    await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
    expect(f.writer.active).toBe(true);
    expect(f.store.save).not.toHaveBeenCalled();
    expect(f.row).toEqual(durable);
  },
);
