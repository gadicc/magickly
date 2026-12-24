// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { Editor } from "@tiptap/core";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import golden from "./fixtures/ritualMessageV1.json";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import type {
  RitualEditorVisualInputV2,
  RitualEditorVisualPortsV2,
} from "./ritualEditorHostV2Session";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { captureRitualVisualRecovery } from "./ritualVisualRecovery";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import { prepareRitualVisualV2Restore } from "./ritualVisualV2Mount";
import { checkRitualVisualV2Save } from "./ritualVisualV2Save";
import { readRitualVisualV2Snapshot } from "./ritualVisualV2Transactions";
import { createSemanticDraftStore } from "./semanticDraftStore";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";
import type { SqlRitualWriteResult } from "./sqlWriteContract";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  const failures: unknown[] = [];
  for (const fn of cleanups.splice(0)) {
    try {
      await fn();
    } catch (error) {
      failures.push(error);
    }
  }
  document.body.replaceChildren();
  if (failures.length === 1) throw failures[0];
  if (failures.length)
    throw new AggregateError(failures, "Visual fixture cleanup failed");
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}
async function fixture(
  config: {
    pending?: boolean;
    newerHead?: boolean;
    documentJson?: string;
  } = {},
) {
  const documentJson =
    config.documentJson ??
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
    });
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: config.newerHead ? 2 : 1,
    title: "Synthetic visual save",
    documentJson,
  };
  const temporary = new Editor({
      extensions: createRitualVisualV2EditorExtensions(),
      content: semanticV2ToTiptap(parseRitualSemanticV2Json(documentJson)!),
    }),
    recovery = captureRitualVisualRecovery(temporary.state.doc)!;
  temporary.destroy();
  const namespace = "magickli-harness-visual-publication:" + base.ritualId;
  const db = createSemanticDraftStore<SemanticDraftV2>(
    namespace,
    (row) => readSemanticDraftV2(row, row.ownerId, row.ritualId),
    { retainOnConfirm: () => true, rejectStaleSaves: true },
  );
  const oldP = {
    version: 4 as const,
    kind: "save" as const,
    operationId: createUuidV7(),
    expectedActorId: base.ownerId,
    ritualId: base.ritualId,
    expectedRevisionId: config.newerHead ? createUuidV7() : base.baseRevisionId,
    expectedVersion: 1,
    title: "Earlier sealed title",
    source: documentJson,
  };
  await db.saveSemanticDraft({
    ...base,
    baseVersion: config.pending ? 1 : base.baseVersion,
    baseRevisionId: config.pending
      ? oldP.expectedRevisionId
      : base.baseRevisionId,
    sourceBuffer: "stale invalid source cache",
    sourceIdentities: [],
    sourceDialect: "pug-v2",
    sourceDirty: false,
    sourceConflict: false,
    visualRecovery: recovery,
    pending: config.pending ? oldP : null,
    updatedAt: 1,
  });
  let current = true,
    accepted = false,
    editor: Editor | null = null,
    response: ReturnType<typeof deferred<SqlRitualWriteResult>> | null = null;
  let saveGate: ReturnType<typeof deferred<void>> | null = null,
    confirmGate: ReturnType<typeof deferred<void>> | null = null;
  const parent = document.createElement("div");
  document.body.append(parent);
  const writer = new RitualDraftWriterV2(namespace, {
    request: async (_n, _o, cb) => cb({}),
  });
  let core: RitualEditorHostSessionV2;
  const store = {
    namespace,
    load: db.loadSemanticDraft,
    save: vi.fn(async (row: SemanticDraftV2) => {
      if (saveGate) {
        const own = saveGate;
        saveGate = null;
        await own.promise;
      }
      return db.saveSemanticDraft(row);
    }),
    confirm: vi.fn(
      async (receipt: Parameters<typeof db.confirmSemanticSave>[0]) => {
        if (confirmGate) {
          const own = confirmGate;
          confirmGate = null;
          await own.promise;
        }
        return db.confirmSemanticSave(receipt);
      },
    ),
    clear: db.clearSemanticDraftIfUnchanged,
  };
  const violations: unknown[] = [];
  const transport = {
    save: vi.fn<RitualEditorVisualPortsV2["transport"]["save"]>(
      async (request) => {
        const stored = (await db.loadSemanticDraft(
          base.ownerId,
          base.ritualId,
        )) as SemanticDraftV2;
        try {
          expect(stored?.pending).toStrictEqual(request);
        } catch (error) {
          // sendPending deliberately catches transport failures. Keep a separate
          // assertion outside that boundary so unknown outcomes cannot hide it.
          violations.push(error);
          throw error;
        }
        if (response) return response.promise;
        return accepted
          ? {
              ok: true,
              replayed: false,
              ritualId: base.ritualId,
              revisionId: config.newerHead
                ? base.baseRevisionId
                : createUuidV7(),
              version: request.expectedVersion + 1,
              updatedAt: "2026-11-19T00:00:00.000Z",
            }
          : {
              ok: false,
              code: "UNAVAILABLE",
              message: "Synthetic unknown outcome",
              retryable: true,
            };
      },
    ),
  };
  const changed = vi.fn();
  const ports: RitualEditorVisualPortsV2 = {
    store,
    transport,
    print: vi.fn(async () => {
      throw Error("No Pug printing");
    }),
    createParser: vi.fn(() => {
      throw Error("No source parser");
    }),
    createWriter: () => writer,
    operationId: createUuidV7,
    now: () => 1,
    async prepareVisual(raw, _signal, scope) {
      const loaded = prepareRitualVisualV2Restore(raw, {
        element: parent,
        label: "Synthetic visual publication",
        current: scope,
        onUpdate() {
          core.captureVisual(input());
        },
      });
      if (loaded.status !== "ready") return null;
      editor = loaded.editor;
      const snap = readRitualVisualV2Snapshot(editor.state);
      return {
        restoredAs: loaded.restoredAs,
        documentJson:
          snap.status === "valid" ? JSON.stringify(snap.document) : null,
        canActivate: loaded.canActivate,
        activate: loaded.activate,
        dispose: loaded.dispose,
      };
    },
  };
  core = new RitualEditorHostSessionV2(
    base,
    ports,
    { current: () => current, changed },
    true,
  );
  function input(
    title = core.view.liveTitle ?? base.title,
  ): RitualEditorVisualInputV2 {
    const c = inspectRitualVisualV2Capture(editor!.state);
    return {
      title,
      rawJson: c.rawJson,
      recovery: c.recovery,
      validation: c.validation,
      durability: c.durability,
      documentJson: c.document ? JSON.stringify(c.document) : null,
    };
  }
  const gates: ReturnType<typeof deferred<void>>[] = [];
  cleanups.push(async () => {
    for (const g of gates) g.resolve();
    await core.dispose();
    expect(violations).toEqual([]);
  });
  await core.start();
  return {
    core,
    base,
    ports,
    store,
    transport,
    changed,
    writer,
    input,
    oldP,
    get editor() {
      return editor!;
    },
    get row() {
      return db.loadSemanticDraft(
        base.ownerId,
        base.ritualId,
      ) as Promise<SemanticDraftV2>;
    },
    drain: () => writer.run(async () => {}),
    flush: () => checkRitualVisualV2Save(editor!.view, () => current),
    accept() {
      accepted = true;
    },
    deferResponse() {
      response = deferred<SqlRitualWriteResult>();
      return response;
    },
    holdSave() {
      const g = deferred<void>();
      gates.push(g);
      saveGate = g;
      return g;
    },
    holdConfirm() {
      const g = deferred<void>();
      gates.push(g);
      confirmGate = g;
      return g;
    },
    replace() {
      current = false;
    },
    acceptedResult(version = 2): Extract<SqlRitualWriteResult, { ok: true }> {
      return {
        ok: true,
        replayed: false,
        ritualId: base.ritualId,
        revisionId: createUuidV7(),
        version,
        updatedAt: "2026-11-19T00:00:00.000Z",
      };
    },
  };
}
it("publishes strict semantic JSON directly with exact pending durable before HTTP and protocol-only visual confirmation", async () => {
  const f = await fixture();
  f.accept();
  const doc = f.editor.state.doc;
  expect(await f.core.saveVisual(f.flush)).toBe("saved");
  expect(f.transport.save).toHaveBeenCalledTimes(1);
  const request = f.transport.save.mock.calls[0][0];
  expect(request.source).toBe(f.input().documentJson);
  expect(f.store.save).toHaveBeenCalledTimes(1);
  expect(await f.row).toMatchObject({ baseVersion: 2, pending: null });
  expect(f.editor.state.doc).toBe(doc);
  expect(f.core.view.unsaved).toBe(false);
  expect(f.ports.print).not.toHaveBeenCalled();
  expect(f.ports.createParser).not.toHaveBeenCalled();
});
it("retains newer complete visual edits beside a sealed in-flight request without replacing PM on acknowledgement", async () => {
  const f = await fixture(),
    response = f.deferResponse();
  const saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  f.editor.view.dispatch(f.editor.state.tr.insertText(" newer", 7));
  const newer = f.editor.state.doc;
  await f.drain();
  expect(JSON.parse((await f.row).pending!.source)).toEqual(
    JSON.parse(f.base.documentJson),
  );
  response.resolve(f.acceptedResult());
  expect(await saving).toBe("saved");
  const row = await f.row;
  expect(row.visualRecovery?.editorJson).toContain("newer");
  expect(row.pending).toBeNull();
  expect(row.baseVersion).toBe(2);
  expect(f.editor.state.doc).toBe(newer);
  expect(f.core.view.unsaved).toBe(true);
  expect(f.store.save).toHaveBeenCalledTimes(2);
});
it("acknowledges the durable row without stamping newer lag raw or title durable", async () => {
  const f = await fixture(),
    response = f.deferResponse(),
    saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  const raw = JSON.parse(f.input().rawJson!);
  raw.content[0].attrs.id = null;
  f.core.captureVisual({
    ...f.input("Memory title during lag"),
    rawJson: JSON.stringify(raw),
    durability: "lag",
    validation: "busy",
    documentJson: null,
    recovery: null,
  });
  const liveSequence = f.core.view.sequence;
  response.resolve(f.acceptedResult());
  expect(await saving).toBe("saved");
  expect(f.core.view).toMatchObject({
    phase: "editing",
    sequence: liveSequence,
    durableSequence: 0,
    unsaved: true,
    liveTitle: "Memory title during lag",
  });
  expect((await f.row).title).toBe(f.base.title);
  expect((await f.row).pending).toBeNull();
  expect((await f.row).baseVersion).toBe(2);
  expect(f.store.save).toHaveBeenCalledTimes(1);
  f.core.captureVisual(f.input());
  await f.drain();
  expect((await f.row).title).toBe("Memory title during lag");
  expect(f.core.view.durableSequence).toBe(f.core.view.sequence);
});
it("retries the exact unresolved operation while current visual content is invalid and retains that raw", async () => {
  const f = await fixture();
  expect(await f.core.saveVisual(f.flush)).toBe("pending");
  const request = structuredClone(f.transport.save.mock.calls[0][0]);
  f.editor.view.dispatch(f.editor.state.tr.delete(2, 7));
  await f.drain();
  expect(f.core.view.visualInput?.validation).toBe("invalid");
  f.accept();
  expect(await f.core.retryPending()).toBe("saved");
  expect(f.transport.save.mock.calls[1][0]).toEqual(request);
  expect(f.editor.state.doc.textContent).toBe("");
  expect(f.core.view.unsaved).toBe(true);
  expect((await f.row).visualRecovery?.editorJson).not.toContain("Words");
  expect((await f.row).pending).toBeNull();
});
it("retries a loaded older operation before reconciling its newer loaded server head", async () => {
  const f = await fixture({ pending: true, newerHead: true });
  f.accept();
  expect(await f.core.retryPending()).toBe("saved");
  expect(f.transport.save.mock.calls[0][0]).toEqual(f.oldP);
  expect((await f.row).baseVersion).toBe(2);
  expect((await f.row).pending).toBeNull();
});
it("retains an oversized memory title and its warning after acknowledgement, then stores correction at the new base", async () => {
  const f = await fixture(),
    response = f.deferResponse(),
    saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  f.core.updateVisualTitle("x".repeat(40_001));
  response.resolve(f.acceptedResult());
  expect(await saving).toBe("saved");
  expect(f.core.view).toMatchObject({
    phase: "editing",
    issue: "draft-limit",
    liveTitle: "x".repeat(40_001),
    durableSequence: 0,
    sequence: 1,
    unsaved: true,
  });
  expect((await f.row).title).toBe(f.base.title);
  expect((await f.row).baseVersion).toBe(2);
  f.core.updateVisualTitle("Corrected");
  await f.drain();
  expect((await f.row).title).toBe("Corrected");
  expect((await f.row).baseVersion).toBe(2);
  expect(f.core.view.issue).toBeNull();
});
it("drains an accepted pending write on disposal without sending HTTP", async () => {
  const f = await fixture(),
    gate = f.holdSave(),
    saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.store.save).toHaveBeenCalled());
  const closing = f.core.dispose();
  gate.resolve();
  await closing;
  expect(await saving).toBe("inactive");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect(JSON.parse((await f.row).pending!.source)).toEqual(
    JSON.parse(f.base.documentJson),
  );
});
it("confirms actual durable recovery after disposal when confirmation was already accepted", async () => {
  const f = await fixture();
  f.accept();
  const gate = f.holdConfirm(),
    saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.store.confirm).toHaveBeenCalled());
  const closing = f.core.dispose();
  gate.resolve();
  await closing;
  expect(await saving).toBe("inactive");
  expect((await f.row).baseVersion).toBe(2);
  expect((await f.row).pending).toBeNull();
});
it("denies a proof whose doc changed in the delivered Promise gap and sends no request", async () => {
  const f = await fixture();
  const flush = () => {
    const proof = f.flush();
    proof.then(() =>
      f.editor.view.dispatch(f.editor.state.tr.insertText(" gap", 7)),
    );
    return proof;
  };
  expect(await f.core.saveVisual(flush)).toBe("busy");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect((await f.row).pending).toBeNull();
});
it("denies fresh invalid and composing visual Save before generating or sending a pending operation", async () => {
  const f = await fixture();
  f.editor.view.dispatch(f.editor.state.tr.delete(2, 7));
  expect(await f.core.saveVisual(f.flush)).toBe("invalid");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect((await f.row).pending).toBeNull();
  const g = await fixture();
  g.editor.view.dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  expect(await g.core.saveVisual(g.flush)).toBe("busy");
  expect(g.transport.save).not.toHaveBeenCalled();
  expect((await g.row).pending).toBeNull();
});
it("seals the latest title while awaiting the visual proof without replaying an older title", async () => {
  const f = await fixture();
  f.accept();
  const proof = await f.flush(),
    gate = deferred<void>();
  const saving = f.core.saveVisual(async () => {
    await gate.promise;
    return proof;
  });
  f.core.updateVisualTitle("Latest title during proof");
  gate.resolve();
  expect(await saving).toBe("saved");
  expect(f.transport.save.mock.calls[0][0].title).toBe(
    "Latest title during proof",
  );
  expect((await f.row).title).toBe("Latest title during proof");
});
it("retains pending intent for export and sends no HTTP when pending storage fails", async () => {
  const f = await fixture();
  f.store.save.mockRejectedValueOnce(Error("Synthetic quota failure"));
  expect(await f.core.saveVisual(f.flush)).toBe("local-error");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect((await f.row).pending).toBeNull();
  const exported = JSON.parse(f.core.exportJson());
  expect(exported.pending).toBeNull();
  expect(exported.pendingIntent.kind).toBe("save");
  expect(exported.liveVisual.rawJson).toContain("Words");
});
it("records server truth without clearing a local-write pause or replacing failed newer visual memory", async () => {
  const f = await fixture(),
    response = f.deferResponse(),
    saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  f.store.save.mockRejectedValueOnce(Error("Synthetic failed newer frame"));
  f.editor.view.dispatch(f.editor.state.tr.insertText(" failed newer", 7));
  await f.drain();
  expect(f.core.view.phase).toBe("local-error");
  response.resolve(f.acceptedResult());
  expect(await saving).toBe("local-error");
  expect(f.core.view).toMatchObject({
    phase: "local-error",
    issue: "local-write",
    writable: false,
    unsaved: true,
  });
  expect((await f.row).baseVersion).toBe(2);
  expect((await f.row).pending).toBeNull();
  expect((await f.row).visualRecovery?.editorJson).not.toContain(
    "failed newer",
  );
  expect(JSON.parse(f.core.exportJson()).liveVisual.rawJson).toContain(
    "failed newer",
  );
});
it("returns the first acknowledged result independently when its notification starts a second visual Save", async () => {
  const f = await fixture();
  f.accept();
  let second: Promise<string> | null = null,
    started = false;
  f.changed.mockImplementation(() => {
    if (
      !started &&
      f.core.view.phase === "editing" &&
      f.transport.save.mock.calls.length === 1
    ) {
      started = true;
      f.core.updateVisualTitle("Second visual Save");
      second = f.core.saveVisual(f.flush);
    }
  });
  expect(await f.core.saveVisual(f.flush)).toBe("saved");
  await vi.waitFor(() => expect(second).not.toBeNull());
  expect(await second).toBe("saved");
  expect(f.transport.save.mock.calls[1][0].expectedVersion).toBe(2);
  expect(f.transport.save.mock.calls[1][0].operationId).not.toBe(
    f.transport.save.mock.calls[0][0].operationId,
  );
  expect((await f.row).baseVersion).toBe(3);
  expect((await f.row).title).toBe("Second visual Save");
});
it("does not create pending after actor replacement during an awaited visual proof", async () => {
  const f = await fixture(),
    gate = deferred<void>(),
    proof = await f.flush(),
    saving = f.core.saveVisual(async () => {
      await gate.promise;
      return proof;
    });
  f.replace();
  gate.resolve();
  expect(await saving).toBe("inactive");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect((await f.row).pending).toBeNull();
});
it("refuses a locally preserved title above the SQL title limit without discarding it", async () => {
  const f = await fixture();
  f.core.updateVisualTitle("x".repeat(501));
  await f.drain();
  expect(await f.core.saveVisual(f.flush)).toBe("invalid");
  expect(f.transport.save).not.toHaveBeenCalled();
  expect((await f.row).title).toBe("x".repeat(501));
  expect((await f.row).pending).toBeNull();
  expect(f.core.view.liveTitle).toBe("x".repeat(501));
});

