// @vitest-environment jsdom
import "fake-indexeddb/auto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { EditorView } from "@uiw/react-codemirror";
import Dexie from "dexie";
import { IDBDatabase as FakeIDBDatabase } from "fake-indexeddb";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ParticipantEditorShell from "@/app/doc/[_id]/edit/semantic/ParticipantEditorShell";
import { ritualBrowserAdaptersV2Fixture } from "../../tests/fixtures/ritualBrowserAdaptersV2";
import { ritualHeldRecoveryPermission } from "../../tests/fixtures/ritualHeldRecoveryV2";
import { upgradeAdmissionDelivery } from "../../tests/fixtures/ritualUpgradeAdmissionV2";
import LocaleProvider, { useUiLanguage } from "../i18n/LocaleProvider";
import { createUuidV7 } from "../lib/ids";
import { messages as english } from "../locales/en/messages.js";
import type { BrowserOfflineRuntime } from "../offline/browserRuntime";
import type { OfflineLifecycleState } from "../offline/lifecycle";
import { LockedRecoveryQueue } from "../offline/recovery";
import { resetRitualCheckSupportForTests } from "../offline/ritualClientTransport";
import DocContext from "./context";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import { RitualVerifiedEditorV2 } from "./RitualVerifiedEditorV2";
import { bindRitualBrowserAdaptersV2 } from "./ritualBrowserAdaptersV2Factory";
import { RitualDraftWriterV2 } from "./ritualDraftWriterV2";
import { getRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import * as printClient from "./ritualPrintV2Client";
import { printRitualPugV2 } from "./ritualPugV2";
import { getRitualRecoveryDownloadsV2 } from "./ritualRecoveryDownloadsV2";
import * as parseClient from "./ritualSourceV2Client";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { RITUAL_UPGRADE_OPERATION_DATABASE_V2 } from "./ritualUpgradeOperationV2Store";
import { parseRitualSemanticV2Json } from "./semanticV2";
import { SQL_RITUAL_WRITE_MESSAGES } from "./sqlWriteContract";

const entries = vi.hoisted(() => ({
  runtime: vi.fn(),
  browser: vi.fn(),
  router: { refresh: vi.fn() },
}));
vi.mock("../offline/browserRuntime", () => ({
  getBrowserOfflineRuntime: entries.runtime,
}));
vi.mock("./ritualBrowserAdaptersV2", () => ({
  createRitualBrowserAdaptersV2: entries.browser,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => entries.router,
  useServerInsertedHTML() {},
}));
Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});

