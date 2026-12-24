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
import { HallGroups } from "@/app/gd/halls/HallGroups";
import TempleHallsPanel from "@/app/gd/halls/TempleHallsPanel";
import type { RitualHallDisplay } from "@/doc/ritualHalls";
import LocaleProvider from "@/i18n/LocaleProvider";
import LocaleTheme from "@/i18n/LocaleTheme";
import { createUuidV7 } from "@/lib/ids";
import { messages as enMessages } from "@/locales/en/messages.js";
import { messages as heMessages } from "@/locales/he/messages.js";
import type { BrowserOfflineRuntime } from "@/offline/browserRuntime";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "@/offline/lease";
import {
  OfflineLifecycleCoordinator,
  type OfflineLifecycleEnvironment,
} from "@/offline/lifecycle";
import { LockedRecoveryQueue } from "@/offline/recovery";
import { OfflineRitualRepository } from "@/offline/repository";
import { RitualOfflineDatabase } from "@/offline/storage";
import {
  createSyntheticHallDelivery,
  createSyntheticReaderDelivery,
  installSyntheticReader,
  SYNTHETIC_READER_OWNER as OWNER,
  syntheticReaderHash,
} from "../../../../scripts/ritual-participants-feasibility/private-reader-seed";
import OfflineRitualCatalog from "./OfflineRitualCatalog";

const LEGACY = "019af085-0000-7000-8000-000000000021";
const CURRENT = "019af085-0000-7000-8000-000000000022";
const LABELS = [
  {
    title: "Synthetic legacy catalog entry",
    caption: "Legacy catalog hall",
    context: "Legacy opening",
  },
  {
    title: "Synthetic participant catalog entry",
    caption: "Participant catalog hall",
    context: "Participant opening",
  },
];
const mock = vi.hoisted(() => ({
  runtime: null as BrowserOfflineRuntime | null,
  push: vi.fn(),
}));
vi.mock("@/offline/browserRuntime", () => ({
  getBrowserOfflineRuntime: () => mock.runtime,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mock.push }) }));