it("publishes participant settings, address identity and all MF2 variants from actual visual state", async () => {
  const settings = createEnglishParticipantSettings({
    title: "Soror",
    preset: "they",
  });
  const documentJson = JSON.stringify({
    format: "magickli-ritual",
    version: 2,
    nodes: [
      {
        kind: "element",
        id: "Decl000000000001",
        tag: "declareParticipant",
        attrs: { role: "candidate", locale: "en", settings },
      },
      {
        kind: "element",
        id: "Addr000000000001",
        tag: "person",
        attrs: {
          role: "candidate",
          form: "address",
          label: "Candidate",
          authoredTitle: "Soror",
          sourceLocale: "en",
        },
      },
      {
        kind: "element",
        id: "Msgg000000000001",
        tag: "message",
        attrs: { message: golden.message },
      },
    ],
  });
  const f = await fixture({ documentJson });
  f.accept();
  expect(await f.core.saveVisual(f.flush)).toBe("saved");
  const saved = JSON.parse(f.transport.save.mock.calls[0][0].source);
  expect(
    saved.nodes.find((n: { tag: string }) => n.tag === "declareParticipant")
      .attrs.settings,
  ).toStrictEqual(settings);
  expect(
    saved.nodes.find((n: { tag: string }) => n.tag === "person"),
  ).toMatchObject({
    id: "Addr000000000001",
    attrs: { role: "candidate", form: "address", authoredTitle: "Soror" },
  });
  expect(
    saved.nodes.find((n: { tag: string }) => n.tag === "message").attrs.message,
  ).toStrictEqual(golden.message);
  expect(f.ports.print).not.toHaveBeenCalled();
  expect(f.ports.createParser).not.toHaveBeenCalled();
});

