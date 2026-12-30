// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readRitualParticipantBindingSchema } from "@/doc/ritualParticipantBindings";
import { RitualParticipantMemory } from "@/doc/ritualParticipantMemory";
import { createEnglishParticipantSettings } from "@/doc/ritualParticipants";
import * as readerModule from "@/doc/ritualReaderV2";
import { sendRitualPublication } from "@/doc/sqlEditorClient";
import LocaleProvider from "@/i18n/LocaleProvider";
import LocaleTheme from "@/i18n/LocaleTheme";
import { createUuidV7 } from "@/lib/ids";
import { messages } from "@/locales/en/messages.js";
import { type BrowserOfflineRuntime } from "@/offline/browserRuntime";
import { CEREMONY_CONTEXT_PATH } from "@/offline/ceremonyContextClient";
import {
  ceremonyContextResponseScope,
  parseCeremonyContextRequest,
} from "@/offline/ceremonyContextContract";
import {
  ceremonyDiscoveryScope,
  parseCeremonyDiscoveryRequest,
} from "@/offline/ceremonyDiscoveryContract";
import {
  CEREMONY_DISCOVERY_PATH,
  CEREMONY_TEMPLES_PATH,
} from "@/offline/ceremonyMetadataClient";
import { parseCeremonyTempleRequest } from "@/offline/ceremonyTempleContract";
import {
  OfflineLifecycleCoordinator,
  type OfflineLifecycleEnvironment,
} from "@/offline/lifecycle";
import { LockedRecoveryQueue } from "@/offline/recovery";
import { OfflineRitualRepository } from "@/offline/repository";
import { RitualOfflineDatabase } from "@/offline/storage";
import { parseTempleContextRequest } from "@/offline/templeContextContract";
import { templeContextSha256 } from "@/offline/templeContextTransport";
import {
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "@/temples/ceremonyPayload";
import {
  authorizeSyntheticReader,
  createSyntheticReaderDelivery,
  createSyntheticWireReaderDelivery,
  installSyntheticReader,
  SYNTHETIC_READER_OWNER as OWNER,
  SYNTHETIC_READER_RITUAL as RITUAL,
  syntheticReaderGrant,
  SYNTHETIC_READER_TITLE as TITLE,
} from "../../../../scripts/ritual-participants-feasibility/private-reader-seed";
import PrivateRitualReader from "./PrivateRitualReader";

const mock = vi.hoisted(() => ({
  runtime: null as BrowserOfflineRuntime | null,
  pathname: "/doc/019af085-0000-7000-8000-000000000002",
  refresh: vi.fn(async (..._args: unknown[]) => false),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mock.pathname,
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/offline/browserRuntime", () => ({
  getBrowserOfflineRuntime: () => mock.runtime,
}));
vi.mock("@/offline/ritualDownload", () => ({
  refreshOfflineRitual: (...args: unknown[]) => mock.refresh(...args),
}));
type RefreshOptions = NonNullable<
  Parameters<typeof import("@/offline/ritualDownload").refreshOfflineRitual>[3]
>;
function refreshOptions(
  index = mock.refresh.mock.calls.length - 1,
): RefreshOptions {
  return mock.refresh.mock.calls[index][3] as RefreshOptions;
}
function unavailableRefresh(...args: unknown[]) {
  const options = args[3] as RefreshOptions | undefined;
  if (options?.report) options.report.outcome = "unavailable";
  return Promise.resolve(false);
}

const fixtures: {
  coordinator: OfflineLifecycleCoordinator;
  database: RitualOfflineDatabase;
}[] = [];
beforeEach(() => {
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("crypto", webcrypto);
  mock.pathname = `/doc/${RITUAL}`;
  history.replaceState(null, "", mock.pathname);
  localStorage.clear();
  // A completed network failure reports unavailable. Null outcome is reserved
  // for the separate no-operation-started contract.
  mock.refresh.mockReset().mockImplementation(unavailableRefresh);
});
afterEach(() => {
  cleanup();
  for (const f of fixtures.splice(0)) {
    f.coordinator.dispose();
    f.database.close();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mock.runtime = null;
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function fixture(version: 1 | 2 = 2) {
  let now = Date.now(),
    visible = true,
    timerId = 0,
    urlId = 0;
  const database = new RitualOfflineDatabase(
    `synthetic-reader-${createUuidV7()}`,
    { indexedDB: new IDBFactory(), IDBKeyRange },
  );
  const repository = new OfflineRitualRepository(database, () => now);
  const account = await repository.activateAccount(OWNER);
  const delivery = await createSyntheticReaderDelivery(account, version);
  await installSyntheticReader(repository, account, delivery);
  const listeners = new Set<
    (state: OfflineLifecycleCoordinator["state"]) => void
  >();
  let onMessage: ((value: unknown) => void) | undefined;
  const timers = new Map<number, () => void>();
  const environment: OfflineLifecycleEnvironment = {
    document: new EventTarget(),
    window: new EventTarget(),
    visible: () => visible,
    now: () => now,
    setTimer: (callback) => {
      const id = ++timerId;
      timers.set(id, callback);
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id as number);
    },
    createObjectURL: vi.fn(() => `blob:synthetic-reader-${++urlId}`),
    revokeObjectURL: vi.fn(),
    messages: {
      post: vi.fn(),
      subscribe: (listener) => {
        onMessage = listener;
        return () => {
          onMessage = undefined;
        };
      },
    },
  };
  const recovery = new LockedRecoveryQueue();
  const coordinator = new OfflineLifecycleCoordinator(
    repository,
    environment,
    recovery,
    {
      state: (state) => {
        for (const listener of listeners) listener(state);
      },
    },
  );
  let started: Promise<void> | undefined;
  const runtime: BrowserOfflineRuntime = {
    repository,
    coordinator,
    recovery,
    start: () => (started ??= coordinator.start()),
    refreshVerifiedAccount: () => coordinator.activateVerifiedAccount(OWNER),
    signOut: () => coordinator.signOut(),
    subscribeState: (listener) => {
      listeners.add(listener);
      listener(coordinator.state);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  mock.runtime = runtime;
  fixtures.push({ coordinator, database });
  const adopt = vi.spyOn(RitualParticipantMemory.prototype, "adopt");
  return {
    database,
    repository,
    get now() {
      return now;
    },
    coordinator,
    environment,
    account,
    delivery,
    get memory() {
      return adopt.mock.contexts.at(-1) as RitualParticipantMemory;
    },
    mount(props: Parameters<typeof PrivateRitualReader>[0] = {}) {
      return render(
        <LocaleProvider locale="en" messages={messages} policy="private">
          <LocaleTheme>
            <PrivateRitualReader {...props} />
          </LocaleTheme>
        </LocaleProvider>,
      );
    },
    async ready() {
      await screen.findByRole("heading", { name: TITLE });
    },
    hide() {
      visible = false;
      (environment.document as EventTarget).dispatchEvent(
        new Event("visibilitychange"),
      );
    },
    resume() {
      visible = true;
      (environment.document as EventTarget).dispatchEvent(
        new Event("visibilitychange"),
      );
    },
    message(value: unknown) {
      onMessage?.(value);
    },
    focus() {
      (environment.window as EventTarget).dispatchEvent(new Event("focus"));
    },
    advance(value: number) {
      now = value;
      for (const callback of [...timers.values()]) callback();
    },
  };
}
function form() {
  return within(
    screen.getByRole("form", { name: "Reading settings for Stolistes" }),
  );
}
function openParticipant() {
  fireEvent.click(
    screen
      .getByText("Stolistes", { selector: "summary bdi" })
      .closest("summary")!,
  );
}
function setEdits() {
  openParticipant();
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Soror" },
  });
  fireEvent.change(form().getByLabelText("Pronouns"), {
    target: { value: "they" },
  });
  fireEvent.click(
    form().getByRole("button", { name: "Apply to this reading" }),
  );
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Unfinished local title" },
  });
}
function expectNoUnfinishedInput() {
  expect(
    [...document.querySelectorAll("input")].map((input) => input.value),
  ).not.toContain("Unfinished local title");
}
function expectEdits() {
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Soror Stolistes. They are ready.");
  openParticipant();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Unfinished local title");
}
it.each([1, 2] as const)(
  "reads actual repository profile%s and binds verified original image paths",
  async (version) => {
    const f = await fixture(version);
    f.mount();
    await f.ready();
    expect(
      screen.getByAltText("Synthetic illustration").getAttribute("src"),
    ).toBe("blob:synthetic-reader-1#part");
    expect(f.environment.createObjectURL).toHaveBeenCalledOnce();
    if (version === 1)
      expect(screen.getByText("Synthetic legacy reader body")).toBeTruthy();
    else
      expect(
        screen.getByRole("region", { name: "Ritual reading" }).textContent,
      ).toContain("Frater Stolistes");
    expect(
      (await f.repository.readSupportedBundle(f.account, RITUAL))?.renderedJson,
    ).toBe(f.delivery.bundle.renderedJson);
  },
);
it("B2 keeps a loading spinner without an unavailable flash while a renewal's asset read is deferred", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const entered = deferred<void>(),
    release = deferred<void>(),
    refreshed = deferred<void>();
  const original = f.repository.readAsset.bind(f.repository);
  vi.spyOn(f.repository, "readAsset").mockImplementationOnce(
    async (...args) => {
      const blob = await original(...args);
      entered.resolve();
      await release.promise;
      return blob;
    },
  );
  mock.refresh.mockImplementationOnce(async (...args) => {
    await authorizeSyntheticReader(f.repository, f.account, f.delivery.bundle);
    await f.coordinator.changed();
    const options = args[3] as RefreshOptions;
    if (options.report) options.report.outcome = "current";
    refreshed.resolve();
    return true;
  });
  try {
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await refreshed.promise;
      await entered.promise;
      await mock.refresh.mock.results.at(-1)!.value;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(
      screen.queryByRole("progressbar", { name: "Loading ritual" }),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(f.memory.readApplied().stolistes.title).toBe("Soror");
    await act(async () => {
      release.resolve();
    });
    await f.ready();
    expectEdits();
  } finally {
    release.resolve();
  }
});
it.each(["no-account", "cleanup-pending"] as const)(
  "B1 clears retained memory and settles the UI after missed peer %s on resume",
  async (kind) => {
    const f = await fixture();
    f.mount();
    await f.ready();
    setEdits();
    const memory = f.memory;
    act(() => f.hide());
    expect(memory.readApplied().stolistes.title).toBe("Soror");
    await f.database.device.put({
      key: "active",
      account: kind === "no-account" ? null : f.account,
      cleanupOwnerId: kind === "cleanup-pending" ? OWNER : null,
    });
    await act(async () => {
      f.resume();
    });
    await waitFor(() => expect(f.coordinator.state.phase).toBe("locked"));
    expect(screen.queryByRole("alert")).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "unavailable on this device",
    );
    expect(memory.readApplied()).toEqual({});
    expect(document.body.textContent).not.toContain(TITLE);
    expectNoUnfinishedInput();
  },
);
it("same-artifact hidden/resume revalidation restores only preferences after a fresh authorized load", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const firstImage = screen
    .getByAltText("Synthetic illustration")
    .getAttribute("src")!
    .split("#")[0];
  act(() => f.hide());
  expect(document.body.textContent).not.toContain(TITLE);
  expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(firstImage);
  expect(f.memory.readApplied().stolistes.title).toBe("Soror");
  await act(async () => {
    f.resume();
  });
  await f.ready();
  expectEdits();
});
it("artifact replacement resets applied settings and unfinished drafts", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const replacement = await createSyntheticReaderDelivery(f.account);
  await installSyntheticReader(f.repository, f.account, replacement);
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Frater Stolistes. He is ready.");
  openParticipant();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
});
it("explicit denial clears memory and protected DOM through actual permission/coordinator gates", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory,
    pending = await f.repository.beginCheck(f.account, RITUAL);
  await f.repository.acceptPermission(pending, {
    requestId: pending.requestId,
    ownerId: OWNER,
    ritualId: RITUAL,
    kind: "denied",
  });
  await act(async () => {
    await f.coordinator.changed();
  });
  expect(screen.getByRole("alert").textContent).toContain(
    "unavailable on this device",
  );
  expect(memory.readApplied()).toEqual({});
  expect(document.body.textContent).not.toContain(TITLE);
  expect(document.body.textContent).not.toContain("Soror Stolistes");
});