const resources: Array<() => Promise<void>> = [];
let restoreUrls: (() => void) | null = null;
beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const dispose of resources.splice(0).reverse()) await dispose();
  restoreUrls?.();
  restoreUrls = null;
  resetRitualCheckSupportForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function captureDownloads() {
  const blobs: Blob[] = [],
    names: string[] = [];
  const create = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const revoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob) => {
      blobs.push(blob);
      return `blob:synthetic-recovery-${blobs.length}`;
    }),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function () {
      names.push(this.download);
    },
  );
  restoreUrls = () => {
    if (create) Object.defineProperty(URL, "createObjectURL", create);
    else Reflect.deleteProperty(URL, "createObjectURL");
    if (revoke) Object.defineProperty(URL, "revokeObjectURL", revoke);
    else Reflect.deleteProperty(URL, "revokeObjectURL");
  };
  return { blobs, names };
}
async function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Synthetic Blob read failure"));
    reader.readAsText(blob);
  });
}
function response(path: string, body: unknown, status = 200) {
  const value = new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
  });
  Object.defineProperty(value, "url", { value: location.origin + path });
  return value;
}
function ChooseHebrew() {
  const { choose } = useUiLanguage();
  return (
    <button type="button" onClick={() => void choose("he")}>
      Hebrew UI
    </button>
  );
}
function fixture(
  sourceVersion: "1" | "2" = "2",
  newer = false,
  allowWrites = false,
) {
  const publications: string[] = [];
  const delivery = upgradeAdmissionDelivery({
    source:
      sourceVersion === "2"
        ? '{"format":"magickli-ritual","version":2,"nodes":[]}'
        : '{"format":"magickli-ritual","version":1,"nodes":[]}',
    sourceFormatVersion: sourceVersion,
    ...(newer ? { parentVersion: 9, revisionId: createUuidV7() } : {}),
  });
  const suffix = createUuidV7();
  const scope = {
    ownerId: delivery.permission.ownerId,
    ritualId: delivery.permission.ritualId,
    generation: "synthetic-integration-load",
  };
  const listeners = new Set<(state: OfflineLifecycleState) => void>();
  let state: OfflineLifecycleState = {
    phase: "ready",
    generation: 1,
    account: { ownerId: scope.ownerId, epoch: createUuidV7() },
    cleanupPending: false,
    recovery: { pending: 0, saving: 0, failed: 0 },
  };
  const runtime = {
    coordinator: {
      get state() {
        return state;
      },
    },
    recovery: new LockedRecoveryQueue(),
    start: vi.fn(async () => {}),
    refreshVerifiedAccount: vi.fn(async () => true),
    subscribeState(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
  } as unknown as BrowserOfflineRuntime;
  const events: Array<{ kind: "acquire" | "release"; name: string }> = [];
  vi.stubGlobal("navigator", {
    ...navigator,
    locks: {
      async request(name, _options, callback) {
        events.push({ kind: "acquire", name });
        try {
          return await callback({});
        } finally {
          events.push({ kind: "release", name });
        }
      },
    },
  });
  let head = delivery.source;
  const wire = vi.fn(async (path: string, init?: RequestInit) => {
    const request = JSON.parse(init?.body as string);
    if (path === "/api/rituals/permission")
      return response(path, {
        version: 2,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        ritualId: request.ritualId,
        permission: ritualHeldRecoveryPermission(request),
        routeAlias: null,
        bundle: null,
      });
    if (allowWrites && path === "/api/rituals/write") {
      if (
        request.version !== 4 ||
        request.expectedRevisionId !== head.revisionId ||
        request.expectedVersion !== head.parentVersion
      )
        throw Error("Unexpected save target");
      head = {
        ...head,
        source: request.source,
        sourceFormatVersion: "2",
        title: request.title ?? head.title,
        revisionId: createUuidV7(),
        parentVersion: head.parentVersion + 1,
      };
      return response(path, {
        ok: true,
        replayed: false,
        ritualId: scope.ritualId,
        revisionId: head.revisionId,
        version: head.parentVersion,
        updatedAt: new Date().toISOString(),
      });
    }
    if (allowWrites && path === "/api/rituals/publication") {
      publications.push(String(init?.body));
      if (publications.length === 1) throw Error("Lost publication reply");
      return response(path, {
        ok: true,
        state: "completed",
        replayed: publications.length === 2,
        receipt: {
          operationId: request.operationId,
          ritualId: request.ritualId,
          bundleId: createUuidV7(),
          publishedAtMs: Date.now(),
        },
      });
    }
    if (path === "/api/rituals/source") {
      const permission = ritualHeldRecoveryPermission({
        ...request,
        version: 1,
      });
      if (permission.kind !== "granted") throw Error("Expected fixture grant");
      return response(path, {
        version: 2,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        ritualId: request.ritualId,
        permission: {
          ...permission,
          editor: {
            currentRevisionId: head.revisionId,
            parentVersion: head.parentVersion,
          },
        },
        source: head,
      });
    }
    throw Error("Unexpected synthetic write or transport path");
  });
  vi.stubGlobal("fetch", wire);
  entries.runtime.mockReturnValue(runtime);
  let paired: ReturnType<typeof ritualBrowserAdaptersV2Fixture> | null = null;
  let beforeHost: (() => void) | null = null;
  entries.browser.mockImplementation((actualScope, authorized) => {
    paired ??= ritualBrowserAdaptersV2Fixture(
      suffix,
      actualScope,
      authorized,
      wire as unknown as typeof fetch,
    );
    const adapters = bindRitualBrowserAdaptersV2(
      actualScope,
      paired.stores,
      authorized,
      wire as unknown as typeof fetch,
    );
    return {
      createCoordinator: adapters.createCoordinator,
      inspectLocalRecovery: adapters.inspectLocalRecovery,
      normalHost: (...args: Parameters<typeof adapters.normalHost>) => {
        const intercept = beforeHost;
        beforeHost = null;
        intercept?.();
        return adapters.normalHost(...args);
      },
    };
  });
  vi.spyOn(printClient, "printRitualSourceV2").mockImplementation(
    async (json) => printRitualPugV2(parseRitualSemanticV2Json(json)!),
  );
  vi.spyOn(parseClient, "createRitualSourceV2Client").mockImplementation(() => {
    const worker = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: Event) => void) | null,
      onmessageerror: null as ((event: MessageEvent) => void) | null,
      terminate: vi.fn(),
      postMessage(work: Parameters<typeof processRitualSourceV2Work>[0]) {
        queueMicrotask(() =>
          worker.onmessage?.(
            new MessageEvent("message", {
              data: structuredClone(processRitualSourceV2Work(work)),
            }),
          ),
        );
      },
    };
    return new parseClient.RitualSourceV2Client(worker);
  });
  const runs = vi.spyOn(RitualDraftWriterV2.prototype, "run");
  const downloads = getRitualRecoveryDownloadsV2(runtime);
  resources.push(async () => {
    downloads.invalidate();
    for (const writer of new Set(runs.mock.contexts as RitualDraftWriterV2[]))
      await writer.dispose();
    paired?.operations.close();
    const names = paired?.names ?? {
      v1: `magickli-semantic-editor-v1:${suffix}`,
      v2: `magickli-semantic-editor-v2:${suffix}`,
      upgrade: `${RITUAL_UPGRADE_OPERATION_DATABASE_V2}:${suffix}`,
    };
    for (const name of Object.values(names)) {
      await Dexie.delete(name);
      expect(await Dexie.exists(name)).toBe(false);
    }
  });
  const node = (generation = scope.generation, hidden = false) => (
    <LocaleProvider locale="en" messages={english} policy="private">
      <DocContext.Provider value={{ vars: {}, roles: {} }}>
        <ChooseHebrew />
        <React.Activity mode={hidden ? "hidden" : "visible"}>
          <RitualVerifiedEditorV2
            {...scope}
            generation={generation}
            revealForRecovery={() => {}}
          />
        </React.Activity>
      </DocContext.Provider>
    </LocaleProvider>
  );
  return {
    scope,
    suffix,
    runtime,
    events,
    wire,
    publications,
    node,
    runs,
    interceptNextHost(intercept: () => void) {
      beforeHost = intercept;
    },
    get paired() {
      return paired;
    },
    get state() {
      return state;
    },
    emit(patch: Partial<OfflineLifecycleState>) {
      state = { ...state, ...patch };
      for (const listener of listeners) listener(state);
    },
  };
}

