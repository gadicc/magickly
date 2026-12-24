import { EditorState } from "@codemirror/state";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { RitualEditorHostSessionV2 } from "./ritualEditorHostV2Session";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
} from "./ritualSourceIdentities";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";
import { parseRitualSemanticV2Json } from "./semanticV2";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});
async function fixture(
  conflict = true,
  allowVisual = true,
  sourceDirty = true,
) {
  const source = "//- magickli-ritual-pug 2\n";
  const documentJson = '{"format":"magickli-ritual","version":2,"nodes":[]}';
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic conflict",
    documentJson,
  };
  const recovery = Object.freeze({
    format: "magickli-ritual-visual-recovery" as const,
    version: 1 as const,
    editorJson: "synthetic retained Visual \ud800",
  });
  const row: SemanticDraftV2 = {
    ...base,
    sourceBuffer: source,
    sourceIdentities: [],
    sourceDialect: "pug-v2",
    sourceDirty,
    sourceConflict: true,
    visualRecovery: recovery,
    updatedAt: 1,
    pending: {
      version: 4,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: base.ownerId,
      ritualId: base.ritualId,
      expectedRevisionId: base.baseRevisionId,
      expectedVersion: 1,
      title: "Earlier sealed name",
      source: documentJson,
    },
  };
  const writer = new RitualDraftWriterV2(
    "synthetic-conflict:" + base.ritualId,
    {
      request: async (_name, _options, callback) => callback({}),
    },
  );
  const closeWriter = writer.dispose.bind(writer);
  const parser = {
    request: vi.fn(
      async (
        source: string,
        identities: Parameters<
          typeof processRitualSourceV2Work
        >[0]["identities"],
      ) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
    ),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const store = {
    namespace: "magickli-harness-conflict",
    load: async () => (conflict ? structuredClone(row) : undefined),
    save: vi.fn(async (_draft: SemanticDraftV2) => {}),
    confirm: async () => false as const,
    clear: async () => false,
  };
  const ports: RitualSourceHostPortsV2 = {
    store,
    createWriter: () => writer,
    createParser: () => parser,
    print: async () => source,
    operationId: createUuidV7,
    now: () => 1,
    transport: {
      save: vi.fn(async () => {
        throw Error("No publication in this fixture");
      }),
    },
  };
  const core = new RitualEditorHostSessionV2(
    base,
    ports,
    { current: () => true, changed() {} },
    allowVisual,
  );
  cleanups.push(async () => {
    try {
      await core.dispose();
    } catch {}
    await closeWriter();
  });
  await core.start();
  return { core, writer, parser, store, row, recovery, source, documentJson };
}
it.each([false, true])(
  "preserves Core-owned conflict recovery through sanitized Source/title captures (allowVisual=%s)",
  async (allowVisual) => {
    const f = await fixture(true, allowVisual);
    expect(f.core.view.phase).toBe("recovery");
    expect(f.core.view.issue).toBe("surface-conflict");
    expect(f.parser.request).not.toHaveBeenCalled();
    const poisoned = {
      ...f.core.view.capture!,
      sourceBuffer: "new Source \ud800",
      sourceDirty: true,
      sourceConflict: false,
      visualRecovery: { ...f.recovery, editorJson: "untrusted stale extra" },
    };
    f.core.capture(poisoned);
    f.core.captureTitle("Newest title");
    const exported = JSON.parse(f.core.exportJson());
    expect(exported.live).toMatchObject({
      sourceBuffer: "new Source \ud800",
      sourceDirty: true,
      sourceConflict: true,
      title: "Newest title",
      visualRecovery: f.recovery,
    });
    expect(exported.pending).toEqual(f.row.pending);
    expect(exported.retained).toEqual(f.row);
    expect(f.store.save).not.toHaveBeenCalled();
  },
);
it.each([false, true])(
  "refuses matching validation while both forms remain unresolved (allowVisual=%s)",
  async (allowVisual) => {
    const f = await fixture(true, allowVisual);
    const before = f.core.view.capture;
    expect(
      f.core.validated({
        snapshot: captureRitualSourceIdentitySnapshot(
          EditorState.create({
            doc: f.source,
            extensions: ritualSourceIdentityHistory,
          }),
        ),
        document: parseRitualSemanticV2Json(f.documentJson)!,
      }),
    ).toBe(false);
    expect(f.core.view.capture).toBe(before);
    expect(f.core.view.sourceStatus).not.toBe("valid");
  },
);
it("returns one drain promise under parser-triggered recursive disposal", async () => {
  const f = await fixture(false),
    writerDispose = vi.spyOn(f.writer, "dispose");
  let recursive: Promise<void> | undefined;
  f.parser.dispose.mockImplementationOnce(() => {
    recursive = f.core.dispose();
  });
  const closing = f.core.dispose();
  expect(recursive).toBe(closing);
  expect(f.core.dispose()).toBe(closing);
  await closing;
  expect(f.parser.dispose).toHaveBeenCalledTimes(1);
  expect(writerDispose).toHaveBeenCalledTimes(1);
  expect(f.core.view.phase).toBe("disposed");
});
it("shares a synchronous writer-disposal rejection with recursive callers", async () => {
  const f = await fixture(false),
    failure = Error("Synthetic writer close failure");
  let recursive: Promise<void> | undefined;
  f.parser.dispose.mockImplementationOnce(() => {
    recursive = f.core.dispose();
  });
  const dispose = vi.spyOn(f.writer, "dispose").mockImplementationOnce(() => {
    throw failure;
  });
  const closing = f.core.dispose();
  expect(recursive).toBe(closing);
  await expect(closing).rejects.toBe(failure);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(f.core.dispose()).toBe(closing);
});

it.each([false, true])(
  "does not accept a legacy clean-model claim during conflict (allowVisual=%s)",
  async (allowVisual) => {
    const f = await fixture(true, allowVisual);
    const unverified = JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [{ kind: "text", text: "Unverified replacement" }],
    });
    f.core.capture({
      ...f.core.view.capture!,
      documentJson: unverified,
      sourceDirty: false,
    });
    const live = JSON.parse(f.core.exportJson()).live;
    expect(live.documentJson).toBe(f.documentJson);
    expect(live.sourceDirty).toBe(true);
    expect(live.sourceConflict).toBe(true);
    expect(live.visualRecovery).toEqual(f.recovery);
  },
);
it.each([false, true])(
  "marks changed raw Source dirty while retaining the conflicted model (allowVisual=%s)",
  async (allowVisual) => {
    const f = await fixture(true, allowVisual, false);
    f.core.capture({
      ...f.core.view.capture!,
      sourceBuffer: f.source + "note Unchecked",
      sourceDirty: false,
    });
    const live = JSON.parse(f.core.exportJson()).live;
    expect(live.documentJson).toBe(f.documentJson);
    expect(live.sourceBuffer).toContain("Unchecked");
    expect(live.sourceDirty).toBe(true);
    expect(live.sourceConflict).toBe(true);
    expect(live.visualRecovery).toEqual(f.recovery);
  },
);