it("releases a partially minted batch on unchanged-copy corruption and clears preferences", async () => {
  const f = await fixture();
  const two = await createSyntheticReaderDelivery(f.account, 2, RITUAL, 2);
  await installSyntheticReader(f.repository, f.account, two);
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory,
    second = two.assets[1];
  const row = await f.database.assets.get([
    OWNER,
    RITUAL,
    two.bundle.bundleId,
    second.key,
  ]);
  await f.database.assets.put({
    ...row!,
    blob: new Blob(["X".repeat(second.bytes)], { type: second.mime }),
  });
  const snapshots = vi.spyOn(f.repository, "readSupportedBundle");
  vi.mocked(f.environment.createObjectURL).mockClear();
  await act(async () => {
    await f.coordinator.changed();
  });
  await screen.findByRole("alert");
  expect(f.coordinator.state.phase).toBe("ready");
  expect(snapshots).toHaveBeenCalledTimes(2);
  expect(f.environment.createObjectURL).toHaveBeenCalledOnce();
  expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(
    "blob:synthetic-reader-3",
  );
  // The provisional alert precedes the one async identity reread settling corruption.
  await waitFor(() => expect(memory.readApplied()).toEqual({}));
  expect(document.body.textContent).not.toContain(TITLE);
});
it("rereads identity once on a concurrent install without retrying rendering or network", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const replacement = await createSyntheticReaderDelivery(f.account);
  const original = f.repository.readAsset.bind(f.repository);
  const asset = vi
    .spyOn(f.repository, "readAsset")
    .mockImplementationOnce(async (...args) => {
      await installSyntheticReader(f.repository, f.account, replacement);
      return original(...args);
    });
  const snapshots = vi.spyOn(f.repository, "readSupportedBundle");
  vi.mocked(f.environment.createObjectURL).mockClear();
  mock.refresh.mockClear();
  await act(async () => {
    await f.coordinator.changed();
  });
  await screen.findByRole("alert");
  expect(asset).toHaveBeenCalledOnce();
  expect(snapshots).toHaveBeenCalledTimes(2);
  expect(f.environment.createObjectURL).not.toHaveBeenCalled();
  expect(mock.refresh).not.toHaveBeenCalled();
  expect(f.memory.readApplied().stolistes.title).toBe("Soror");
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  expect(f.memory.readApplied()).toEqual({});
});
it("a silent objectURL abort reaches a terminal alert without clearing same-artifact preferences", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  vi.spyOn(f.coordinator, "objectURL").mockReturnValueOnce(null);
  await act(async () => {
    await f.coordinator.changed();
  });
  await screen.findByRole("alert");
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(f.memory.readApplied().stolistes.title).toBe("Soror");
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  expectEdits();
});
it("definitive denial settles a soft load and its late asset cannot repaint", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory,
    entered = deferred<void>(),
    release = deferred<void>();
  const original = f.repository.readAsset.bind(f.repository);
  vi.spyOn(f.repository, "readAsset").mockImplementationOnce(
    async (...args) => {
      const blob = await original(...args);
      entered.resolve();
      await release.promise;
      return blob;
    },
  );
  try {
    await act(async () => {
      await f.coordinator.changed();
      await entered.promise;
    });
    expect(
      screen.getByRole("progressbar", { name: "Loading ritual" }),
    ).toBeTruthy();
    const pending = await f.repository.beginCheck(f.account, RITUAL);
    await f.repository.acceptPermission(pending, {
      requestId: pending.requestId,
      ownerId: OWNER,
      ritualId: RITUAL,
      kind: "denied",
    });
    await act(async () => {
      await f.coordinator.changed();
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(memory.readApplied()).toEqual({});
    await act(async () => {
      release.resolve();
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.body.textContent).not.toContain(TITLE);
  } finally {
    release.resolve();
  }
});
it("same-owner revalidation shows loading while keeping provisional memory closed to late writes", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory,
    entered = deferred<void>(),
    release = deferred<void>();
  const original = f.repository.activateAccount.bind(f.repository);
  vi.spyOn(f.repository, "activateAccount").mockImplementationOnce(
    async (...args) => {
      entered.resolve();
      await release.promise;
      return original(...args);
    },
  );
  let transition!: Promise<boolean>;
  try {
    await act(async () => {
      transition = f.coordinator.activateVerifiedAccount(OWNER);
      await entered.promise;
    });
    expect(
      screen.getByRole("progressbar", { name: "Loading ritual" }),
    ).toBeTruthy();
    expect(memory.readApplied().stolistes.title).toBe("Soror");
    memory.apply("stolistes", {
      ...memory.readApplied().stolistes,
      title: "Late write",
    });
    expect(memory.readApplied().stolistes.title).toBe("Soror");
    await act(async () => {
      release.resolve();
      await transition;
    });
    await f.ready();
    expectEdits();
  } finally {
    release.resolve();
  }
});
it("superseded loads release only their own partial batch after the newer load commits", async () => {
  const f = await fixture();
  const two = await createSyntheticReaderDelivery(f.account, 2, RITUAL, 2);
  await installSyntheticReader(f.repository, f.account, two);
  const register = vi.spyOn(f.coordinator, "register");
  f.mount();
  await f.ready();
  const view = register.mock.calls[0][0],
    entered = deferred<void>(),
    release = deferred<void>();
  const original = f.repository.readAsset.bind(f.repository);
  let calls = 0;
  vi.spyOn(f.repository, "readAsset").mockImplementation(async (...args) => {
    const blob = await original(...args);
    if (++calls === 2) {
      entered.resolve();
      await release.promise;
    }
    return blob;
  });
  try {
    await act(async () => {
      view.available();
      await entered.promise;
    });
    await act(async () => {
      view.available();
    });
    await waitFor(() =>
      expect(
        screen.getByAltText("Synthetic illustration").getAttribute("src"),
      ).toBe("blob:synthetic-reader-4#part"),
    );
    await act(async () => {
      release.resolve();
    });
    await waitFor(() =>
      expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(
        "blob:synthetic-reader-3",
      ),
    );
    expect(
      screen.getByAltText("Synthetic illustration").getAttribute("src"),
    ).toBe("blob:synthetic-reader-4#part");
    expect(f.environment.revokeObjectURL).not.toHaveBeenCalledWith(
      "blob:synthetic-reader-4",
    );
    expect(f.environment.revokeObjectURL).not.toHaveBeenCalledWith(
      "blob:synthetic-reader-5",
    );
  } finally {
    release.resolve();
  }
});
it("signout removes protected DOM, closes personal memory and revokes its display URLs", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory;
  await act(async () => {
    await f.coordinator.signOut();
  });
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(memory.readApplied()).toEqual({});
  expect(document.body.textContent).not.toContain(TITLE);
  expectNoUnfinishedInput();
  expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(
    "blob:synthetic-reader-1",
  );
});
it("a closing epoch with an unchanged device row keeps the alert after focus instead of spinning", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory;
  await act(async () => {
    f.message({
      version: 1,
      sender: createUuidV7(),
      id: createUuidV7(),
      kind: "closing",
      epoch: f.account.epoch,
    });
  });
  await waitFor(() => expect(f.coordinator.state.phase).toBe("locked"));
  expect(memory.readApplied()).toEqual({});
  const device = await f.database.device.get("active");
  expect(device?.key).toBe("active");
  expect(device?.key === "active" ? device.account : null).toEqual(f.account);
  await act(async () => {
    f.focus();
  });
  await waitFor(() => {
    expect(f.coordinator.state.phase).toBe("locked");
    expect(f.coordinator.state.lockReason).toBe("resume");
  });
  expect(screen.queryByRole("alert")).not.toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(document.body.textContent).not.toContain(TITLE);
  expect(
    [...document.querySelectorAll("input")].some(
      (input) => input.value === "Unfinished local title",
    ),
  ).toBe(false);
});
it("actual lease expiry clears personal memory and revokes the displayed artifact", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory;
  const authorization = await f.database.authorizations.get([OWNER, RITUAL]);
  expect(authorization?.grant).toBeTruthy();
  await act(async () => {
    f.advance(authorization!.grant!.expiresAtMs);
    await f.coordinator.changed();
  });
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(memory.readApplied()).toEqual({});
  expect(document.body.textContent).not.toContain(TITLE);
  expectNoUnfinishedInput();
  expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(
    "blob:synthetic-reader-1",
  );
});
it("boundary defaults retry clears view-owned applied settings and drafts across revalidation", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const drafts = vi.spyOn(RitualParticipantMemory.prototype, "writeDraft");
  const original = readerModule.materializeRitualReaderV2;
  let fail = false;
  vi.spyOn(readerModule, "materializeRitualReaderV2").mockImplementation(
    (profile, layers) => {
      if (fail) throw Error("Synthetic participant failure");
      return original(profile, layers);
    },
  );
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory;
  const fingerprint = drafts.mock.calls.at(-1)![1].fingerprint;
  expect(memory.readDraft("stolistes", fingerprint)?.draft.title).toBe(
    "Unfinished local title",
  );
  fail = true;
  await act(async () => {
    await f.coordinator.changed();
  });
  const retry = await screen.findByRole("button", {
    name: "Try again with document defaults",
  });
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  expect(memory.readApplied().stolistes.title).toBe("Soror");
  expect(memory.readDraft("stolistes", fingerprint)?.draft.title).toBe(
    "Unfinished local title",
  );
  fail = false;
  fireEvent.click(retry);
  expect(memory.readApplied()).toEqual({});
  expect(memory.readDraft("stolistes", fingerprint)).toBeNull();
  await act(async () => {
    f.hide();
    f.resume();
  });
  await f.ready();
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Frater Stolistes. He is ready.");
  openParticipant();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
});
it("local form edits never rewrite stored bundles, preferences storage, URLs or transport", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  const before = await f.database.bundles.toArray();
  const storage = vi.spyOn(Storage.prototype, "setItem"),
    historyWrite = vi.spyOn(history, "replaceState");
  mock.refresh.mockClear();
  setEdits();
  expect(await f.database.bundles.toArray()).toEqual(before);
  expect(storage).not.toHaveBeenCalled();
  expect(historyWrite).not.toHaveBeenCalled();
  expect(mock.refresh).not.toHaveBeenCalled();
  expect(f.memory.readApplied().stolistes.title).toBe("Soror");
});
it.each(["resolved", "downloaded"] as const)(
  "reads a legacy route through its %s canonical binding and checks the alias on refresh",
  async (source) => {
    const f = await fixture();
    const alias = "000000000000000000000085";
    if (source === "downloaded") {
      const pending = await f.repository.beginCheck(f.account, RITUAL);
      await f.repository.acceptPermission(
        pending,
        syntheticReaderGrant(pending),
        {
          bundleId: f.delivery.bundle.bundleId,
          manifestSha256: f.delivery.bundle.manifestSha256,
          outputFormatVersion: "2",
          routeAlias: alias,
        },
      );
    }
    mock.pathname = `/doc/${alias}`;
    history.replaceState(null, "", mock.pathname);
    f.mount(
      source === "resolved"
        ? { resolvedRitualId: RITUAL, routeAlias: alias }
        : {},
    );
    await f.ready();
    expect(
      screen.getByAltText("Synthetic illustration").getAttribute("src"),
    ).toBe("blob:synthetic-reader-1#part");
    await waitFor(() => expect(mock.refresh).toHaveBeenCalled());
    expect(mock.refresh.mock.calls[0][2]).toBe(RITUAL);
    expect(mock.refresh.mock.calls[0][3]).toEqual(
      expect.objectContaining({ routeAlias: alias }),
    );
  },
);
it("a temporary Retry failure after an interrupted load retains edits for the next authorized reading", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  await waitFor(() => expect(mock.refresh).toHaveBeenCalled());
  setEdits();
  const memory = f.memory;
  vi.spyOn(f.coordinator, "objectURL").mockReturnValueOnce(null);
  await act(async () => {
    await f.coordinator.changed();
  });
  await screen.findByRole("alert");
  mock.refresh
    .mockClear()
    .mockRejectedValueOnce(Error("Synthetic offline network"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(memory.readApplied().stolistes.title).toBe("Soror");
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  expectEdits();
});
it("a storage read failure clears personal memory, withholds prose, and recovers with document defaults", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  setEdits();
  const memory = f.memory;
  vi.spyOn(f.repository, "readAsset").mockRejectedValueOnce(
    Error("Synthetic storage failure"),
  );
  await act(async () => {
    await f.coordinator.changed();
  });
  await screen.findByRole("alert");
  expect(memory.readApplied()).toEqual({});
  expect(document.body.textContent).not.toContain(TITLE);
  expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(
    "blob:synthetic-reader-1",
  );
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Frater Stolistes. He is ready.");
  openParticipant();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
});

