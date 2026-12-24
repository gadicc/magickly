import "fake-indexeddb/auto";
import { EditorState } from "@codemirror/state";
import { Schema } from "@tiptap/pm/model";
import { afterEach, expect, it, vi } from "vitest";
import { createRitualRetirementV2Fixture } from "../../tests/fixtures/ritualEditorRetirementV2";
import { RecoveryBlockedError } from "../offline/recovery";
import {
  ownRitualPhysicalSnapshotV2,
  sourcePhysicalSnapshotV2,
  visualPhysicalSnapshotV2,
} from "./ritualPhysicalRecoveryV2";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function fixture() {
  const f = await createRitualRetirementV2Fixture();
  cleanup.push(f.dispose);
  return f;
}
it("preserves proven CRLF and owns identity metadata, otherwise reports normalized text without hints", () => {
  const source = "//- magickli-ritual-pug 2\r\nnote Words\r\n";
  const state = EditorState.create({ doc: source });
  const identities = [{ at: 29, id: "Person0000000001" }];
  const snapshot = sourcePhysicalSnapshotV2(
    state,
    { source, identities },
    null,
  );
  identities[0].at = 0;
  expect(snapshot).toMatchObject({
    text: source,
    lineEndings: "exact",
    identities: [{ at: 29 }],
  });
  expect(Object.isFrozen(snapshot.identities?.[0])).toBe(true);
  expect(
    sourcePhysicalSnapshotV2(
      state,
      { source: source + "stale", identities },
      null,
    ),
  ).toMatchObject({
    text: source.replaceAll("\r\n", "\n"),
    lineEndings: "normalized",
    identities: null,
  });
});
it("keeps overbudget and unusual UTF-16 text byte-for-byte without retaining invalid hints", () => {
  const text = "שלום😀\ud800\u0000" + "x".repeat(4 * 1024 * 1024 + 1);
  const value = ownRitualPhysicalSnapshotV2({
    text,
    encoding: "pug-v2-source",
    identities: [{ at: -1, id: "Person0000000001" }],
    lineEndings: "normalized",
    unsettled: { reason: "composition", domText: "עוד😀", partial: true },
  });
  expect(value.text).toBe(text);
  expect(value.identities).toBeNull();
  expect(value.unsettled).toEqual({
    reason: "composition",
    domText: "עוד😀",
    partial: true,
  });
  expect(Object.isFrozen(value.unsettled)).toBe(true);
});
it("preserves the actual PM tree independently of ritual validity, with a marked text fallback", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "(text|token)*" },
      text: {},
      token: { inline: true, atom: true },
    },
  });
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [
      schema.text("Unparsed שלום"),
      schema.node("token"),
    ]),
  ]);
  expect(visualPhysicalSnapshotV2(doc, null)).toMatchObject({
    text: JSON.stringify(doc.toJSON()),
    encoding: "pm-json",
  });
  vi.spyOn(doc, "toJSON").mockImplementation(() => {
    throw Error("Synthetic codec failure");
  });
  expect(visualPhysicalSnapshotV2(doc, null)).toMatchObject({
    text: "Unparsed שלום\ufffc",
    encoding: "pm-text",
    omittedLeafNodes: true,
  });
});
it("accepts final Source strings after retirement and changes exportability without changing ordinary recovery bytes", async () => {
  const f = await fixture(),
    lease = f.core.leaseSource();
  const ordinary = f.core.exportJson();
  const handle = f.core.captureRetirementRecovery({ captureFailed: true })!;
  expect(f.core.retirementInfo(handle)?.exportable).toBe(false);
  await f.core.dispose();
  const text = "//- magickli-ritual-pug 2\r\nnote newest 😀\r\n";
  expect(
    lease.retainPhysical(
      sourcePhysicalSnapshotV2(
        EditorState.create({ doc: text }),
        { source: text, identities: [] },
        null,
      ),
    ),
  ).toBe(true);
  expect(f.core.retirementInfo(handle)).toEqual({
    status: "blocked",
    exportable: true,
  });
  const exported = f.core.exportRetirementJson(handle);
  expect(exported.complete).toBe(false);
  expect(JSON.parse(exported.json)).toMatchObject({
    version: 3,
    semantic: JSON.parse(ordinary),
    semanticStatus: "stale-capture-failed",
    physical: [{ surface: "source", current: true, text }],
    complete: false,
  });
  expect(f.core.exportJson()).toBe(ordinary);
  await expect(handle.persist()).rejects.toBeInstanceOf(RecoveryBlockedError);
  expect(f.ports.store.save).not.toHaveBeenCalled();
  expect(f.ports.transport.save).not.toHaveBeenCalled();
  expect(f.writer.active).toBe(true);
  await f.core.resolveRetirementRecovery(handle);
  expect(
    lease.retainPhysical(
      sourcePhysicalSnapshotV2(EditorState.create({ doc: text }), null, null),
    ),
  ).toBe(false);
  expect(f.core.retirementInfo(handle)?.exportable).toBe(false);
});
it("releases a clean provisional surface without creating a draft or a permanent recovery obligation", async () => {
  const f = await fixture(),
    lease = f.core.leaseSource(),
    capture = f.core.view.capture!;
  const handle = f.core.captureRetirementRecovery()!;
  expect(handle).not.toBeNull();
  await f.core.dispose();
  expect(
    lease.retainPhysical(
      sourcePhysicalSnapshotV2(
        EditorState.create({ doc: capture.sourceBuffer }),
        {
          source: capture.sourceBuffer,
          identities: capture.sourceIdentities ?? [],
        },
        null,
      ),
    ),
  ).toBe(true);
  await handle.persist();
  expect(f.ports.store.save).not.toHaveBeenCalled();
  expect(await f.row()).toBeUndefined();
  expect(f.writer.active).toBe(false);
  expect(f.core.retirementInfo(handle)?.status).toBe("complete");
});
it("rejects physical delivery from a replaced Source generation", async () => {
  const f = await fixture(),
    old = f.core.leaseSource();
  old.status("unavailable");
  expect(f.core.replaceParser()).toBe(true);
  const next = f.core.leaseSource();
  const snapshot = sourcePhysicalSnapshotV2(
    EditorState.create({ doc: "old physical" }),
    null,
    null,
  );
  expect(old.retainPhysical(snapshot)).toBe(false);
  expect(next.retainPhysical({ ...snapshot, text: "current physical" })).toBe(
    true,
  );
  const handle = f.core.captureRetirementRecovery()!;
  const file = JSON.parse(f.core.exportRetirementJson(handle).json);
  expect(file.physical.map((entry: { text: string }) => entry.text)).toEqual([
    "current physical",
  ]);
});