const fixtures: {
  coordinator: OfflineLifecycleCoordinator;
  database: RitualOfflineDatabase;
}[] = [];
beforeEach(() => {
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("crypto", webcrypto);
  // Cached reads need no network. The online permission-recheck path has its
  // own transport tests; this suite exercises the actual local authority.
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  history.replaceState(null, "", "/offline/ritual");
  localStorage.clear();
  mock.push.mockReset();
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
async function fixture() {
  let now = Date.now(),
    visible = true,
    timerId = 0;
  const database = new RitualOfflineDatabase(
    `synthetic-hall-consumers-${createUuidV7()}`,
    { indexedDB: new IDBFactory(), IDBKeyRange },
  );
  const repository = new OfflineRitualRepository(database, () => now);
  const account = await repository.activateAccount(OWNER);
  for (const [index, ritualId] of [LEGACY, CURRENT].entries()) {
    const delivery = await createSyntheticHallDelivery(
      account,
      index === 0 ? 1 : 2,
      ritualId,
      LABELS[index],
      undefined,
      { probeUrls: index === 1 },
    );
    await installSyntheticReader(repository, account, delivery);
  }
  const listeners = new Set<
    (state: OfflineLifecycleCoordinator["state"]) => void
  >();
  const environment: OfflineLifecycleEnvironment = {
    document: new EventTarget(),
    window: new EventTarget(),
    visible: () => visible,
    now: () => now,
    setTimer: () => ++timerId,
    clearTimer: () => {},
    createObjectURL: vi.fn(() => {
      throw Error("Hall projection must not bind assets");
    }),
    revokeObjectURL: vi.fn(),
    messages: { post: vi.fn(), subscribe: () => () => {} },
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
  await runtime.start();
  return {
    repository,
    account,
    coordinator,
    environment,
    mount(surface: "catalog" | "temple", locale: "en" | "he" = "en") {
      return render(
        <LocaleProvider
          locale={locale}
          messages={locale === "en" ? enMessages : heMessages}
          policy="private"
        >
          <LocaleTheme>
            {surface === "catalog" ? (
              <OfflineRitualCatalog />
            ) : (
              <TempleHallsPanel
                label="Synthetic temple"
                account={account}
                runtime={runtime}
                rituals={[LEGACY, CURRENT].map((id, index) => ({
                  id,
                  title: LABELS[index].title,
                  templeSlug: "synthetic",
                  templeName: "Synthetic temple",
                  hallCount: 1,
                }))}
              />
            )}
          </LocaleTheme>
        </LocaleProvider>,
      );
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
    expire() {
      now += OFFLINE_AUTHORIZATION_WINDOW_MS + 1;
      (environment.window as EventTarget).dispatchEvent(new Event("focus"));
    },
  };
}
async function ready() {
  for (const labels of LABELS)
    await screen.findByRole("button", {
      name: new RegExp(labels.caption),
    });
}
function expectNoPrivateHalls() {
  for (const labels of LABELS) {
    expect(screen.queryAllByText(labels.caption)).toHaveLength(0);
    expect(screen.queryByText(labels.context)).toBeNull();
  }
  expect(document.querySelector("figure")).toBeNull();
  expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
}

it.each(["catalog", "temple"] as const)(
  "%s reads mixed authorized formats, isolates only profile2 labels and binds no assets",
  async (surface) => {
    const f = await fixture();
    const assets = vi.spyOn(f.repository, "readAsset");
    const legacyRead = vi.spyOn(f.repository, "readBundle");
    f.mount(surface, "he");
    await ready();
    const current = screen.getByText(LABELS[1].caption, { selector: "bdi" });
    expect(current.closest("bdi")?.getAttribute("lang")).toBe("en");
    expect(current.closest("bdi")?.getAttribute("dir")).toBe("ltr");
    expect(
      screen.getByText(LABELS[1].context).closest("bdi")?.getAttribute("lang"),
    ).toBe("en");
    expect(
      screen.getByText(LABELS[0].caption, { selector: "span" }).closest("bdi"),
    ).toBeNull();
    await waitFor(() =>
      expect(document.querySelectorAll("figure svg").length).toBe(2),
    );
    const figures = [...document.querySelectorAll("figure")];
    expect(
      figures.some((figure) => figure.lang === "en" && figure.dir === "ltr"),
    ).toBe(true);
    expect(
      figures.some(
        (figure) => !figure.hasAttribute("lang") && !figure.hasAttribute("dir"),
      ),
    ).toBe(true);
    expect(assets).not.toHaveBeenCalled();
    expect(legacyRead).not.toHaveBeenCalled();
    expect(f.environment.createObjectURL).not.toHaveBeenCalled();
  },
);

it.each(["catalog", "temple"] as const)(
  "%s removes an open viewer on hide and rereads on resume",
  async (surface) => {
    const f = await fixture();
    f.mount(surface);
    await ready();
    fireEvent.click(
      screen
        .getByText(LABELS[1].caption, { selector: "bdi" })
        .closest("button")!,
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog)
        .getByRole("heading", { name: LABELS[1].caption })
        .querySelector("bdi")?.lang,
    ).toBe("en");
    act(() => f.hide());
    await waitFor(expectNoPrivateHalls);
    act(() => f.resume());
    await ready();
    expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
  },
);

it.each(["catalog", "temple"] as const)(
  "%s refuses a late supported-read result after visibility invalidation",
  async (surface) => {
    const f = await fixture();
    const captured = await f.repository.readSupportedBundle(f.account, CURRENT);
    expect(captured?.version).toBe(2);
    const pending = deferred<typeof captured>();
    const original = f.repository.readSupportedBundle.bind(f.repository);
    vi.spyOn(f.repository, "readSupportedBundle").mockImplementation(
      (account, ritualId) =>
        ritualId === CURRENT ? pending.promise : original(account, ritualId),
    );
    f.mount(surface);
    await screen.findByText(LABELS[0].caption);
    act(() => f.hide());
    await act(async () => {
      pending.resolve(captured);
      await pending.promise;
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
    expectNoPrivateHalls();
  },
);

it.each(["catalog", "temple"] as const)(
  "%s clears hall data when the real lease expires",
  async (surface) => {
    const f = await fixture();
    f.mount(surface);
    await ready();
    act(() => f.expire());
    await waitFor(expectNoPrivateHalls);
  },
);

it.each(["catalog", "temple"] as const)(
  "%s clears hall data when the real account signs out",
  async (surface) => {
    const f = await fixture();
    f.mount(surface);
    await ready();
    await act(async () => {
      await f.coordinator.signOut();
    });
    await waitFor(expectNoPrivateHalls);
    if (surface === "catalog")
      for (const labels of LABELS)
        expect(screen.queryByText(labels.title)).toBeNull();
  },
);

it.each(["catalog", "temple"] as const)(
  "%s refuses an old-owner result after the real device account changes",
  async (surface) => {
    const f = await fixture();
    const captured = await f.repository.readSupportedBundle(f.account, CURRENT);
    const pending = deferred<typeof captured>();
    const original = f.repository.readSupportedBundle.bind(f.repository);
    vi.spyOn(f.repository, "readSupportedBundle").mockImplementation(
      (account, ritualId) =>
        ritualId === CURRENT ? pending.promise : original(account, ritualId),
    );
    f.mount(surface);
    await screen.findByText(LABELS[0].caption, { selector: "span" });
    await act(async () => {
      expect(await f.coordinator.activateVerifiedAccount(createUuidV7())).toBe(
        true,
      );
      pending.resolve(captured);
      await pending.promise;
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
    expectNoPrivateHalls();
  },
);

it("clamps an open viewer when a ready projection is replaced by fewer legacy halls", async () => {
  const hall = (ordinal: number, name: string): RitualHallDisplay => ({
    ordinal,
    name,
    context: "Replacement context",
    row: { type: "gdHall", children: [{ type: "caption", text: name }] },
  });
  const first = hall(1, "First projection hall"),
    second = hall(2, "Second projection hall"),
    replacement = hall(1, "Shorter legacy hall");
  const renderGroups = (
    halls: readonly RitualHallDisplay[],
    contentLocale?: "en",
  ) => (
    <LocaleProvider locale="en" messages={enMessages} policy="private">
      <LocaleTheme>
        <HallGroups
          idPrefix="replacement"
          rituals={[{ id: CURRENT, title: "Replacement ritual" }]}
          statuses={
            new Map([[CURRENT, { kind: "ready", halls, contentLocale }]])
          }
        />
      </LocaleTheme>
    </LocaleProvider>
  );
  const view = render(renderGroups([first, second], "en"));
  fireEvent.click(screen.getByText(second.name).closest("button")!);
  let dialog = await screen.findByRole("dialog");
  expect(
    within(dialog)
      .getByRole("heading", { name: second.name })
      .querySelector("bdi")?.lang,
  ).toBe("en");
  view.rerender(renderGroups([replacement]));
  dialog = screen.getByRole("dialog");
  const heading = within(dialog).getByRole("heading", {
    name: replacement.name,
  });
  expect(heading.querySelector("bdi")).toBeNull();
  expect(within(dialog).getByText("1 of 1")).toBeTruthy();
  expect(dialog.querySelector("figure")?.hasAttribute("lang")).toBe(false);
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Go to it in the ritual" }),
  );
  expect(mock.push).toHaveBeenCalledWith(`/doc/${CURRENT}#hall-1`);
});

it.each(["href", "src"])(
  "rejects unsupported gdHall %s at installation before any hall surface can see it",
  async (field) => {
    const f = await fixture();
    const delivery = await createSyntheticHallDelivery(
      f.account,
      2,
      CURRENT,
      LABELS[1],
    );
    const raw = JSON.parse(delivery.bundle.renderedJson);
    raw.children.at(-1)[field] = `/synthetic-hall-probe-${field}`;
    delivery.bundle.renderedJson = JSON.stringify(raw);
    delivery.bundle.renderedSha256 = await syntheticReaderHash(
      delivery.bundle.renderedJson,
    );
    delivery.bundle.manifestSha256 = await syntheticReaderHash(
      JSON.stringify(delivery.bundle),
    );
    await expect(
      installSyntheticReader(f.repository, f.account, delivery),
    ).rejects.toMatchObject({ code: "INCOMPLETE" });
  },
);

it("keeps the A5b default reader layouts and hall metadata", async () => {
  const f = await fixture();
  const delivery = await createSyntheticReaderDelivery(
    f.account,
    1,
    CURRENT,
    1,
    true,
  );
  expect(
    JSON.parse(delivery.bundle.renderedJson).children.map(
      (row: { type: string }) => row.type,
    ),
  ).toEqual(["note", "img"]);
  expect(delivery.bundle.title).toBe("Synthetic private participant reading");
  const current = await createSyntheticReaderDelivery(
    f.account,
    2,
    CURRENT,
    1,
    true,
  );
  const children = JSON.parse(current.bundle.renderedJson).children;
  expect(children.at(-2)).toEqual({
    type: "gdHall",
    children: [{ type: "caption", text: "Synthetic native hall" }],
  });
  expect(children.at(-1).type).toBe("img");
});