async function settledRepairReader() {
  const f = await fixture();
  f.mount();
  await f.ready();
  await waitFor(() => expect(mock.refresh).toHaveBeenCalled());
  await act(async () => {
    await mock.refresh.mock.results.at(-1)!.value;
  });
  mock.refresh.mockClear();
  return f;
}
async function corruptCurrentReader(f: Awaited<ReturnType<typeof fixture>>) {
  const account = f.coordinator.state.account;
  if (!account) throw Error("Missing positively active account");
  const copy = await f.repository.readSupportedBundle(account, RITUAL);
  if (!copy) throw Error("Missing positively installed reader copy");
  const asset = copy.assets[0];
  const row = await f.database.assets.get([
    account.ownerId,
    RITUAL,
    copy.bundleId,
    asset.key,
  ]);
  if (!row) throw Error("Missing authentic cached asset");
  await f.database.assets.put({
    ...row,
    blob: new Blob(["X".repeat(row.bytes)], { type: row.mime }),
  });
  await act(async () => {
    await f.coordinator.changed();
  });
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      "download a fresh copy",
    ),
  );
}
async function flushRepairTurn() {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

async function publishInEditor(bundleId: string, ritualId = RITUAL) {
  const operationId = createUuidV7();
  const response = new Response(
    JSON.stringify({
      ok: true,
      state: "completed",
      replayed: false,
      receipt: { operationId, ritualId, bundleId, publishedAtMs: Date.now() },
    }),
    {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store",
      },
    },
  );
  Object.defineProperty(response, "url", {
    value: location.origin + "/api/rituals/publication",
  });
  const result = await sendRitualPublication(
    {
      version: 1,
      operationId,
      ritualId,
      expectedActorId: OWNER,
      expectedRevisionId: createUuidV7(),
      expectedVersion: 1,
    },
    new AbortController().signal,
    async () => response,
  );
  expect(result?.ok).toBe(true);
}