it("hands off the actual writer before normal Host admission and uses the canonical runtime recovery pair", async () => {
  const f = fixture(),
    ui = render(f.node());
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  const key = ritualEditorWriterNameV2(
    f.paired!.names.v2,
    f.scope.ownerId,
    f.scope.ritualId,
  );
  expect(f.events.slice(0, 3)).toEqual([
    { kind: "acquire", name: key },
    { kind: "release", name: key },
    { kind: "acquire", name: key },
  ]);
  expect(
    f.wire.mock.calls.filter(([path]) => path === "/api/rituals/source"),
  ).toHaveLength(2);
  const cm = EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!)!;
  act(() =>
    cm.dispatch({
      changes: {
        from: cm.state.doc.length,
        insert: "note Saved through verified wrapper\n",
      },
    }),
  );
  await waitFor(async () =>
    expect(
      (await f.paired!.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId))
        ?.sourceBuffer,
    ).toContain("Saved through verified wrapper"),
  );
  const recovery = getRitualEditorRecoveryV2(f.runtime.recovery);
  expect(recovery.retired.ownsQueue(f.runtime.recovery)).toBe(true);
  ui.unmount();
  await waitFor(() =>
    expect(f.events.filter(({ kind }) => kind === "release")).toHaveLength(2),
  );
});