it("acknowledges a sealed operation without claiming oversized actual PM recovery durable", async () => {
  const f = await fixture(),
    response = f.deferResponse(),
    saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.transport.save).toHaveBeenCalled());
  const text = "x".repeat(4 * 1024 * 1024 - 100);
  const large = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [{ kind: "text", text }],
    }),
  )!;
  expect(large).not.toBeNull();
  f.editor.commands.setContent(semanticV2ToTiptap(large));
  expect(f.core.view.visualInput?.durability).toBe("capacity");
  const accepted = f.acceptedResult();
  response.resolve(accepted);
  expect(await saving).toBe("saved");
  expect(f.core.view).toMatchObject({
    phase: "editing",
    issue: "draft-limit",
    sequence: 1,
    durableSequence: 0,
    unsaved: true,
  });
  const exportedRaw = JSON.parse(f.core.exportJson()).liveVisual.rawJson;
  expect(exportedRaw.length).toBeGreaterThan(4 * 1024 * 1024);
  expect(exportedRaw).toBe(f.input().rawJson);
  await f.drain();
  const retained = await f.row;
  expect(retained).toMatchObject({
    baseVersion: 2,
    baseRevisionId: accepted.revisionId,
    pending: null,
  });
  expect(retained.visualRecovery?.editorJson).toContain("Words");
  expect(f.store.save).toHaveBeenCalledTimes(1);
  f.editor.commands.setContent(
    semanticV2ToTiptap(parseRitualSemanticV2Json(f.base.documentJson)!),
  );
  await f.drain();
  expect(f.core.view.issue).toBeNull();
  expect(await f.row).toMatchObject({
    baseVersion: 2,
    baseRevisionId: accepted.revisionId,
  });
  expect(f.transport.save).toHaveBeenCalledTimes(1);
  expect(f.core.view.durableSequence).toBe(f.core.view.sequence);
});