it("checks a missing reading after publication and on return, but stops after denial", async () => {
  const f = await fixture();
  await f.database.bundles.clear();
  f.mount();
  await screen.findByRole("alert");
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledOnce());
  await act(async () => {
    await publishInEditor(createUuidV7());
  });
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledTimes(2));
  expect(refreshOptions().replaceFor).toBeUndefined();
  mock.refresh.mockImplementationOnce(async (...args) => {
    (args[3] as RefreshOptions).report!.outcome = "denied";
    return true;
  });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(mock.refresh).toHaveBeenCalledTimes(3);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(mock.refresh).toHaveBeenCalledTimes(3);
});

it("offers another published version without losing local edits and requires explicit consent", async () => {
  const f = await settledRepairReader();
  setEdits();
  await act(async () => {
    await publishInEditor(createUuidV7(), createUuidV7());
    await publishInEditor(f.delivery.bundle.bundleId);
  });
  await flushRepairTurn();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(mock.refresh).not.toHaveBeenCalled();
  mock.refresh.mockImplementation(async (...args) => {
    const options = args[3] as RefreshOptions;
    options.report!.outcome = options.deferUpdate?.(f.delivery.bundle.bundleId)
      ? "deferred"
      : "unavailable";
    return true;
  });
  await act(async () => {
    f.hide();
    await publishInEditor(createUuidV7());
  });
  await act(async () => {
    f.resume();
    window.dispatchEvent(new Event("focus"));
  });
  await f.ready();
  await screen.findByRole("button", { name: "Update reading" });
  expect(screen.getByRole("alert").textContent).toContain(
    "participant settings",
  );
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(refreshOptions().report?.outcome).toBe("deferred");
  expect(f.memory.readApplied().stolistes.title).toBe("Soror");
  const started = deferred<void>(),
    release = deferred<void>();
  const read = f.repository.readAsset.bind(f.repository);
  vi.spyOn(f.repository, "readAsset").mockImplementationOnce(
    async (...args) => {
      const blob = await read(...args);
      started.resolve();
      await release.promise;
      return blob;
    },
  );
  try {
    await act(async () => {
      f.focus();
      await started.promise;
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(refreshOptions().report?.outcome).toBe("deferred");
  } finally {
    await act(async () => release.resolve());
  }
  await f.ready();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Update reading" }));
  });
  expect(mock.refresh).toHaveBeenCalledTimes(3);
  expect(refreshOptions().report?.outcome).toBe("unavailable");
  expect(screen.getByRole("button", { name: "Retry update" })).toBeTruthy();
  expect(refreshOptions().replaceFor).toBeUndefined();
  expect(f.memory.readApplied().stolistes.title).toBe("Soror");
});

it("protects an installed reading even while its first local image is still loading", async () => {
  const f = await fixture();
  const release = deferred<void>();
  const read = f.repository.readAsset.bind(f.repository);
  vi.spyOn(f.repository, "readAsset").mockImplementation(async (...args) => {
    await release.promise;
    return read(...args);
  });
  mock.refresh.mockImplementationOnce(async (...args) => {
    const options = args[3] as RefreshOptions;
    options.report!.outcome = options.deferUpdate?.(f.delivery.bundle.bundleId)
      ? "deferred"
      : "downloaded";
    return true;
  });
  f.mount();
  try {
    await waitFor(() => expect(mock.refresh).toHaveBeenCalledOnce());
    expect(refreshOptions().report?.outcome).toBe("deferred");
    expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
  } finally {
    release.resolve();
  }
  await f.ready();
  await screen.findByRole("button", { name: "Update reading" });
});

it("can accept a different version when the held image repeatedly throws during storage reads", async () => {
  const f = await fixture();
  vi.spyOn(f.repository, "readAsset").mockRejectedValue(
    Error("Storage unavailable"),
  );
  mock.refresh.mockImplementation(async (...args) => {
    const options = args[3] as RefreshOptions;
    await f.coordinator.changed();
    options.report!.outcome = options.deferUpdate?.(f.delivery.bundle.bundleId)
      ? "deferred"
      : "unavailable";
    return true;
  });
  f.mount();
  const button = await screen.findByRole("button", { name: "Update reading" });
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(refreshOptions().report?.outcome).toBe("deferred");
  expect(document.body.textContent).not.toContain(TITLE);
  await act(async () => {
    fireEvent.click(button);
  });
  await screen.findByRole("button", { name: "Retry update" });
  expect(mock.refresh).toHaveBeenCalledTimes(2);
  expect(refreshOptions().report?.outcome).toBe("unavailable");
  expect(document.body.textContent).not.toContain(TITLE);
});

it("bounds automatic repair even when the same damaged copy remains installed", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  mock.refresh.mockImplementation(async (...args) => {
    const options = args[3] as RefreshOptions;
    options.report!.outcome = options.replaceFor ? "unavailable" : "current";
    await f.coordinator.changed();
    return true;
  });
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledTimes(2));
  expect(refreshOptions(1).replaceFor).toEqual(f.account);
  await screen.findByRole("alert");
  await act(async () => {
    await f.coordinator.changed();
  });
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledTimes(2);
});

it("keeps startup and an actual online Event ordinary, while unavailable Retry pins replacement", async () => {
  const f = await fixture();
  f.mount();
  await f.ready();
  await waitFor(() => expect(mock.refresh).toHaveBeenCalled());
  expect(refreshOptions()).not.toHaveProperty("replaceFor");
  await act(async () => {
    await mock.refresh.mock.results.at(-1)!.value;
  });
  mock.refresh.mockClear();
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(refreshOptions()).not.toHaveProperty("replaceFor");
  await corruptCurrentReader(f);
  mock.refresh.mockClear();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(refreshOptions().replaceFor).toEqual(f.account);
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledOnce();
});

it("coalesces same-turn unavailable Retry requests without claiming real double-click suppression", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  await act(async () => {
    const retry = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    fireEvent.click(retry);
  });
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(refreshOptions().replaceFor).toEqual(f.account);
});

it("keeps one pending replacement while an ordinary refresh is in flight", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  const entered = deferred<void>(),
    release = deferred<void>();
  mock.refresh.mockImplementationOnce(async (...args) => {
    entered.resolve();
    await release.promise;
    return unavailableRefresh(...args);
  });
  try {
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await entered.promise;
    });
    expect(refreshOptions(0)).not.toHaveProperty("replaceFor");
    await act(async () => {
      const retry = screen.getByRole("button", { name: "Retry" });
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    expect(mock.refresh).toHaveBeenCalledOnce();
  } finally {
    await act(async () => {
      release.resolve();
    });
  }
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledTimes(2));
  expect(refreshOptions(1).replaceFor).toEqual(f.account);
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledTimes(2);
});

it("keeps loading and locked Retry ordinary", async () => {
  const f = await settledRepairReader(),
    entered = deferred<void>(),
    release = deferred<void>();
  const read = f.repository.readAsset.bind(f.repository);
  vi.spyOn(f.repository, "readAsset").mockImplementationOnce(
    async (...args) => {
      const blob = await read(...args);
      entered.resolve();
      await release.promise;
      return blob;
    },
  );
  try {
    await act(async () => {
      f.focus();
      await entered.promise;
    });
    expect(
      screen.getByRole("progressbar", { name: "Loading ritual" }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(refreshOptions()).not.toHaveProperty("replaceFor");
  } finally {
    await act(async () => {
      release.resolve();
    });
  }
  await f.ready();
  mock.refresh.mockClear();
  f.memory.clear();
  await act(async () => {
    f.hide();
  });
  expect(screen.getByRole("alert").textContent).not.toContain(
    "download a fresh copy",
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  expect(mock.refresh).not.toHaveBeenCalled();
  await act(async () => {
    f.resume();
  });
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledOnce());
  expect(refreshOptions()).not.toHaveProperty("replaceFor");
});

it("retains a not-started repair for a later wake without spinning", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  // This is the genuine null-report contract: beginPermissionCheck returned null.
  mock.refresh.mockImplementationOnce(async () => false);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledOnce();
  expect(refreshOptions(0).report?.outcome).toBeNull();
  expect(refreshOptions(0).replaceFor).toEqual(f.account);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(mock.refresh).toHaveBeenCalledTimes(2);
  expect(refreshOptions(1).replaceFor).toEqual(f.account);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(mock.refresh).toHaveBeenCalledTimes(3);
  expect(refreshOptions(2)).not.toHaveProperty("replaceFor");
});

it("uses one independently queued wake after a repair cannot start", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  const notStarted = deferred<boolean>();
  mock.refresh.mockImplementationOnce(() => notStarted.promise);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  expect(mock.refresh).toHaveBeenCalledOnce();
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(mock.refresh).toHaveBeenCalledOnce();
  await act(async () => notStarted.resolve(false));
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledTimes(2);
  expect(refreshOptions(0).report?.outcome).toBeNull();
  expect(refreshOptions(1).replaceFor).toEqual(f.account);
  expect(refreshOptions(1).report?.outcome).toBe("unavailable");
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledTimes(2);
});

