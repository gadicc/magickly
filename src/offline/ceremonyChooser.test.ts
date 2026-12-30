// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { ceremonyContextId as id } from "../../tests/fixtures/ceremonyContext";
import { ceremonyReaderFixture } from "../../tests/fixtures/ceremonyReader";
import { createPrivateParticipantSourceActions } from "../doc/ritualParticipantSourceActions";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  type CeremonyChooserView,
  createCeremonyChooser,
} from "./ceremonyChooser";
import {
  type CeremonyDiscoveryEntry,
  type CeremonyDiscoveryRequest,
  ceremonyDiscoveryScope,
} from "./ceremonyDiscoveryContract";
import { CEREMONY_TEMPLES_PATH } from "./ceremonyMetadataClient";
import type { CeremonyTempleRequest } from "./ceremonyTempleContract";
import { OfflineLifecycleCoordinator } from "./lifecycle";
import { LockedRecoveryQueue } from "./recovery";

type MetadataRequest = CeremonyTempleRequest | CeremonyDiscoveryRequest;
function publicationScope(body: MetadataRequest) {
  if (!("templeId" in body))
    throw Error("Synthetic discovery request expected");
  return ceremonyDiscoveryScope(body);
}
function selectedTemple(body: MetadataRequest) {
  if (!("templeId" in body))
    throw Error("Synthetic discovery request expected");
  return body.templeId;
}
const cleanups: (() => void)[] = [],
  gates = new Set<() => void>();