it("retains actual PM edits and title input in memory after confirmation locks unsupported recovery", async () => {
  const f = await fixture();
  f.accept();
  const confirm = f.holdConfirm();
  const saving = f.core.saveVisual(f.flush);
  await vi.waitFor(() => expect(f.store.confirm).toHaveBeenCalled());
  const unsupported = { ...(await f.row), future: undefined };
  // Simulate a newer client writing an unsupported raw IDB record. The actual
  // confirmation implementation must retain it and report unsupported.
  const rawStore = createSemanticDraftStore<SemanticDraftV2>(f.store.namespace);
  await rawStore.saveSemanticDraft(unsupported);
  confirm.resolve();
  expect(await saving).toBe("pending");
  expect(f.core.view).toMatchObject({
    phase: "recovery",
    issue: "unsupported",
    writable: false,
  });
  const row = await f.row,
    writes = f.store.save.mock.calls.length;
  expect(f.editor.isEditable).toBe(true);
  f.editor.commands.insertContent(" after terminal recovery");
  expect(f.core.captureTitle("Latest memory-only title")).toBe(true);
  expect(f.core.view.visualInput).toMatchObject({
    title: "Latest memory-only title",
    rawJson: expect.stringContaining("after terminal recovery"),
  });
  const exported = JSON.parse(f.core.exportJson());
  expect(exported.retained).toBeNull();
  expect(exported.retainedRequiresCompatibleEditor).toBe(true);
  expect(exported.liveVisual).toEqual(f.core.view.visualInput);
  expect(exported.liveVisual.rawJson).toContain("after terminal recovery");
  expect(await f.row).toStrictEqual(row);
  expect(row).toStrictEqual(unsupported);
  expect(Object.hasOwn(row, "future")).toBe(true);
  expect(f.store.save).toHaveBeenCalledTimes(writes);
});