it("does not retry an accepted supersession or failed offline replacement automatically", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  mock.refresh.mockImplementationOnce(async (...args) => {
    (args[3] as RefreshOptions).report!.outcome = "interrupted";
    return false; // Another accepted check won; no onInterrupted callback.
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledOnce();
  mock.refresh.mockClear().mockRejectedValueOnce(Error("Synthetic offline"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledOnce();
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(mock.refresh).toHaveBeenCalledTimes(2);
  expect(refreshOptions(1)).not.toHaveProperty("replaceFor");
});

it("resumes an interrupted same-account repair only after visibility returns", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  mock.refresh.mockImplementationOnce(async (...args) => {
    f.hide();
    const options = args[3] as RefreshOptions;
    options.report!.outcome = "interrupted";
    options.onInterrupted?.();
    return false;
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  await flushRepairTurn();
  expect(mock.refresh).toHaveBeenCalledOnce();
  await act(async () => {
    f.resume();
  });
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledTimes(2));
  expect(refreshOptions(1).replaceFor).toEqual(f.account);
});

it("drops a queued old epoch through A to B to A account replacement", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  expect(mock.refresh).not.toHaveBeenCalled();
  await act(async () => {
    await f.coordinator.activateVerifiedAccount(createUuidV7());
    await f.coordinator.activateVerifiedAccount(OWNER);
  });
  expect(f.coordinator.state.account?.ownerId).toBe(OWNER);
  expect(f.coordinator.state.account?.epoch).not.toBe(f.account.epoch);
  visibility.mockReturnValue("visible");
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(mock.refresh).toHaveBeenCalledOnce());
  expect(refreshOptions()).not.toHaveProperty("replaceFor");
});

it("does not let a late A interruption erase B's explicit pending repair", async () => {
  const f = await settledRepairReader();
  await corruptCurrentReader(f);
  const entered = deferred<void>(),
    release = deferred<void>();
  let oldOptions: RefreshOptions | undefined;
  mock.refresh.mockImplementationOnce(async (...args) => {
    oldOptions = args[3] as RefreshOptions;
    entered.resolve();
    await release.promise;
    return false;
  });
  try {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await entered.promise;
    });
    expect(oldOptions?.replaceFor).toEqual(f.account);
    const other = createUuidV7();
    await act(async () => {
      await f.coordinator.activateVerifiedAccount(other);
    });
    const account = f.coordinator.state.account!;
    const next = await createSyntheticReaderDelivery(account, 2, RITUAL);
    await installSyntheticReader(f.repository, account, next);
    await corruptCurrentReader(f);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(mock.refresh).toHaveBeenCalledOnce();
    await act(async () => {
      oldOptions!.report!.outcome = "interrupted";
      oldOptions!.onInterrupted?.();
      release.resolve();
    });
    await waitFor(() => expect(mock.refresh).toHaveBeenCalledTimes(2));
    expect(refreshOptions(1).replaceFor).toEqual(account);
    expect(f.memory.readApplied()).toEqual({});
  } finally {
    await act(async () => {
      release.resolve();
    });
  }
});

it.each([
  [1, false],
  [2, false],
  [1, true],
  [2, true],
] as const)(
  "repairs a corrupt profile %s through the actual downloader, transport and reader (automatic %s)",
  async (profile, automatic) => {
    const f = await fixture(profile);
    const wire = await createSyntheticWireReaderDelivery(f.account, profile);
    await installSyntheticReader(f.repository, f.account, wire);
    Object.assign(mock.runtime!, {
      ritualOffer: profile === 2 ? "reader-v2" : "current",
    });
    f.mount();
    await f.ready();
    await waitFor(() => expect(mock.refresh).toHaveBeenCalled());
    await act(async () => {
      await mock.refresh.mock.results.at(-1)!.value;
    });
    if (profile === 2) setEdits();
    const before = await f.database.bundles.get([OWNER, RITUAL]);
    const priorURL = screen
      .getByAltText("Synthetic illustration")
      .getAttribute("src")!;
    await corruptCurrentReader(f);
    expect(document.body.textContent).not.toContain(TITLE);
    expect(f.environment.revokeObjectURL).toHaveBeenCalledWith(
      priorURL.split("#")[0],
    );
    const actual = await vi.importActual<
      typeof import("@/offline/ritualDownload")
    >("@/offline/ritualDownload");
    const requests: { path: string; method: string; version?: number }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        let response: Response;
        if (path === "/api/rituals/permission") {
          const request = JSON.parse(String(init?.body));
          requests.push({
            path,
            method: init?.method ?? "GET",
            version: request.version,
          });
          if (
            (request.version !== 3 && !(automatic && request.version === 4)) ||
            request.expectedActorId !== OWNER ||
            request.ritualId !== RITUAL
          )
            throw Error("Unexpected synthetic full-delivery request");
          response = new Response(
            JSON.stringify({
              version: request.version,
              requestId: request.requestId,
              ownerId: OWNER,
              ritualId: RITUAL,
              routeAlias: null,
              permission: {
                ...syntheticReaderGrant({
                  requestId: request.requestId,
                  ownerId: OWNER,
                  ritualId: RITUAL,
                  accountEpoch: f.account.epoch,
                  startedAtMs: f.now,
                }),
                version: 2,
                editor: null,
                rendered: { kind: "available", descriptor: wire.descriptor },
              },
              bundle: {
                bundleId: wire.bundle.bundleId,
                manifestSha256: wire.bundle.manifestSha256,
                ...(request.version === 3
                  ? { manifestJson: wire.manifestJson }
                  : {}),
              },
            }),
            {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "private, no-store",
              },
            },
          );
        } else if (path === "/api/rituals/temple-context") {
          const request = JSON.parse(String(init?.body));
          requests.push({
            path,
            method: init?.method ?? "GET",
            version: request.version,
          });
          expect(request.expectedActorId).toBe(OWNER);
          expect(request.ritualId).toBe(RITUAL);
          expect(request.expectedContentSha256).toBe(
            wire.bundle.renderedSha256,
          );
          response = new Response(
            JSON.stringify({
              version: 1,
              requestId: request.requestId,
              ownerId: OWNER,
              templeId: request.templeId,
              ritualId: RITUAL,
              locale: "en",
              contentSha256: request.expectedContentSha256,
              kind: "unavailable",
            }),
            {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "private, no-store",
              },
            },
          );
        } else {
          requests.push({ path, method: init?.method ?? "GET" });
          const asset = wire.assets.find(
            (row) =>
              path ===
              `/api/rituals/assets/${RITUAL}/${wire.bundle.bundleId}/${row.key}`,
          );
          if (!asset) throw Error("Unexpected synthetic asset URL");
          response = new Response(await asset.blob.arrayBuffer(), {
            headers: {
              "Content-Type": asset.mime,
              "Content-Length": String(asset.bytes),
              "Cache-Control": "private, no-store",
              "X-Content-SHA256": asset.sha256,
            },
          });
        }
        Object.defineProperty(response, "url", {
          value: new URL(path, location.href).href,
        });
        return response;
      }),
    );
    mock.refresh
      .mockClear()
      .mockImplementation((...args) =>
        actual.refreshOfflineRitual(
          ...(args as Parameters<typeof actual.refreshOfflineRitual>),
        ),
      );
    await act(async () => {
      if (automatic) window.dispatchEvent(new Event("online"));
      else fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    await f.ready();
    expect(mock.refresh).toHaveBeenCalledTimes(automatic ? 2 : 1);
    expect(refreshOptions().report?.outcome).toBe("downloaded");
    expect(requests).toEqual([
      ...(automatic
        ? [{ path: "/api/rituals/permission", method: "POST", version: 4 }]
        : []),
      { path: "/api/rituals/permission", method: "POST", version: 3 },
      {
        path: `/api/rituals/assets/${RITUAL}/${wire.bundle.bundleId}/${wire.assets[0].key}`,
        method: "GET",
      },
      ...(profile === 2
        ? [{ path: "/api/rituals/temple-context", method: "POST", version: 1 }]
        : []),
    ]);
    const nextURL = screen
      .getByAltText("Synthetic illustration")
      .getAttribute("src");
    expect(nextURL).not.toBe(priorURL);
    const after = await f.database.bundles.get([OWNER, RITUAL]);
    expect(after?.bundleId).toBe(before?.bundleId);
    expect(after?.manifestSha256).toBe(before?.manifestSha256);
    const restored = await f.database.assets.get([
      OWNER,
      RITUAL,
      wire.bundle.bundleId,
      wire.assets[0].key,
    ]);
    expect(await restored!.blob.text()).toBe(await wire.assets[0].blob.text());
    if (profile === 2) {
      expect(f.memory.readApplied()).toEqual({});
      expect(document.body.textContent).toContain(
        "Frater Stolistes. He is ready.",
      );
      expectNoUnfinishedInput();
    }
  },
);