it("does not retain a clean reconcile load merely because its physical Source mounted", async () => {
  const f = await fixture();
  f.core.captureTitle("Already durable draft");
  await f.writer.run(async () => {});
  await f.core.dispose();
  const { RitualEditorHostSessionV2 } = await import(
    "./ritualEditorHostV2Session"
  );
  const create = vi.spyOn(f.ports, "createWriter");
  const core = new RitualEditorHostSessionV2(
    { ...f.base, baseVersion: 2 },
    f.ports,
    { current: () => true, changed() {} },
    true,
  );
  cleanup.push(() => core.dispose());
  await core.start();
  expect(core.view.phase).toBe("reconcile");
  core.leaseSource();
  expect(core.captureRetirementRecovery()).toBeNull();
  await core.dispose();
  expect(create.mock.results[0].value.active).toBe(false);
});
it("settles a clean provisional surface after writer loss without manufacturing unsaved work", async () => {
  const f = await fixture();
  f.core.leaseSource();
  const handle = f.core.captureRetirementRecovery()!;
  f.lose();
  await vi.waitFor(() => expect(f.writer.active).toBe(false));
  await handle.persist();
  expect(f.core.retirementInfo(handle)?.status).toBe("complete");
  expect(f.ports.store.save).not.toHaveBeenCalled();
});