afterEach(() => {
  for (const release of gates) release();
  gates.clear();
  for (const close of cleanups.splice(0)) close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function deferred() {
  let resolve!: () => void;
  const release = () => {
    gates.delete(release);
    resolve();
  };
  gates.add(release);
  return {
    promise: new Promise<void>((r) => {
      resolve = r;
    }),
    resolve: release,
  };
}
async function fixture() {
  vi.stubGlobal("location", { origin: "https://example.invalid" });
  const f = await ceremonyReaderFixture();
  let timer = 0,
    ticket: object | null = {};
  const coordinator = new OfflineLifecycleCoordinator(
    f.repo,
    {
      document: new EventTarget(),
      window: new EventTarget(),
      visible: () => true,
      now: () => f.now,
      setTimer: () => ++timer,
      clearTimer() {},
      createObjectURL: () => "blob:synthetic-chooser",
      revokeObjectURL() {},
      messages: { post() {}, subscribe: () => () => {} },
    },
    new LockedRecoveryQueue(),
  );
  const view = coordinator.register({
    ritualId: f.ritual,
    capability: "read",
    hide(reason) {
      ticket = null;
      f.memory.hide(reason);
    },
    available() {},
  });
  await coordinator.start();
  const commit = (write: () => void) => {
    const operation = view.begin();
    if (!operation) throw Error("Synthetic chooser begin refused");
    try {
      if (!coordinator.commit(operation, write))
        throw Error("Synthetic chooser commit refused");
    } finally {
      coordinator.finish(operation);
    }
  };
  commit(() => {
    f.memory.adopt(f.binding, f.binding);
    f.memory.selectCeremony(f.original.pin, f.original.payloadSha256);
  });
  ticket = {};
  const capturedTicket = ticket,
    marker = f.memory.ceremonyIntent(),
    isCurrent = () =>
      ticket === capturedTicket && f.memory.ceremonyIntent() === marker;
  const binding = {
    ownerId: f.account.ownerId,
    ritualId: f.ritual,
    contentSha256: f.binding.contentSha256,
  };
  const temples = [
    { templeId: f.original.pin.templeId, name: "Synthetic temple A" },
    { templeId: id(900), name: "Synthetic temple B" },
  ];
  const entry = (
    number = 100,
    performanceInstantMs = 0,
  ): CeremonyDiscoveryEntry => ({
    ceremonyId: id(number),
    revision: 1,
    payloadSha256: "d".repeat(64),
    performanceInstantMs,
    timeZone: "UTC",
    label: "Synthetic ceremony",
  });
  let responder: (
    path: string,
    body: MetadataRequest,
    signal: AbortSignal,
  ) => Promise<unknown> = async (path, body) =>
    path === CEREMONY_TEMPLES_PATH
      ? {
          version: 1,
          requestId: body.requestId,
          ownerId: body.expectedActorId,
          kind: "available",
          temples,
        }
      : {
          ...publicationScope(body),
          kind: "available",
          ceremonies: [entry()],
          nextCursor: null,
        };
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const body = JSON.parse(init!.body as string),
      reply = await responder(String(input), body, init!.signal!);
    const response = new Response(JSON.stringify(reply), {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
    Object.defineProperty(response, "url", {
      value: "https://example.invalid" + input,
    });
    return response;
  });
  let model: CeremonyChooserView | null = null;
  const publish = vi.fn((value: CeremonyChooserView | null) => {
    model = value;
  });
  const selected = vi.fn();
  const chooser = createCeremonyChooser({
    binding,
    view,
    coordinator,
    isCurrent,
    publish,
    fetcher,
    select: (selection, isChoiceCurrent) =>
      createPrivateParticipantSourceActions({
        memory: f.memory,
        binding,
        view,
        coordinator,
        isCurrent: () => isCurrent() && isChoiceCurrent(),
        beforeSwitch() {},
        selected,
        closeChooser() {
          chooser.close();
          model = null;
        },
        publish() {},
      }).select(selection),
  });
  cleanups.push(() => {
    chooser.close();
    coordinator.dispose();
    f.db.close();
  });
  const ready = async (status: CeremonyChooserView["status"]) => {
    await vi.waitFor(() => expect(model?.status).toBe(status));
    return model!;
  };
  return {
    f,
    chooser,
    coordinator,
    commit,
    publish,
    selected,
    fetcher,
    temples,
    entry,
    ready,
    get model() {
      return model;
    },
    respond(fn: typeof responder) {
      responder = fn;
    },
    replaceTicket() {
      ticket = {};
    },
  };
}
it("fetches only after explicit browsing, never chooses a temple/ceremony automatically, and leaves local drafts untouched", async () => {
  const x = await fixture(),
    own = createEnglishParticipantSettings({
      title: "Synthetic own title",
      preset: "they",
    });
  x.f.memory.apply("stolistes", own);
  x.f.memory.writeDraft("stolistes", {
    fingerprint: "draft",
    draft: own,
    preset: "they",
  });
  const before = x.f.memory.readingPresentation(),
    draft = x.f.memory.readDraft("stolistes", "draft");
  expect(x.fetcher).not.toHaveBeenCalled();
  expect(x.chooser.open()).toBe(true);
  const directory = await x.ready("choose-temple");
  expect(x.fetcher).toHaveBeenCalledOnce();
  expect(directory.templeId).toBeNull();
  expect(x.selected).not.toHaveBeenCalled();
  expect(directory.actions.chooseTemple(x.temples[0].templeId)).toBe(true);
  await x.ready("available");
  expect(x.fetcher).toHaveBeenCalledTimes(2);
  expect(x.selected).not.toHaveBeenCalled();
  expect(x.f.memory.readingPresentation()).toEqual(before);
  expect(x.f.memory.readDraft("stolistes", "draft")).toEqual(draft);
  expect(x.model!.rows[0].choose()).toBe(true);
  expect(x.selected).toHaveBeenCalledOnce();
  expect(x.selected.mock.calls[0][0]).not.toHaveProperty("label");
});
it("cancel aborts held directory I/O and all its stale callbacks, including refresh", async () => {
  const x = await fixture(),
    held = deferred();
  let signal: AbortSignal | undefined;
  x.respond(async (_path, body, captured) => {
    signal = captured;
    await held.promise;
    return {
      version: 1,
      requestId: body.requestId,
      ownerId: body.expectedActorId,
      kind: "available",
      temples: x.temples,
    };
  });
  x.chooser.open();
  await vi.waitFor(() => expect(x.fetcher).toHaveBeenCalledOnce());
  const old = x.model!;
  expect(old.actions.cancel()).toBe(true);
  expect(signal?.aborted).toBe(true);
  held.resolve();
  await vi.waitFor(() => expect(x.model).toBeNull());
  expect(old.actions.refresh()).toBe(false);
  expect(old.actions.chooseTemple(x.temples[0].templeId)).toBe(false);
});
it("a late response for another temple cannot replace the current page", async () => {
  const x = await fixture(),
    held = deferred();
  let oldSignal: AbortSignal | undefined;
  x.respond(async (path, body, signal) => {
    if (path === CEREMONY_TEMPLES_PATH)
      return {
        version: 1,
        requestId: body.requestId,
        ownerId: body.expectedActorId,
        kind: "available",
        temples: x.temples,
      };
    if (selectedTemple(body) === x.temples[0].templeId) {
      oldSignal = signal;
      await held.promise;
    }
    return {
      ...publicationScope(body),
      kind: "available",
      ceremonies: [
        x.entry(selectedTemple(body) === x.temples[0].templeId ? 100 : 101),
      ],
      nextCursor: null,
    };
  });
  x.chooser.open();
  (await x.ready("choose-temple")).actions.chooseTemple(x.temples[0].templeId);
  await vi.waitFor(() => expect(x.fetcher).toHaveBeenCalledTimes(2));
  const old = x.model!;
  old.actions.chooseTemple(x.temples[1].templeId);
  await x.ready("available");
  expect(oldSignal?.aborted).toBe(true);
  held.resolve();
  expect(x.model!.rows[0].entry.ceremonyId).toBe(id(101));
  expect(old.actions.refresh()).toBe(false);
  expect(old.actions.cancel()).toBe(false);
});
it("deduplicates across changing pages, preserves valid old row handlers during load-more, and retires them on refresh", async () => {
  const x = await fixture();
  let pages = 0;
  x.respond(async (path, body) => {
    if (path === CEREMONY_TEMPLES_PATH)
      return {
        version: 1,
        requestId: body.requestId,
        ownerId: body.expectedActorId,
        kind: "available",
        temples: x.temples,
      };
    pages++;
    const entries =
      pages === 1
        ? Array.from({ length: 50 }, (_, i) => x.entry(100 + i, 1000 - i))
        : [x.entry(100, 950), x.entry(200, 949)];
    return {
      ...publicationScope(body),
      kind: "available",
      ceremonies: entries,
      nextCursor:
        pages === 1
          ? {
              ceremonyId: entries.at(-1)!.ceremonyId,
              performanceInstantMs: entries.at(-1)!.performanceInstantMs,
            }
          : null,
    };
  });
  x.chooser.open();
  (await x.ready("choose-temple")).actions.chooseTemple(x.temples[0].templeId);
  const first = await x.ready("available"),
    row = first.rows[0];
  expect(first.rows).toHaveLength(50);
  expect(first.actions.more()).toBe(true);
  expect(first.actions.more()).toBe(false);
  await vi.waitFor(() => expect(x.model!.rows).toHaveLength(51));
  expect(x.model!.rows[0]).toBe(row);
  expect(x.model!.hasMore).toBe(false);
  expect(x.model!.actions.refresh()).toBe(true);
  expect(row.choose()).toBe(false);
  expect(first.actions.more()).toBe(false);
});
it.each(["source", "ticket"] as const)(
  "refuses a completed metadata reply after independent %s replacement",
  async (kind) => {
    const x = await fixture(),
      held = deferred();
    x.respond(async (_path, body) => {
      await held.promise;
      return {
        version: 1,
        requestId: body.requestId,
        ownerId: body.expectedActorId,
        kind: "available",
        temples: x.temples,
      };
    });
    x.chooser.open();
    await vi.waitFor(() => expect(x.fetcher).toHaveBeenCalledOnce());
    const count = x.publish.mock.calls.length;
    if (kind === "ticket") x.replaceTicket();
    else
      x.commit(() => {
        x.f.memory.useTempleContext();
        x.f.memory.selectCeremony(x.f.original.pin, x.f.original.payloadSha256);
      });
    held.resolve();
    expect(x.chooser.open()).toBe(false);
    expect(x.publish).toHaveBeenCalledTimes(count);
    expect(x.selected).not.toHaveBeenCalled();
  },
);
it("rechecks a row's browsing token inside the actual protected source callback", async () => {
  const x = await fixture();
  x.chooser.open();
  (await x.ready("choose-temple")).actions.chooseTemple(x.temples[0].templeId);
  const row = (await x.ready("available")).rows[0],
    original = x.coordinator.commit.bind(x.coordinator);
  vi.spyOn(x.coordinator, "commit").mockImplementation((operation, write) => {
    x.chooser.close();
    return original(operation, write);
  });
  expect(row.choose()).toBe(false);
  expect(x.selected).not.toHaveBeenCalled();
});
it("a fresh denied page retires existing rows without changing the reading", async () => {
  const x = await fixture();
  let pages = 0;
  x.respond(async (path, body) => {
    if (path === CEREMONY_TEMPLES_PATH)
      return {
        version: 1,
        requestId: body.requestId,
        ownerId: body.expectedActorId,
        kind: "available",
        temples: x.temples,
      };
    if (++pages > 1) return { ...publicationScope(body), kind: "denied" };
    const entries = Array.from({ length: 50 }, (_, i) =>
      x.entry(100 + i, 1000 - i),
    );
    return {
      ...publicationScope(body),
      kind: "available",
      ceremonies: entries,
      nextCursor: {
        ceremonyId: entries[49].ceremonyId,
        performanceInstantMs: entries[49].performanceInstantMs,
      },
    };
  });
  const before = x.f.memory.readingPresentation();
  x.chooser.open();
  (await x.ready("choose-temple")).actions.chooseTemple(x.temples[0].templeId);
  const first = await x.ready("available"),
    row = first.rows[0];
  first.actions.more();
  const denied = await x.ready("denied");
  expect(denied.rows).toEqual([]);
  expect(row.choose()).toBe(false);
  expect(x.f.memory.readingPresentation()).toEqual(before);
});

it("retiring browsing inside an accepted action permits a fresh open while rejecting old callbacks", async () => {
  const x = await fixture();
  x.chooser.open();
  const old = await x.ready("choose-temple");
  x.commit(() => x.chooser.retire());
  expect(old.actions.refresh()).toBe(false);
  expect(old.actions.cancel()).toBe(false);
  expect(x.chooser.open()).toBe(true);
  await x.ready("choose-temple");
  expect(x.fetcher).toHaveBeenCalledTimes(2);
});

it.each([
  "authentication-required",
  "temporarily-unavailable",
  "network",
] as const)(
  "reports directory %s without changing the reading",
  async (kind) => {
    const x = await fixture(),
      before = x.f.memory.readingPresentation();
    x.respond(async (_path, body) => {
      if (kind === "network") throw Error("Synthetic offline");
      return {
        version: 1,
        requestId: body.requestId,
        ownerId: body.expectedActorId,
        kind,
      };
    });
    x.chooser.open();
    await x.ready(kind === "network" ? "temporarily-unavailable" : kind);
    expect(x.model!.rows).toEqual([]);
    expect(x.model!.temples).toEqual([]);
    expect(x.f.memory.readingPresentation()).toEqual(before);
  },
);
it.each(["directory", "page"] as const)(
  "cancel before queued %s I/O starts prevents that request",
  async (kind) => {
    const x = await fixture();
    x.chooser.open();
    if (kind === "page") {
      const directory = await x.ready("choose-temple");
      expect(directory.actions.chooseTemple("not a listed temple")).toBe(false);
      directory.actions.chooseTemple(x.temples[0].templeId);
    }
    expect(x.model!.actions.cancel()).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(x.fetcher).toHaveBeenCalledTimes(kind === "directory" ? 0 : 1);
    expect(x.model).toBeNull();
  },
);
it("checks the actual ticket again inside metadata publication and refuses closed browsing", async () => {
  const x = await fixture(),
    held = deferred();
  x.respond(async (_path, body) => {
    await held.promise;
    return {
      version: 1,
      requestId: body.requestId,
      ownerId: body.expectedActorId,
      kind: "available",
      temples: x.temples,
    };
  });
  x.chooser.open();
  await vi.waitFor(() => expect(x.fetcher).toHaveBeenCalledOnce());
  const count = x.publish.mock.calls.length,
    original = x.coordinator.commit.bind(x.coordinator);
  const attempt = vi
    .spyOn(x.coordinator, "commit")
    .mockImplementation((operation, write) => {
      x.replaceTicket();
      return original(operation, write);
    });
  held.resolve();
  await vi.waitFor(() => expect(attempt).toHaveBeenCalledOnce());
  expect(x.publish).toHaveBeenCalledTimes(count);
  x.chooser.close();
  expect(x.chooser.open()).toBe(false);
});
it("a completed last page has no implicit next request", async () => {
  const x = await fixture();
  x.chooser.open();
  (await x.ready("choose-temple")).actions.chooseTemple(x.temples[0].templeId);
  const page = await x.ready("available"),
    count = x.fetcher.mock.calls.length;
  expect(page.actions.more()).toBe(false);
  expect(x.fetcher).toHaveBeenCalledTimes(count);
});

it("private reading expiry refuses browsing before any metadata request", async () => {
  const x = await fixture();
  x.f.now += 14 * 24 * 60 * 60 * 1000;
  expect(x.chooser.open()).toBe(false);
  expect(x.fetcher).not.toHaveBeenCalled();
  expect(x.publish).not.toHaveBeenCalled();
});