async function contextFixture() {
  const f = await fixture();
  vi.spyOn(Date, "now").mockImplementation(() => f.now);
  const schema = readRitualParticipantBindingSchema(
    f.delivery.bundle.renderedJson,
  )!;
  const state = {
    title: "Soror",
    preset: "she" as "he" | "she" | "they",
    identity: "c".repeat(64),
    withdrawal: "d".repeat(64),
    kind: "available" as "available" | "denied" | "unavailable" | "selection",
    remaining: 14 * 24 * 60 * 60 * 1000,
  };
  const requests: ReturnType<typeof parseTempleContextRequest>[] = [];
  let delayed:
    | (ReturnType<typeof deferred<Response>> & { response?: Response })
    | null = null;
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/rituals/temple-context")
        throw Error("Unexpected context fixture URL");
      const request = parseTempleContextRequest(JSON.parse(String(init?.body)));
      if (!request) throw Error("Invalid synthetic context request");
      requests.push(request);
      expect(request.expectedContentSha256).toBe(
        f.delivery.bundle.renderedSha256,
      );
      const base = {
        version: 1,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        templeId: request.templeId,
        ritualId: request.ritualId,
        locale: "en",
        contentSha256: request.expectedContentSha256,
      };
      let body: unknown = { ...base, kind: state.kind };
      if (state.kind === "selection" && request.templeId === null)
        body = {
          ...base,
          kind: "temple-selection-required",
          temples: [
            {
              templeId: "019af085-0000-7000-8000-000000000099",
              name: "Synthetic private choice",
            },
          ],
        };
      if (
        state.kind === "available" ||
        (state.kind === "selection" && request.templeId !== null)
      ) {
        const { title, ...pronouns } = createEnglishParticipantSettings({
          title: state.title,
          preset: state.preset,
        });
        const contextJson = JSON.stringify({
          version: 1,
          roles: schema.roles.map((role) => ({
            role: role.role,
            needs: { title: role.title, grammar: role.grammar },
            binding:
              role.role === "stolistes"
                ? {
                    kind: "holder",
                    ...(role.title ? { title } : {}),
                    ...(role.grammar ? { pronouns } : {}),
                  }
                : { kind: "none" },
          })),
        });
        const templeId =
            request.templeId ?? "019af085-0000-7000-8000-000000000099",
          checkedAtMs = 100;
        body = {
          ...base,
          templeId,
          kind: "available",
          contextJson,
          authorization: {
            version: 1,
            leaseId: createUuidV7(),
            ownerId: request.expectedActorId,
            templeId,
            ritualId: request.ritualId,
            locale: "en",
            contentSha256: request.expectedContentSha256,
            contextIdentity: state.identity,
            withdrawalIdentity: state.withdrawal,
            contextSha256: await templeContextSha256(contextJson),
            checkedAtMs,
            expiresAtMs: checkedAtMs + 14 * 24 * 60 * 60 * 1000,
            respondedAtMs:
              checkedAtMs + 14 * 24 * 60 * 60 * 1000 - state.remaining,
          },
        };
      }
      const response = new Response(JSON.stringify(body), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "private, no-store",
        },
      });
      Object.defineProperty(response, "url", {
        value: new URL(String(input), location.href).href,
      });
      if (delayed) {
        const held = delayed;
        delayed = null;
        held.response = response;
        return await held.promise;
      }
      return response;
    },
  );
  vi.stubGlobal("fetch", fetcher);
  return Object.assign(f, {
    state,
    requests,
    fetcher,
    delay() {
      delayed = deferred<Response>();
      return delayed;
    },
  });
}
const readingText = () =>
  screen.getByRole("region", { name: "Ritual reading" }).textContent;
it("uses the original image-bearing artifact hash for context and never copies shared forms into the local editor", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  expect(f.requests[0]?.templeId).toBeNull();
  expect(f.requests[0]?.expectedContentSha256).toBe(
    f.delivery.bundle.renderedSha256,
  );
  expect(
    screen.getByAltText("Synthetic illustration").getAttribute("src"),
  ).toBe("blob:synthetic-reader-1#part");
  openParticipant();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
  const before = mock.refresh.mock.calls.length;
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await waitFor(() => expect(f.fetcher).toHaveBeenCalledTimes(2));
  expect(mock.refresh).toHaveBeenCalledTimes(before);
});
it("keeps pinned shared and local words until explicit update, then pauses locals before composing the new baseline", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  setEdits();
  expect(readingText()).toContain("Soror Stolistes. They are ready.");
  f.state.title = "Frater";
  f.state.preset = "he";
  f.state.identity = "e".repeat(64);
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await screen.findByRole("button", { name: "Use updated temple defaults" });
  expect(readingText()).toContain("Soror Stolistes. They are ready.");
  const materialize = vi.spyOn(readerModule, "materializeRitualReaderV2");
  fireEvent.click(
    screen.getByRole("button", { name: "Use updated temple defaults" }),
  );
  await waitFor(() =>
    expect(readingText()).toContain("Frater Stolistes. He is ready."),
  );
  expect(f.memory.readApplied()).toEqual({});
  expect(
    materialize.mock.calls.every(
      ([, layers]) => !layers?.local || Object.keys(layers.local).length === 0,
    ),
  ).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Reapply local settings" }),
  );
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. They are ready."),
  );
});
it("withdrawal and context denial remove only the shared layer and preserve the downloaded reading and unique draft recovery", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  const bundleBefore = await f.database.bundles.get([OWNER, RITUAL]);
  const uniqueDraft = {
    ownerId: OWNER,
    ritualId: RITUAL,
    id: createUuidV7(),
    source: "Synthetic unique recovery source",
    savedSource: "Synthetic saved source",
    expectedRevisionId: createUuidV7(),
    expectedVersion: 1,
    updatedAtMs: f.now,
    localVersion: 1,
    conflictOf: null,
  };
  await f.database.drafts.put(uniqueDraft);
  f.state.title = "Frater";
  f.state.preset = "he";
  f.state.identity = "e".repeat(64);
  f.state.withdrawal = "f".repeat(64);
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await screen.findByText(
    "Earlier temple defaults were withdrawn. This reading now uses document defaults until you choose an update.",
  );
  expect(readingText()).toContain("Frater Stolistes. He is ready.");
  expect((await f.database.bundles.get([OWNER, RITUAL]))?.bundleId).toBe(
    bundleBefore?.bundleId,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Use updated temple defaults" }),
  );
  f.state.kind = "denied";
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await screen.findByText(
    "Temple defaults are unavailable for this reading. Document defaults still work.",
  );
  expect(readingText()).toContain("Frater Stolistes. He is ready.");
  expect((await f.database.bundles.get([OWNER, RITUAL]))?.bundleId).toBe(
    bundleBefore?.bundleId,
  );
  expect(await f.database.drafts.get([OWNER, uniqueDraft.id])).toEqual(
    uniqueDraft,
  );
});
it("provisional hiding removes all DOM copies and resumes the same still-authorized context when its refresh fails", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  f.state.kind = "unavailable";
  await act(async () => {
    f.hide();
    f.advance(f.now + 61_000);
  });
  expect(document.body.textContent).not.toContain("Soror");
  expect(document.body.textContent).not.toContain(TITLE);
  expect(document.querySelector("img")).toBeNull();
  await act(async () => {
    f.resume();
  });
  await f.ready();
  await waitFor(() => expect(f.requests).toHaveLength(2));
  expect(readingText()).toContain("Soror Stolistes. She is ready.");
});
it("context expiry is applied before the first resumed composition without expiring content", async () => {
  const f = await contextFixture();
  f.state.remaining = 100;
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  await act(async () => {
    f.hide();
    f.advance(f.now + 100);
    f.resume();
  });
  await f.ready();
  expect(readingText()).toContain("Frater Stolistes. He is ready.");
  expect(
    screen.getByText(
      "This reading's temple defaults have expired. Check for a fresh copy and choose it to continue.",
    ),
  ).toBeTruthy();
  expect(await f.database.bundles.get([OWNER, RITUAL])).toBeTruthy();
});

it("a group-template choice survives provisional hides but must be made again after a new opening", async () => {
  const f = await contextFixture();
  f.state.kind = "selection";
  const mounted = f.mount();
  await f.ready();
  const choice = await screen.findByLabelText(
    "Choose a temple for this reading",
  );
  expect(readingText()).toContain("Frater Stolistes. He is ready.");
  fireEvent.change(choice, {
    target: { value: "019af085-0000-7000-8000-000000000099" },
  });
  expect(f.requests).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Use this temple" }));
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  expect(f.requests.at(-1)?.templeId).toBe(
    "019af085-0000-7000-8000-000000000099",
  );
  expect(JSON.stringify(f.memory)).not.toContain("Synthetic private choice");
  await act(async () => {
    f.hide();
    f.resume();
  });
  await f.ready();
  expect(readingText()).toContain("Soror Stolistes. She is ready.");
  mounted.unmount();
  f.mount();
  await f.ready();
  await screen.findByLabelText("Choose a temple for this reading");
  expect(f.requests.at(-1)?.templeId).toBeNull();
});
it("a late context response cannot repaint after sign-out", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  const held = f.delay();
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await waitFor(() => expect(held.response).toBeDefined());
  await act(async () => {
    await f.coordinator.signOut();
  });
  expect(document.body.textContent).not.toContain("Soror");
  await act(async () => {
    held.resolve(held.response!);
  });
  expect(document.body.textContent).not.toContain("Soror");
  expect(document.body.textContent).not.toContain(TITLE);
  expect(document.querySelector("img")).toBeNull();
});