it("exports retained V1 copies after actual operation clearance without replacing the normal Core", async () => {
  // Install before Dexie opens: its core captures a bound native transaction.
  const transactions = vi.spyOn(FakeIDBDatabase.prototype, "transaction");
  const f = fixture("2", true),
    downloads = captureDownloads();
  const seed = new Dexie(`magickli-semantic-editor-v1:${f.suffix}`);
  seed.version(3).stores({
    drafts: "[ownerId+ritualId]",
    publications: "[expectedActorId+ritualId]",
    confirmations: "[expectedActorId+ritualId]",
  });
  const oldDraft = {
    ownerId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
    baseRevisionId: historic.pending.baseRevisionId,
    baseVersion: 7,
    title: "Synthetic retained old draft",
    documentJson: historic.pending.originalSource,
    sourceBuffer: "p Exact old input\r\nשלום 🌍\r\n",
    sourceDirty: true,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
  };
  const oldPublication = {
    version: 99,
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
    extra: "Retained future publication",
  };
  await seed.table("drafts").put(oldDraft);
  await seed.table("publications").put(oldPublication);
  expect(seed.backendDB()).toBeInstanceOf(FakeIDBDatabase);
  seed.close();
  const operationSeed = new Dexie(
    `${RITUAL_UPGRADE_OPERATION_DATABASE_V2}:${f.suffix}`,
  );
  operationSeed.version(1).stores({ operations: "[ownerId+ritualId]" });
  await operationSeed
    .table("operations")
    .put(structuredClone(historic.confirmed));
  operationSeed.close();
  const ui = render(f.node());
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  const cm = EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!)!;
  expect(
    await f.paired!.operations.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toBeUndefined();
  const before = await f.paired!.v1.loadSemanticRecovery(
    f.scope.ownerId,
    f.scope.ritualId,
  );
  const writersBefore = f.events.filter(
    ({ kind }) => kind === "acquire",
  ).length;
  const requestsBefore = f.wire.mock.calls.length;
  const databasesBefore = await indexedDB.databases();
  const opens = vi.spyOn(Dexie.prototype, "open");
  transactions.mockClear();
  fireEvent.click(
    screen.getByRole("button", { name: "Review stored recovery copies" }),
  );
  const heading = await screen.findByText("Stored ritual recovery copies");
  const dialog = heading.closest('[role="dialog"]')!;
  await waitFor(() =>
    expect(
      within(dialog as HTMLElement).getAllByRole("button", {
        name: "Download this complete local value",
      }),
    ).toHaveLength(2),
  );
  expect(document.body.textContent).not.toContain("Exact old input");
  fireEvent.click(
    within(dialog as HTMLElement).getAllByRole("button", {
      name: "Download this complete local value",
    })[0],
  );
  await waitFor(() => expect(downloads.blobs).toHaveLength(1));
  expect(JSON.parse(await blobText(downloads.blobs[0]))).toEqual(oldDraft);
  expect(downloads.names).toEqual(["ritual-upgrade-v1-draft.json"]);
  expect(f.wire.mock.calls.slice(requestsBefore).map(([path]) => path)).toEqual(
    ["/api/rituals/permission", "/api/rituals/permission"],
  );
  expect(transactions.mock.calls.length).toBeGreaterThan(0);
  expect(transactions.mock.calls.every((call) => call[1] === "readonly")).toBe(
    true,
  );
  expect(
    transactions.mock.calls.some(
      (call, index) =>
        (transactions.mock.contexts[index] as IDBDatabase).name ===
          f.paired!.names.v1 &&
        Array.from(typeof call[0] === "string" ? [call[0]] : call[0]).includes(
          "drafts",
        ) &&
        Array.from(typeof call[0] === "string" ? [call[0]] : call[0]).includes(
          "publications",
        ),
    ),
  ).toBe(true);
  expect(opens).not.toHaveBeenCalled();
  expect(await indexedDB.databases()).toEqual(databasesBefore);
  expect(
    await f.paired!.v1.loadSemanticRecovery(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(before);
  expect(before).toEqual({ draft: oldDraft, publication: oldPublication });
  expect(f.events.filter(({ kind }) => kind === "acquire")).toHaveLength(
    writersBefore,
  );
  expect(
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
  ).toBe(cm);
  expect(
    f.wire.mock.calls.some(([path]) => path === "/api/rituals/write"),
  ).toBe(false);
  const again = within(dialog as HTMLElement).getAllByRole("button", {
    name: "Download this complete local value",
  })[0] as HTMLButtonElement;
  await waitFor(() => expect(again.disabled).toBe(false));
  let reply!: (value: Response) => void;
  f.wire.mockImplementationOnce(
    async () =>
      new Promise<Response>((resolve) => {
        reply = resolve;
      }),
  );
  fireEvent.click(again);
  await waitFor(() => expect(reply).toBeTypeOf("function"));
  const request = JSON.parse(f.wire.mock.calls.at(-1)![1]!.body as string);
  act(() => {
    f.emit({
      phase: "locked",
      generation: f.state.generation + 1,
      lockReason: "signout",
      account: null,
    });
    expect(dialog.isConnected).toBe(false);
  });
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  await act(async () =>
    reply(
      response("/api/rituals/permission", {
        version: 2,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        ritualId: request.ritualId,
        permission: ritualHeldRecoveryPermission(request),
        routeAlias: null,
        bundle: null,
      }),
    ),
  );
  expect(downloads.blobs).toHaveLength(1);
  expect(dialog.isConnected).toBe(false);
  expect(
    await f.paired!.v1.loadSemanticRecovery(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(before);
  transactions.mockRestore();
  // All connections belong to the existing app stores, not the disposed
  // coordinator/dialog. Their versionchange handlers must release for an
  // independent newer connection. Only these owned synthetic DBs are upgraded.
  for (const name of Object.values(f.paired!.names)) {
    const version = databasesBefore.find((database) => database.name === name)!
      .version!;
    const blocked = vi.fn();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, version + 1);
      request.onblocked = () => {
        blocked();
        reject(Error("Owned recovery connection blocked a version change"));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    expect(blocked).not.toHaveBeenCalled();
  }
});

it("honors a real abort-aware permission denial after ordinary dialog close", async () => {
  const f = fixture(),
    downloads = captureDownloads(),
    ui = render(f.node());
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  const old = {
    ownerId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
    baseRevisionId: historic.pending.baseRevisionId,
    baseVersion: 7,
    title: "Synthetic close-time denial",
    documentJson: historic.pending.originalSource,
    sourceBuffer: "p Kept unchanged\n",
    sourceDirty: true,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
  };
  await f.paired!.v1.saveSemanticDraft(old);
  fireEvent.click(
    screen.getByRole("button", { name: "Review stored recovery copies" }),
  );
  const heading = await screen.findByText("Stored ritual recovery copies");
  const dialog = heading.closest('[role="dialog"]') as HTMLElement;
  const button = await within(dialog).findByRole("button", {
    name: "Download this complete local value",
  });
  fireEvent.click(button);
  await waitFor(() => expect(downloads.blobs).toHaveLength(1));
  await waitFor(() =>
    expect((button as HTMLButtonElement).disabled).toBe(false),
  );
  let answer!: () => void;
  let transportSignal!: AbortSignal;
  f.wire.mockImplementationOnce(
    (path, init) =>
      new Promise<Response>((resolve, reject) => {
        transportSignal = init!.signal!;
        const request = JSON.parse(init!.body as string);
        const stop = () =>
          reject(new DOMException("Synthetic fetch cancelled", "AbortError"));
        transportSignal.addEventListener("abort", stop, { once: true });
        answer = () => {
          transportSignal.removeEventListener("abort", stop);
          resolve(
            response(path, {
              version: 2,
              requestId: request.requestId,
              ownerId: request.expectedActorId,
              ritualId: request.ritualId,
              permission: {
                version: 1,
                requestId: request.requestId,
                ownerId: request.expectedActorId,
                ritualId: request.ritualId,
                kind: "denied",
              },
              routeAlias: null,
              bundle: null,
            }),
          );
        };
        if (transportSignal.aborted) stop();
      }),
  );
  fireEvent.click(button);
  await waitFor(() => expect(answer).toBeTypeOf("function"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(transportSignal.aborted).toBe(false);
  await act(async () => answer());
  await screen.findByText(
    "Editor access changed. Reload to verify this account again.",
  );
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(downloads.blobs).toHaveLength(1);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  expect(
    await f.paired!.v1.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(old);
});

it("routes a retained pending operation before Source2 and never automatically sends Save", async () => {
  const f = fixture();
  const seed = new Dexie(`${RITUAL_UPGRADE_OPERATION_DATABASE_V2}:${f.suffix}`);
  seed.version(1).stores({ operations: "[ownerId+ritualId]" });
  const pending = structuredClone(historic.pending);
  await seed.table("operations").put(pending);
  seed.close();
  render(f.node());
  await screen.findByText(/The Save result is unconfirmed/);
  expect(f.wire.mock.calls.map(([path]) => path)).toEqual([
    "/api/rituals/permission",
  ]);
  expect(
    await f.paired!.operations.loadRaw(f.scope.ownerId, f.scope.ritualId),
  ).toEqual(pending);
});

it.each(["newer head", "rejected save", "changed row"])(
  "recovers a conflicting local draft without deleting a replacement (%s)",
  async (mode) => {
    const f = fixture();
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    const downloads = captureDownloads();
    const ui = render(f.node());
    const stored = () =>
      f.paired!.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId);
    const title = await screen.findByLabelText("Ritual title");
    await waitFor(() =>
      expect((title as HTMLInputElement).disabled).toBe(false),
    );
    fireEvent.change(title, { target: { value: "Keep until confirmed" } });
    await waitFor(async () =>
      expect(await stored()).toMatchObject({ title: "Keep until confirmed" }),
    );
    const original = f.wire.getMockImplementation()!;
    f.wire.mockImplementation(async (path, init) => {
      if (path === "/api/rituals/write")
        return response(path, {
          ok: false,
          code: "CONFLICT",
          message: SQL_RITUAL_WRITE_MESSAGES.CONFLICT,
          retryable: false,
        });
      if (path === "/api/rituals/source") {
        const reply = await (await original(path, init)).json();
        reply.source.parentVersion = reply.permission.editor.parentVersion = 9;
        reply.source.revisionId = reply.permission.editor.currentRevisionId =
          historic.pending.baseRevisionId;
        reply.source.title = "Saved elsewhere";
        return response(path, reply);
      }
      return original(path, init);
    });
    if (mode === "rejected save") {
      await waitFor(() =>
        expect(
          (
            screen.getByRole("button", {
              name: "Save ritual",
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      );
      fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
    } else ui.rerender(f.node("later load"));
    const discard = await screen.findByRole("button", {
      name: "Discard local draft",
    });
    fireEvent.click(screen.getByRole("button", { name: "Export recovery" }));
    expect(downloads.names).toHaveLength(1);
    fireEvent.click(discard);
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]?.includes("rejected save")).toBe(
      mode === "rejected save",
    );
    expect(await stored()).toMatchObject({ title: "Keep until confirmed" });
    if (mode === "changed row") {
      const draft = (await stored())!;
      await f.paired!.v2.saveSemanticDraft({ ...draft, title: "Newer copy" });
      fireEvent.click(discard);
      await screen.findByText(/The draft could not be discarded safely/);
      expect(await stored()).toMatchObject({ title: "Newer copy" });
      return;
    }
    fireEvent.click(discard);
    const reopen = await screen.findByRole("button", {
      name: "Verify and reopen editor",
    });
    expect(await stored()).toBeUndefined();
    fireEvent.click(reopen);
    await screen.findByDisplayValue("Saved elsewhere");
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Save ritual",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    expect(
      f.wire.mock.calls.filter(([path]) => path === "/api/rituals/write"),
    ).toHaveLength(mode === "rejected save" ? 1 : 0);
  },
);

it("publishes the reviewed upgrade and the next save, retrying the same durable receipt", async () => {
  const f = fixture("1", false, true);
  const page = (generation: string) => (
    <LocaleProvider locale="en" messages={english} policy="private">
      <ParticipantEditorShell {...f.scope} generation={generation} />
    </LocaleProvider>
  );
  const ui = render(page("initial"));
  const click = async (name: string) =>
    fireEvent.click(await screen.findByRole("button", { name }));
  await click("Prepare upgrade candidate");
  await click("Save reviewed upgrade");
  await click("Continue to the editor");
  await screen.findByText(
    "Publication could not be confirmed. Retry the same request.",
  );
  const pending = () =>
    f.paired!.v2.loadSemanticPublication(f.scope.ownerId, f.scope.ritualId);
  expect(await pending()).toEqual(JSON.parse(f.publications[0]));
  await click("Retry publication");
  await screen.findByText("Published for download.");
  expect(f.publications[1]).toBe(f.publications[0]);
  expect(await pending()).toBeUndefined();
  const checkMenu = async (disabled: boolean) => {
    await click("More editor actions");
    const menu = await screen.findByRole("menu");
    for (const name of ["Who can read this ritual…", "Delete ritual…"]) {
      const item = within(menu).getByRole("menuitem", { name });
      expect(item.getAttribute("aria-disabled") === "true").toBe(disabled);
    }
    expect(within(menu).queryByText("Review ritual upgrade")).toBeNull();
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  };
  await checkMenu(false);
  const cm = ui.container.querySelector(".cm-editor");
  expect(cm).not.toBeNull();
  const title = screen.getByLabelText("Ritual title");
  fireEvent.change(title, { target: { value: "Edited after conversion" } });
  ui.rerender(page("new-head-from-rsc-refresh"));
  expect(ui.container.querySelector(".cm-editor")).toBe(cm);
  expect(
    (screen.getByLabelText("Ritual title") as HTMLInputElement).value,
  ).toBe("Edited after conversion");
  await checkMenu(true);
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Save ritual" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await click("Save ritual");
  await waitFor(() => expect(f.publications).toHaveLength(3));
  await waitFor(async () => expect(await pending()).toBeUndefined());
  const writes = f.wire.mock.calls
    .filter(([path]) => path === "/api/rituals/write")
    .map(([, init]) => JSON.parse(String(init?.body)));
  expect(writes).toHaveLength(2);
  for (const [index, call] of [
    f.publications[0],
    f.publications[2],
  ].entries()) {
    expect(JSON.parse(call)).toMatchObject({
      expectedActorId: f.scope.ownerId,
      ritualId: f.scope.ritualId,
      operationId: writes[index].operationId,
      expectedVersion: writes[index].expectedVersion + 1,
    });
  }
  expect(JSON.parse(f.publications[0]).expectedRevisionId).toBe(
    writes[1].expectedRevisionId,
  );
  expect(
    await f.paired!.v1.loadSemanticPublication(
      f.scope.ownerId,
      f.scope.ritualId,
    ),
  ).toBeUndefined();
});

it("shows the actual saved-source upgrade UI without authorizing an old editor fallback", async () => {
  const f = fixture("1"),
    ui = render(f.node());
  await screen.findByRole("button", { name: "Prepare upgrade candidate" });
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(
    screen.getByRole("dialog", { name: "Upgrade ritual format" }),
  ).toBeTruthy();
  expect(
    f.wire.mock.calls.filter(([path]) => path === "/api/rituals/source"),
  ).toHaveLength(1);
  fireEvent.click(
    screen.getByRole("button", { name: "Prepare upgrade candidate" }),
  );
  await screen.findByRole("button", { name: "Save reviewed upgrade" });
  expect(
    f.wire.mock.calls.some(([path]) => path === "/api/rituals/write"),
  ).toBe(false);
});

it.each([false, true])(
  "keeps actual quota-failed Source work across reopen and fresh recovery (normal runtime reverified=%s)",
  async (reverified) => {
    const f = fixture(),
      downloads = captureDownloads(),
      ui = render(f.node());
    await waitFor(() =>
      expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Switch to Visual",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    const cm = EditorView.findFromDOM(
      ui.container.querySelector(".cm-editor")!,
    )!;
    const put = IDBObjectStore.prototype.put;
    const quota = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(function (
        this: IDBObjectStore,
        ...args: Parameters<IDBObjectStore["put"]>
      ) {
        if (
          this.name === "drafts" &&
          this.transaction.db.name === f.paired!.names.v2
        )
          throw new DOMException("Synthetic quota", "QuotaExceededError");
        return put.apply(this, args);
      });
    act(() =>
      cm.dispatch({
        changes: {
          from: cm.state.doc.length,
          insert: "note Held verified-wrapper input שלום\n",
        },
      }),
    );
    await waitFor(() => expect(quota).toHaveBeenCalled());
    expect(document.body.textContent).toContain(
      "Held verified-wrapper input שלום",
    );
    act(() => {
      f.emit({ phase: "locked", lockReason: "signout", generation: 2 });
      expect(document.body.textContent).not.toContain(
        "Held verified-wrapper input שלום",
      );
      expect(document.querySelector(".cm-editor")).toBeNull();
    });
    vi.mocked(f.runtime.refreshVerifiedAccount).mockResolvedValue(reverified);
    if (reverified)
      act(() =>
        f.emit({
          phase: "ready",
          generation: 3,
          account: { ownerId: f.scope.ownerId, epoch: createUuidV7() },
        }),
      );
    fireEvent.click(
      screen.getByRole("button", { name: "Verify and reopen editor" }),
    );
    await screen.findByText(
      reverified
        ? "This tab holds ritual changes. Recover them before reopening the editor."
        : "Editor access could not be verified. Reconnect and reopen the editor to try again.",
    );
    // A new load reuses the actual held registry without another writer-bearing
    // factory, including when a fresh normal verification succeeds.
    expect(entries.browser).toHaveBeenCalledTimes(1);
    expect(
      f.wire.mock.calls.filter(([path]) => path === "/api/rituals/source"),
    ).toHaveLength(2);
    const refreshes = vi.mocked(f.runtime.refreshVerifiedAccount).mock.calls
      .length;
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Recover held ritual changes",
      }),
    );
    const panel = await screen.findByRole("dialog", {
      name: "Recover held ritual changes",
    });
    expect(panel.textContent).not.toContain("Held verified-wrapper input שלום");
    fireEvent.click(
      within(panel).getByRole("button", { name: "Download recovery file" }),
    );
    await waitFor(() => expect(downloads.blobs).toHaveLength(1));
    const exported = JSON.parse(await blobText(downloads.blobs[0]));
    expect(JSON.stringify(exported)).toContain(
      "Held verified-wrapper input שלום",
    );
    expect(downloads.names[0]).not.toContain(f.scope.ownerId);
    expect(downloads.names[0]).not.toContain(f.scope.ritualId);
    expect(f.runtime.refreshVerifiedAccount).toHaveBeenCalledTimes(refreshes);
    fireEvent.click(
      within(panel).getByRole("button", { name: "Discard these held changes" }),
    );
    const confirm = await screen.findByRole("dialog", {
      name: "Discard held changes?",
    });
    fireEvent.click(
      within(confirm).getByRole("button", { name: "Discard held copy" }),
    );
    await waitFor(() => expect(f.runtime.recovery.state.pending).toBe(0));
    expect(
      getRitualEditorRecoveryV2(f.runtime.recovery).retired.has(
        f.scope.ownerId,
        f.scope.ritualId,
      ),
    ).toEqual([]);
    expect(f.runtime.refreshVerifiedAccount).toHaveBeenCalledTimes(refreshes);
    const permissions = f.wire.mock.calls
      .filter(([path]) => path === "/api/rituals/permission")
      .map(([, init]) => JSON.parse(init!.body as string).requestId);
    expect(permissions).toHaveLength(reverified ? 4 : 3);
    expect(new Set(permissions).size).toBe(permissions.length);
    await waitFor(() =>
      expect(f.events.filter(({ kind }) => kind === "release")).toHaveLength(2),
    );
    // Blob initiation/bytes are synthetic here. A completed native browser file
    // and post-revocation URL-read refusal remain separate acceptance gates.
  },
);

it("keeps healthy upgrade review in its protected flow without offering reopen", async () => {
  const f = fixture("1"),
    ui = render(f.node());
  await screen.findByRole("button", { name: "Prepare upgrade candidate" });
  expect(
    screen.queryByRole("button", { name: "Verify and reopen editor" }),
  ).toBeNull();
  const upgrade = screen.getByRole("dialog", { name: "Upgrade ritual format" });
  expect(ui.container.contains(upgrade)).toBe(true);
});

it("offers a fresh load when another writer takes the actual key between handoff and Host admission", async () => {
  const f = fixture();
  let competing: RitualDraftWriterV2 | null = null;
  f.interceptNextHost(() => {
    const key = ritualEditorWriterNameV2(
      f.paired!.names.v2,
      f.scope.ownerId,
      f.scope.ritualId,
    );
    competing = new RitualDraftWriterV2(key, {
      request: async (_name, _options, callback) => callback({}),
    });
    resources.push(() => competing!.dispose());
  });
  const ui = render(f.node());
  await screen.findByText(
    "This window does not own the editor. Close it and reopen after the other writer has finished.",
  );
  expect(competing).not.toBeNull();
  expect(await competing!.ready).toBe("writer");
  expect(ui.container.querySelector(".cm-editor")).toBeNull();
  expect(f.runtime.recovery.state.pending).toBe(0);
  await competing!.dispose();
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and reopen editor" }),
  );
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(entries.browser).toHaveBeenCalledTimes(2);
  expect(f.runtime.recovery.state.pending).toBe(0);
});

it("keeps the actual Core and draft through Hebrew UI and Activity without reacquiring authoring", async () => {
  const f = fixture(),
    ui = render(f.node());
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Switch to Visual",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  const cm = EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!)!;
  act(() =>
    cm.dispatch({
      changes: {
        from: cm.state.doc.length,
        insert: "note English ritual stays English\n",
      },
    }),
  );
  await waitFor(async () =>
    expect(
      (await f.paired!.v2.loadSemanticDraft(f.scope.ownerId, f.scope.ritualId))
        ?.sourceBuffer,
    ).toContain("English ritual stays English"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Hebrew UI" }));
  await screen.findByRole("button", { name: "מעבר לתצוגה חזותית" });
  expect(
    EditorView.findFromDOM(ui.container.querySelector(".cm-editor")!),
  ).toBe(cm);
  expect(
    ui.container.querySelector(".cm-editor")?.closest('[dir="ltr"]'),
  ).not.toBeNull();
  ui.rerender(f.node(f.scope.generation, true));
  ui.rerender(f.node());
  await waitFor(() =>
    expect(ui.container.querySelector(".cm-editor")).not.toBeNull(),
  );
  const restored = EditorView.findFromDOM(
    ui.container.querySelector(".cm-editor")!,
  )!;
  expect(restored.state.doc.toString()).toContain(
    "English ritual stays English",
  );
  expect(entries.browser).toHaveBeenCalledTimes(1);
  expect(f.events.filter(({ kind }) => kind === "acquire")).toHaveLength(2);
});
