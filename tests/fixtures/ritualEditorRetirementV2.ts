import "fake-indexeddb/auto";
import { EditorState } from "@codemirror/state";
import Dexie from "dexie";
import { expect, vi } from "vitest";
import { RitualDraftWriterV2 } from "../../src/doc/ritualDraftWriterV2";
import { RitualEditorHostSessionV2 } from "../../src/doc/ritualEditorHostV2Session";
import { ritualEditorWriterNameV2 } from "../../src/doc/ritualEditorWriterNameV2";
import { printRitualPugV2 } from "../../src/doc/ritualPugV2";
import type {
  RitualSourceHostBaseV2,
  RitualSourceHostPortsV2,
} from "../../src/doc/ritualSourceHostV2Contract";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
} from "../../src/doc/ritualSourceIdentities";
import { processRitualSourceV2Work } from "../../src/doc/ritualSourceV2Work";
import { createSemanticDraftV2Store } from "../../src/doc/semanticDraftV2";
import { parseRitualSemanticV2Json } from "../../src/doc/semanticV2";
import { createUuidV7 } from "../../src/lib/ids";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
export async function createRitualRetirementV2Fixture(
  overrides: Partial<RitualSourceHostBaseV2> = {},
) {
  const namespace = `magickli-semantic-editor-v2:${createUuidV7()}`,
    store = createSemanticDraftV2Store(namespace),
    writers: RitualDraftWriterV2[] = [];
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic retirement",
    documentJson: '{"format":"magickli-ritual","version":2,"nodes":[]}',
    ...overrides,
  };
  const loss = deferred();
  const response =
    deferred<
      Awaited<ReturnType<RitualSourceHostPortsV2["transport"]["save"]>>
    >();
  const createWriter = (name: string) => {
    const writer = new RitualDraftWriterV2(name, {
      request: async (_name, _options, callback) =>
        Promise.race([
          callback({}),
          loss.promise.then(() => {
            throw new Error("Synthetic lock loss");
          }),
        ]),
    });
    writers.push(writer);
    return writer;
  };
  const ports: RitualSourceHostPortsV2 = {
    store: {
      namespace,
      load: store.loadSemanticDraft,
      save: vi.fn(store.saveSemanticDraft),
      confirm: store.confirmSemanticSave,
      confirmAndRead: vi.fn(store.confirmSemanticSaveAndRead),
      clear: store.clearSemanticDraftIfUnchanged,
    },
    transport: { save: vi.fn(async () => response.promise) },
    print: async (json) => printRitualPugV2(parseRitualSemanticV2Json(json)!),
    createWriter,
    createParser: () => ({
      request: async (source, identities) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
      invalidate() {},
      dispose: vi.fn(),
    }),
    operationId: vi.fn(createUuidV7),
    now: () => 1,
  };
  const changed = vi.fn(),
    core = new RitualEditorHostSessionV2(
      base,
      ports,
      { current: () => true, changed },
      true,
    );
  await core.start();
  expect(core.view.phase).toBe("editing");
  const key = ritualEditorWriterNameV2(namespace, base.ownerId, base.ritualId);
  const dispose = async () => {
    // Test ownership only: release even an intentionally terminal blocked handle.
    for (const writer of writers) await writer.dispose();
    await core.dispose();
    await Dexie.delete(namespace);
    expect(await Dexie.exists(namespace)).toBe(false);
  };
  const row = () => store.loadSemanticDraft(base.ownerId, base.ritualId);
  const flush = async () => ({
    kind: "valid" as const,
    value: {
      document: core.document,
      snapshot: captureRitualSourceIdentitySnapshot(
        EditorState.create({
          doc: core.view.capture!.sourceBuffer,
          extensions: ritualSourceIdentityHistory,
        }),
      ),
    },
  });
  return {
    dispose,
    base,
    ports,
    store,
    core,
    changed,
    response,
    row,
    flush,
    writer: writers[0],
    successor: () => createWriter(key),
    lose: () => loss.resolve(),
  };
}