it.each(["zero-roles", "hash-mismatch"] as const)(
  "disables context controls and requests for %s without disabling the downloaded reading",
  async (mode) => {
    const f = await contextFixture();
    const original = f.repository.readSupportedBundle.bind(f.repository);
    vi.spyOn(f.repository, "readSupportedBundle").mockImplementation(
      async (...args) => {
        const bundle = await original(...args);
        if (!bundle) return bundle;
        if (mode === "hash-mismatch")
          return { ...bundle, renderedSha256: "0".repeat(64) };
        const profile = JSON.parse(bundle.renderedJson);
        profile.children = profile.children.map((node: { type: string }) =>
          node.type === "img" ? node : { type: "note", children: [] },
        );
        const renderedJson = JSON.stringify(profile);
        expect(readRitualParticipantBindingSchema(renderedJson)?.roles).toEqual(
          [],
        );
        return {
          ...bundle,
          renderedJson,
          renderedSha256: await templeContextSha256(renderedJson),
        };
      },
    );
    f.mount();
    await f.ready();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(
      screen.queryByRole("button", { name: "Check temple defaults" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", {
        name: "Temple defaults for this reading",
      }),
    ).toBeNull();
    expect(f.requests).toHaveLength(0);
    expect(screen.getByAltText("Synthetic illustration")).toBeTruthy();
  },
);
it("offers late first defaults without replacing applied settings or an unfinished form", async () => {
  const f = await contextFixture();
  f.state.kind = "unavailable";
  f.mount();
  await f.ready();
  await waitFor(() => expect(f.requests).toHaveLength(1));
  setEdits();
  f.state.kind = "available";
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await screen.findByRole("button", { name: "Use updated temple defaults" });
  expect(readingText()).toContain("Soror Stolistes. They are ready.");
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Unfinished local title");
  expect(f.memory.contextView().suspendedCount).toBe(0);
});
it("checks after reconnect even if a pre-existing request then fails", async () => {
  const f = await contextFixture(),
    held = f.delay();
  f.mount();
  await f.ready();
  await waitFor(() => expect(held.response).toBeDefined());
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(f.requests).toHaveLength(1);
  await act(async () => {
    held.resolve(new Response(null, { status: 503 }));
  });
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  expect(f.requests).toHaveLength(2);
});
it("retries a reconnect check interrupted by permission revalidation", async () => {
  const f = await contextFixture();
  f.state.kind = "unavailable";
  f.mount();
  await f.ready();
  await waitFor(() => expect(f.requests).toHaveLength(1));
  f.state.kind = "available";
  const held = f.delay();
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(held.response).toBeDefined());
  await act(async () => {
    await f.coordinator.changed();
  });
  await f.ready();
  await waitFor(() => expect(f.requests).toHaveLength(3));
  await act(async () => {
    held.resolve(held.response!);
  });
  expect(readingText()).toContain("Soror Stolistes. She is ready.");
});
it("throttles repeated focus checks for active defaults", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  await act(async () => {
    f.focus();
  });
  await f.ready();
  expect(f.requests).toHaveLength(1);
});
it("refetches the temple picker after focus and clears it on denial", async () => {
  const f = await contextFixture();
  f.state.kind = "selection";
  f.mount();
  await f.ready();
  await screen.findByLabelText("Choose a temple for this reading");
  const count = f.requests.length;
  const reads = vi.spyOn(f.repository, "readSupportedBundle");
  await act(async () => {
    f.focus();
  });
  await f.ready();
  await waitFor(() => expect(reads).toHaveBeenCalled());
  await waitFor(() => expect(f.requests).toHaveLength(count + 1));
  await screen.findByLabelText("Choose a temple for this reading");
  f.state.kind = "denied";
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await screen.findByText(
    "Temple defaults are unavailable for this reading. Document defaults still work.",
  );
  expect(
    screen.queryByLabelText("Choose a temple for this reading"),
  ).toBeNull();
});
it("using document defaults pauses local forms, preserves drafts and allows reapply", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  setEdits();
  fireEvent.click(
    screen.getByRole("button", { name: "Use document defaults" }),
  );
  await screen.findByText(
    "Your local settings are paused. Reapply them when you are ready.",
  );
  expect(readingText()).toContain("Frater Stolistes. He is ready.");
  fireEvent.click(
    screen.getByRole("button", { name: "Reapply local settings" }),
  );
  expectEdits();
  const count = f.requests.length;
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(f.requests).toHaveLength(count);
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await waitFor(() => expect(f.requests).toHaveLength(count + 1));
});