it("refuses physical delivery once a clean obligation starts releasing its writer", async () => {
  const f = await fixture(),
    lease = f.core.leaseSource();
  const handle = f.core.captureRetirementRecovery()!;
  const dispose = f.writer.dispose.bind(f.writer);
  let finish!: () => void;
  const delayed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const closing = vi
    .spyOn(f.writer, "dispose")
    .mockImplementationOnce(async () => {
      await delayed;
      await dispose();
    });
  const preserving = handle.persist();
  await vi.waitFor(() => expect(closing).toHaveBeenCalledOnce());
  expect(
    lease.retainPhysical(
      sourcePhysicalSnapshotV2(
        EditorState.create({ doc: "too late" }),
        null,
        null,
      ),
    ),
  ).toBe(false);
  finish();
  await preserving;
  expect(f.core.retirementInfo(handle)?.status).toBe("complete");
});

it("closes physical delivery inside the final writer job before its queued successor runs", async () => {
  const f = await fixture(),
    lease = f.core.leaseSource();
  let firstEntered!: () => void,
    finalEntered!: () => void,
    releaseFirst!: () => void,
    releaseFinal!: () => void;
  const first = new Promise<void>((resolve) => {
    firstEntered = resolve;
  });
  const final = new Promise<void>((resolve) => {
    finalEntered = resolve;
  });
  const heldFirst = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const heldFinal = new Promise<void>((resolve) => {
    releaseFinal = resolve;
  });
  vi.mocked(f.ports.store.save)
    .mockImplementationOnce(async (draft) => {
      firstEntered();
      await heldFirst;
      return f.store.saveSemanticDraft(draft);
    })
    .mockImplementationOnce(async (draft) => {
      finalEntered();
      await heldFinal;
      return f.store.saveSemanticDraft(draft);
    });
  f.core.captureTitle("Accepted final content");
  await first;
  const handle = f.core.captureRetirementRecovery()!;
  const preserving = handle.persist();
  releaseFirst();
  await final;
  const late = f.writer.run(async () =>
    lease.retainPhysical(
      sourcePhysicalSnapshotV2(
        EditorState.create({ doc: "late successor data" }),
        null,
        null,
      ),
    ),
  );
  releaseFinal();
  expect(await late).toBe(false);
  await preserving;
  expect(f.core.retirementInfo(handle)?.status).toBe("complete");
});

it.each([
  "settled",
  "unsettled",
  "unknown-hints",
  "settled-divergent",
] as const)(
  "supersedes only a settled older Source cleanup after a new accepted frame (%s)",
  async (kind) => {
    const f = await fixture(),
      lease = f.core.leaseSource();
    const initial = f.core.view.capture!;
    expect(
      lease.retainPhysical({
        text:
          kind === "settled-divergent"
            ? "note Unique physical copy not accepted by Core\n"
            : initial.sourceBuffer,
        encoding: "pug-v2-source",
        identities:
          kind === "unknown-hints" ? null : (initial.sourceIdentities ?? []),
        lineEndings: "exact",
        unsettled:
          kind === "unsettled"
            ? {
                reason: "capture-error",
                domText: "Unsettled physical input",
                partial: true,
              }
            : null,
      }),
    ).toBe(true);
    expect(
      lease.capture({
        ...initial,
        sourceBuffer: `${initial.sourceBuffer}note Later native frame\n`,
        sourceDirty: true,
      }),
    ).toBe(true);
    await f.writer.run(async () => {});
    const durable = structuredClone(await f.row());
    vi.mocked(f.ports.store.save).mockClear();
    const handle = f.core.captureRetirementRecovery()!;
    const file = JSON.parse(f.core.exportRetirementJson(handle).json);
    await f.core.dispose();
    if (kind === "settled") {
      expect(file.complete).toBe(true);
      await expect(handle.persist()).resolves.toBeUndefined();
      expect(f.writer.active).toBe(false);
    } else {
      expect(file.complete).toBe(false);
      await expect(handle.persist()).rejects.toBeInstanceOf(
        RecoveryBlockedError,
      );
      expect(f.writer.active).toBe(true);
      if (kind === "unsettled")
        expect(JSON.stringify(file)).toContain("Unsettled physical input");
      if (kind === "settled-divergent")
        expect(JSON.stringify(file)).toContain(
          "Unique physical copy not accepted by Core",
        );
    }
    expect(f.ports.store.save).not.toHaveBeenCalled();
    expect(await f.row()).toEqual(durable);
  },
);