it("keeps newer unfinished edits when discarding paused settings", async () => {
  const f = await contextFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  setEdits();
  fireEvent.click(
    screen.getByRole("button", { name: "Use document defaults" }),
  );
  openParticipant();
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "A newer draft" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Discard paused settings" }),
  );
  openParticipant();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("A newer draft");
});
it("keeps keyboard focus on controls after a fresh detach removes its button", async () => {
  const f = await contextFixture(),
    held = f.delay();
  f.mount();
  await f.ready();
  await waitFor(() => expect(held.response).toBeDefined());
  const controls = within(
    screen.getByRole("region", { name: "Temple defaults for this reading" }),
  );
  const detach = controls.getByRole("button", {
    name: "Use document defaults",
  });
  detach.focus();
  fireEvent.click(detach);
  expect(
    controls.queryByRole("button", { name: "Use document defaults" }),
  ).toBeNull();
  expect(document.activeElement?.tagName).toMatch(/^H[1-6]$/);
  await act(async () => held.resolve(held.response!));
});
it("a keyboard temple selection waits for confirmation, then restores focus when its picker disappears", async () => {
  const f = await contextFixture();
  f.state.kind = "selection";
  f.mount();
  await f.ready();
  const select = await screen.findByLabelText(
    "Choose a temple for this reading",
  );
  select.focus();
  fireEvent.change(select, {
    target: { value: "019af085-0000-7000-8000-000000000099" },
  });
  expect(f.requests).toHaveLength(1);
  const use = screen.getByRole("button", { name: "Use this temple" });
  use.focus();
  fireEvent.click(use);
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  expect(document.activeElement?.tagName).toMatch(/^H[1-6]$/);
});
function ceremonyPanel() {
  const section = screen
    .getByText("Ceremony defaults for this reading", { selector: "h3" })
    .closest("section");
  if (!section) throw Error("Missing actual ceremony controls");
  return within(section);
}
async function chooserFixture(fallbackOnly = false, emptyLastPage = false) {
  const f = await contextFixture();
  const fetchTempleContext = f.fetcher;
  const schema = readRitualParticipantBindingSchema(
    f.delivery.bundle.renderedJson,
  )!;
  const pin = {
    templeId: "019af085-0000-7000-8000-000000000099",
    ceremonyId: "019b085c-0000-7000-8000-000000000006",
    revision: 1,
    ritualId: RITUAL,
    contentSha256: f.delivery.bundle.renderedSha256,
    locale: "en" as const,
  };
  const { title, ...pronouns } = createEnglishParticipantSettings({
    title: "Ceremony Soror",
    preset: "she",
  });
  const payload = createCeremonyPayload(
    {
      version: 1,
      pin,
      performanceInstantMs: 0,
      timeZone: "UTC",
      nonce: "e".repeat(64),
      roles: schema.roles.map((role) => ({
        role: role.role,
        needs: { title: role.title, grammar: role.grammar },
        binding:
          role.role === "stolistes" && !fallbackOnly
            ? {
                kind: "value" as const,
                ...(role.title ? { title } : {}),
                ...(role.grammar ? { pronouns } : {}),
              }
            : { kind: "fallback" as const },
      })),
    },
    schema,
  );
  if (!payload) throw Error("Invalid synthetic chooser publication");
  // Model canonical data from a publisher with newer zone data. Creation still
  // validates its local zone DB; old readers validate stored zone syntax only.
  const futurePayload = JSON.parse(serializeCeremonyPayload(payload));
  futurePayload.timeZone = "Future/Zone";
  const source = JSON.stringify(futurePayload),
    payloadSha256 = await templeContextSha256(source),
    label = "Synthetic member-visible ceremony";
  const ceremonyRequests: NonNullable<
      ReturnType<typeof parseCeremonyContextRequest>
    >[] = [],
    directoryRequests: NonNullable<
      ReturnType<typeof parseCeremonyTempleRequest>
    >[] = [];
  const metadataRequests: NonNullable<
    ReturnType<typeof parseCeremonyDiscoveryRequest>
  >[] = [];
  let withdraw = false;
  let heldCeremony: {
    promise: Promise<Response>;
    resolve(response: Response): void;
    response: Response | null;
    signal: AbortSignal | null;
  } | null = null;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const path = String(input),
      raw = JSON.parse(String(init?.body));
    let body: unknown;
    if (path === "/api/rituals/temple-context")
      return fetchTempleContext(input, init);
    if (path === CEREMONY_TEMPLES_PATH) {
      const request = parseCeremonyTempleRequest(raw);
      if (!request) throw Error("Invalid synthetic directory request");
      directoryRequests.push(request);
      body = {
        version: 1,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        kind: "available",
        temples: [
          { templeId: pin.templeId, name: "Synthetic ceremony temple" },
        ],
      };
    } else if (path === CEREMONY_DISCOVERY_PATH) {
      const request = parseCeremonyDiscoveryRequest(raw);
      if (!request) throw Error("Invalid synthetic discovery request");
      metadataRequests.push(request);
      body = {
        ...ceremonyDiscoveryScope(request),
        kind: "available",
        ceremonies: request.before
          ? []
          : [
              {
                ceremonyId: pin.ceremonyId,
                revision: pin.revision,
                payloadSha256,
                performanceInstantMs: 0,
                timeZone: "Future/Zone",
                label,
              },
            ],
        nextCursor:
          emptyLastPage && !request.before
            ? { ceremonyId: pin.ceremonyId, performanceInstantMs: 0 }
            : null,
      };
    } else if (path === CEREMONY_CONTEXT_PATH) {
      const request = parseCeremonyContextRequest(raw);
      if (!request) throw Error("Invalid synthetic ceremony context request");
      ceremonyRequests.push(request);
      const window = 14 * 24 * 60 * 60 * 1000;
      body = {
        ...ceremonyContextResponseScope(request),
        kind: "available",
        source,
        authorization: {
          version: 1,
          leaseId: createUuidV7(),
          ownerId: OWNER,
          pin,
          payloadSha256,
          checkedAtMs: 100,
          respondedAtMs: 100,
          expiresAtMs: 100 + window,
        },
      };
      if (withdraw)
        body = {
          ...ceremonyContextResponseScope(request),
          kind: "withdrawn",
          tombstoneJson: JSON.stringify({
            version: 1,
            kind: "withdrawn",
            pin,
            payloadSha256,
          }),
        };
    } else throw Error("Unexpected synthetic chooser URL");
    // Node's string Response allocates Node-realm chunks. A browser fetch uses
    // this window's bytes; retain the strict Uint8Array transport check.
    const bytes = new Uint8Array(
      new TextEncoder().encode(JSON.stringify(body)),
    );
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      {
        headers: {
          "content-type": "application/json",
          "cache-control": "private,no-store",
        },
      },
    );
    Object.defineProperty(response, "url", {
      value: new URL(path, location.href).href,
    });
    if (path === CEREMONY_CONTEXT_PATH && heldCeremony) {
      heldCeremony.response = response;
      heldCeremony.signal = init?.signal ?? null;
      return heldCeremony.promise;
    }
    return response;
  });
  vi.stubGlobal("fetch", fetcher);
  async function browse() {
    const directoryCount = directoryRequests.length;
    fireEvent.click(
      ceremonyPanel().getByRole("button", { name: "Choose a ceremony" }),
    );
    await waitFor(() =>
      expect(directoryRequests).toHaveLength(directoryCount + 1),
    );
    const chooser = await ceremonyPanel().findByRole("combobox", {
      name: "Choose a temple for ceremony defaults",
    });
    fireEvent.mouseDown(chooser);
    fireEvent.click(
      await screen.findByRole("option", { name: "Synthetic ceremony temple" }),
    );
    await screen.findByText(label, { selector: "bdi" });
  }
  async function select() {
    await browse();
    fireEvent.click(
      ceremonyPanel().getByRole("button", {
        name: `Use this ceremony ${label}`,
      }),
    );
    await waitFor(() =>
      expect(f.memory.readingPresentation().ceremony?.active).toBe(true),
    );
    await waitFor(() =>
      expect(readingText()).toContain(
        fallbackOnly
          ? "Frater Stolistes. He is ready."
          : "Ceremony Soror Stolistes. She is ready.",
      ),
    );
  }
  return Object.assign(f, {
    withdraw() {
      withdraw = true;
    },
    holdCeremony() {
      const held = {
        ...deferred<Response>(),
        response: null as Response | null,
        signal: null as AbortSignal | null,
      };
      heldCeremony = held;
      return held;
    },
    pin,
    payloadSha256,
    source,
    label,
    fetcher,
    ceremonyRequests,
    directoryRequests,
    metadataRequests,
    browse,
    select,
  });
}

it("selects just the chosen publication, and drops withdrawn wording on reconnect", async () => {
  const f = await chooserFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  await f.select();
  expect(f.ceremonyRequests).toHaveLength(1);
  expect(f.ceremonyRequests[0].pin).toEqual(f.pin);
  expect(f.metadataRequests[0].expectedContentSha256).toBe(
    f.delivery.bundle.renderedSha256,
  );
  f.withdraw();
  fireEvent(window, new Event("online"));
  await waitFor(() => expect(f.ceremonyRequests).toHaveLength(2));
  await waitFor(() =>
    expect(readingText()).toContain("Frater Stolistes. He is ready."),
  );
  expect(f.memory.readingPresentation().ceremony?.active).toBe(false);
  expect(
    ceremonyPanel().queryByRole("button", { name: "Check ceremony defaults" }),
  ).toBeNull();
});
it("retires an in-flight ceremony selection when the reader goes back to temple controls", async () => {
  const f = await chooserFixture();
  f.mount();
  await f.ready();
  await waitFor(() =>
    expect(readingText()).toContain("Soror Stolistes. She is ready."),
  );
  const held = f.holdCeremony();
  await f.browse();
  expect(f.ceremonyRequests).toHaveLength(0);
  fireEvent.click(
    ceremonyPanel().getByRole("button", {
      name: `Use this ceremony ${f.label}`,
    }),
  );
  await waitFor(() => expect(held.response).not.toBeNull());
  fireEvent.click(
    ceremonyPanel().getByRole("button", { name: "Return to temple defaults" }),
  );
  expect(held.signal?.aborted).toBe(true);
  await act(async () => {
    held.resolve(held.response!);
    await held.promise;
  });
  expect(readingText()).toContain("Frater Stolistes. He is ready.");
  expect(f.memory.readingContext().source).toBe("temple");
  expect(f.memory.contextView().status).toBe("detached");
  fireEvent.click(
    screen.getByRole("button", { name: "Check temple defaults" }),
  );
  await waitFor(() => expect(f.requests.length).toBeGreaterThan(1));
});

it("returns focus to the heading when a pending ceremony is detached by keyboard", async () => {
  const f = await chooserFixture();
  f.mount();
  await f.ready();
  const held = f.holdCeremony();
  await f.browse();
  fireEvent.click(
    ceremonyPanel().getByRole("button", {
      name: `Use this ceremony ${f.label}`,
    }),
  );
  await waitFor(() => expect(held.response).not.toBeNull());
  const stop = ceremonyPanel().getByRole("button", {
    name: "Stop using this ceremony",
  });
  stop.focus();
  fireEvent.click(stop);
  expect(document.activeElement?.tagName).toMatch(/^H[1-6]$/);
  expect(held.signal?.aborted).toBe(true);
  await act(async () => {
    held.resolve(held.response!);
    await held.promise;
  });
  expect(f.memory.readingPresentation().ceremony?.selected).toBeNull();
});

it("preserves keyboard focus through a manual ceremony check and withdrawal", async () => {
  const f = await chooserFixture();
  f.mount();
  await f.ready();
  await f.select();
  const check = ceremonyPanel().getByRole("button", {
    name: "Check ceremony defaults",
  });
  const held = f.holdCeremony();
  f.withdraw();
  check.focus();
  fireEvent.click(check);
  await waitFor(() => expect(held.response).not.toBeNull());
  expect(document.activeElement).toBe(check);
  expect(check.hasAttribute("disabled")).toBe(false);
  expect(check.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(check);
  expect(f.ceremonyRequests).toHaveLength(2);
  await act(async () => {
    held.resolve(held.response!);
    await held.promise;
  });
  await waitFor(() =>
    expect(document.activeElement?.tagName).toMatch(/^H[1-6]$/),
  );
});
it("returns focus to the heading when the remaining ceremonies disappeared between pages", async () => {
  const f = await chooserFixture(false, true);
  f.mount();
  await f.ready();
  await f.browse();
  const more = ceremonyPanel().getByRole("button", {
    name: "Load more ceremonies",
  });
  more.focus();
  fireEvent.click(more);
  await waitFor(() => expect(more.isConnected).toBe(false));
  expect(f.metadataRequests).toHaveLength(2);
  expect(document.activeElement?.tagName).toMatch(/^H[1-6]$/);
});
