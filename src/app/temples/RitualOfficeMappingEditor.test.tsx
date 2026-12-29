// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LocaleProvider, { useUiLanguage } from "@/i18n/LocaleProvider";
import { messages as english } from "@/locales/en/messages.js";
import type { RitualOfficeMappingSnapshot } from "@/temples/ritualOfficeMappingSql";
import { RitualOfficeMappingEditor } from "./RitualOfficeMappingEditor";

const mocks = vi.hoisted(() => {
  const push = vi.fn();
  return {
    session: vi.fn(),
    open: vi.fn(),
    save: vi.fn(),
    push,
    router: { push, refresh: vi.fn() },
  };
});
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("next/navigation", () => ({
  useRouter: () => mocks.router,
}));
vi.mock("./ritualOfficeMappingActions", () => ({
  openCurrentRitualOfficeMappingAction: mocks.open,
  saveRitualOfficeMappingAction: mocks.save,
}));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const scope = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  locale: "en" as const,
};
const snapshot = (
  change: Partial<RitualOfficeMappingSnapshot> = {},
): RitualOfficeMappingSnapshot => ({
  version: 1,
  templeId: id(2),
  ritualId: id(3),
  locale: "en",
  revision: 2,
  contentSha256: "a".repeat(64),
  bindingSchemaSha256: "b".repeat(64),
  storedBindingSchemaSha256: null,
  status: "default",
  overrides: {},
  removedRoles: [],
  roles: [
    { role: "candidate", bindable: false, defaultOffice: null },
    { role: "customSpeaker", bindable: true, defaultOffice: null },
    { role: "stolistes", bindable: true, defaultOffice: "stolistes" },
  ],
  ...change,
});
const settled = (actor: string | null) => ({
  isPending: false,
  data: actor ? { user: { id: actor } } : null,
});
const show = (s = snapshot()) =>
  render(
    <RitualOfficeMappingEditor
      scope={scope}
      initial={{ ok: true, snapshot: s }}
    />,
  );
const saveButton = () =>
  screen.getByRole("button", {
    name: "Save office mapping",
  }) as HTMLButtonElement;
const roleBox = (label = "Stolistes") =>
  within(
    screen
      .getByRole("heading", { name: label })
      .closest(".MuiPaper-root") as HTMLElement,
  );
async function select(value: string, label = "Stolistes") {
  fireEvent.mouseDown(
    roleBox(label).getByRole("combobox", { name: "Office mapping" }),
  );
  fireEvent.click(await screen.findByRole("option", { name: value }));
}
async function edit() {
  await select("No office");
}
async function confirmLoad() {
  fireEvent.click(
    screen.getByRole("button", { name: "Load current settings" }),
  );
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Discard and continue",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue(settled(id(1)));
  mocks.open.mockResolvedValue({ ok: true, snapshot: snapshot() });
  mocks.save.mockImplementation(async (request) => ({
    ok: true,
    unchanged: false,
    snapshot: snapshot({
      revision: request.expectedRevision + 1,
      contentSha256: request.expectedContentSha256,
      bindingSchemaSha256: request.bindingSchemaSha256,
      overrides: request.overrides,
      status: Object.keys(request.overrides).length ? "current" : "default",
      storedBindingSchemaSha256: Object.keys(request.overrides).length
        ? request.bindingSchemaSha256
        : null,
    }),
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  document.cookie = "magickly-ui-locale=; Path=/; Max-Age=0";
});
describe("private mapping draft ownership", () => {
  it("saves an explicit whole map and keeps participant-only roles read-only", async () => {
    show();
    expect(saveButton().disabled).toBe(true);
    expect(roleBox("Candidate").queryByRole("combobox")).toBeNull();
    await edit();
    fireEvent.click(saveButton());
    await screen.findByText("Current settings match your submission.");
    expect(mocks.save).toHaveBeenCalledWith({
      ...scope,
      expectedContentSha256: "a".repeat(64),
      bindingSchemaSha256: "b".repeat(64),
      expectedRevision: 2,
      overrides: { stolistes: null },
    });
    await select("Standard");
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1][0]).toMatchObject({
      expectedRevision: 3,
      overrides: {},
    });
  });
  it("keeps invalid custom input dirty and asks before discarding", async () => {
    show();
    await select("Custom office key");
    fireEvent.change(
      roleBox().getByRole("textbox", { name: "Custom office key" }),
      { target: { value: "bad key" } },
    );
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Load current settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(mocks.open).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep draft" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(roleBox().getByDisplayValue("bad key")).not.toBeNull();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("requires stale acknowledgement for saving/reset and never resubmits removed roles", async () => {
    show(
      snapshot({
        status: "stale",
        overrides: { oldSpeaker: "sentinel", customSpeaker: "stolistes" },
        storedBindingSchemaSha256: "c".repeat(64),
        removedRoles: ["oldSpeaker"],
      }),
    );
    expect(saveButton().disabled).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Reset draft to standard",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(saveButton());
    await screen.findByText("Current settings match your submission.");
    expect(mocks.save.mock.calls[0][0].overrides).toEqual({
      customSpeaker: "stolistes",
    });
    expect(screen.queryByText("oldSpeaker")).toBeNull();
  });
  it.each(["UNAVAILABLE", "CONTENT_CHANGED", "MAPPING_STALE", "throw"])(
    "retains the identical request after unknown %s",
    async (code) => {
      if (code === "throw")
        mocks.save.mockRejectedValueOnce(
          new Error("Synthetic lost acknowledgement"),
        );
      else mocks.save.mockResolvedValueOnce({ ok: false, code });
      show();
      await edit();
      fireEvent.click(saveButton());
      const retry = await screen.findByRole("button", {
        name: "Retry same mapping",
      });
      expect(
        roleBox().getByRole("combobox").getAttribute("aria-disabled"),
      ).toBe("true");
      const first = mocks.save.mock.calls[0][0];
      expect(Object.isFrozen(first)).toBe(true);
      fireEvent.click(retry);
      await screen.findByText("Current settings match your submission.");
      expect(mocks.save.mock.calls[1][0]).toBe(first);
    },
  );
  it.each([
    "REVISION_CHANGED",
    "INVALID_REQUEST",
    "REVISION_EXHAUSTED",
    "INVALID_MAPPING",
  ])("requires opening after an unknown retry ends in %s", async (code) => {
    mocks.save
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code });
    show();
    await edit();
    fireEvent.click(saveButton());
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry same mapping" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Retry same mapping" }),
      ).toBeNull(),
    );
    expect(roleBox().getByRole("combobox").getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(roleBox().getByRole("combobox").textContent).toContain("No office");
    await confirmLoad();
    await screen.findByText(
      "Current office settings loaded. Your previous draft was replaced.",
    );
    expect(
      roleBox().getByRole("combobox").getAttribute("aria-disabled"),
    ).not.toBe("true");
    expect(roleBox().getByRole("combobox").textContent).toContain("Standard");
  });
  it("keeps wrong-content and wrong-scope success unconfirmed", async () => {
    mocks.save.mockResolvedValueOnce({
      ok: true,
      unchanged: true,
      snapshot: snapshot({ templeId: id(8), contentSha256: "c".repeat(64) }),
    });
    show();
    await edit();
    fireEvent.click(saveButton());
    await screen.findByRole("button", { name: "Retry same mapping" });
    expect(
      screen.queryByText("Current settings match your submission."),
    ).toBeNull();
  });
  it("adopts explicit new content without carrying draft choices and preserves its revision floor", async () => {
    const next = snapshot({ revision: 5, contentSha256: "c".repeat(64) });
    mocks.open
      .mockResolvedValueOnce({ ok: true, snapshot: next })
      .mockResolvedValueOnce({ ok: true, snapshot: snapshot() });
    show();
    await edit();
    await confirmLoad();
    await screen.findByText(
      "The ritual content or role schema changed. The current mapping replaced your draft; review it before saving.",
    );
    expect(roleBox().getByRole("combobox").textContent).toContain("Standard");
    fireEvent.click(
      screen.getByRole("button", { name: "Load current settings" }),
    );
    await screen.findByText(
      "Ritual office defaults are unavailable. Try loading current settings again.",
    );
    await edit();
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      expectedRevision: 5,
      expectedContentSha256: "c".repeat(64),
    });
  });
  it("guards the back link and ignores new initial props until explicitly opened", async () => {
    const view = show();
    await edit();
    view.rerender(
      <RitualOfficeMappingEditor
        scope={scope}
        initial={{
          ok: true,
          snapshot: snapshot({ contentSha256: "c".repeat(64) }),
        }}
      />,
    );
    expect(roleBox().getByRole("combobox").textContent).toContain("No office");
    fireEvent.click(
      screen.getByRole("button", { name: "Back to ritual office defaults" }),
    );
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Discard and continue",
      }),
    );
    expect(mocks.push).toHaveBeenCalledWith(
      `/temples/admin/${id(2)}/ritual-defaults`,
    );
  });
  it("redacts account changes immediately and ignores late save replies", async () => {
    const d = deferred();
    mocks.save.mockReturnValueOnce(d.promise);
    const view = show();
    await select("Custom office key");
    fireEvent.change(
      roleBox().getByRole("textbox", { name: "Custom office key" }),
      { target: { value: "privateCustomOffice" } },
    );
    fireEvent.click(saveButton());
    mocks.session.mockReturnValue(settled(id(9)));
    view.rerender(
      <RitualOfficeMappingEditor
        scope={scope}
        initial={{ ok: true, snapshot: snapshot() }}
      />,
    );
    expect(screen.queryByDisplayValue("privateCustomOffice")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    await act(async () =>
      d.resolve({
        ok: true,
        unchanged: true,
        snapshot: snapshot({ revision: 3 }),
      }),
    );
    expect(
      screen.queryByText("Current settings match your submission."),
    ).toBeNull();
    mocks.session.mockReturnValue(settled(id(1)));
    view.rerender(
      <RitualOfficeMappingEditor
        scope={scope}
        initial={{ ok: true, snapshot: snapshot() }}
      />,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
  });
  it("redacts when access disappears after an unknown save", async () => {
    mocks.save
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    show();
    await edit();
    fireEvent.click(saveButton());
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry same mapping" }),
    );
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    expect(
      screen.queryByRole("button", { name: "Retry same mapping" }),
    ).toBeNull();
  });
});

it.each(["UNSUPPORTED_CONTENT", "INVALID_CONTENT", "INVALID_MAPPING"])(
  "retires an unopenable current scope without a misleading retry loop: %s",
  async (code) => {
    for (const uncertain of [false, true]) {
      mocks.open.mockResolvedValueOnce({ ok: false, code });
      show();
      if (uncertain) {
        mocks.save.mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" });
        await edit();
        fireEvent.click(saveButton());
        await screen.findByRole("button", { name: "Retry same mapping" });
        await confirmLoad();
      } else
        fireEvent.click(
          screen.getByRole("button", { name: "Load current settings" }),
        );
      await screen.findByText(
        /This ritual’s current output or saved office mapping cannot be opened for editing/,
      );
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Retry same mapping" }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Load current settings" }),
      ).toBeNull();
      if (uncertain)
        expect(screen.getByRole("alert").textContent).toContain(
          "An earlier save attempt may already have completed.",
        );
      const count = mocks.save.mock.calls.length;
      fireEvent.click(
        screen.getByRole("button", { name: "Back to ritual office defaults" }),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(mocks.push).toHaveBeenLastCalledWith(
        `/temples/admin/${id(2)}/ritual-defaults`,
      );
      expect(mocks.save.mock.calls.length).toBe(count);
      cleanup();
    }
  },
);
it("retains custom-entry focus through a canonical office prefix", async () => {
  show();
  await select("Custom office key");
  const field = roleBox().getByRole("textbox", { name: "Custom office key" });
  field.focus();
  fireEvent.change(field, { target: { value: "keryx" } });
  expect(roleBox().getByRole("textbox", { name: "Custom office key" })).toBe(
    field,
  );
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: "keryxDeputy" } });
  expect(document.activeElement).toBe(field);
  fireEvent.click(saveButton());
  await screen.findByText("Current settings match your submission.");
  expect(mocks.save.mock.calls[0][0].overrides).toEqual({
    stolistes: "keryxDeputy",
  });
});
it("requires fresh stale acknowledgement after adopting another snapshot", async () => {
  const stale = snapshot({
    status: "stale",
    overrides: { customSpeaker: "stolistes" },
    storedBindingSchemaSha256: "c".repeat(64),
  });
  show(stale);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(
    (
      screen.getByRole("button", {
        name: "Reset draft to standard",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  mocks.open.mockResolvedValueOnce({
    ok: true,
    snapshot: { ...stale, revision: 3 },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Load current settings" }),
  );
  await screen.findByText(
    "Current office settings loaded. Your previous draft was replaced.",
  );
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
    false,
  );
  expect(saveButton().disabled).toBe(true);
  expect(
    (
      screen.getByRole("button", {
        name: "Reset draft to standard",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});
it("ignores an old account's late current-opening reply", async () => {
  const d = deferred();
  mocks.open.mockReturnValueOnce(d.promise);
  const view = show();
  fireEvent.click(
    screen.getByRole("button", { name: "Load current settings" }),
  );
  mocks.session.mockReturnValue(settled(id(9)));
  view.rerender(
    <RitualOfficeMappingEditor
      scope={scope}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  await act(async () =>
    d.resolve({
      ok: true,
      snapshot: snapshot({
        revision: 9,
        status: "current",
        storedBindingSchemaSha256: "b".repeat(64),
        overrides: { stolistes: "privateLateOffice" },
      }),
    }),
  );
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByDisplayValue("privateLateOffice")).toBeNull();
  mocks.session.mockReturnValue(settled(id(1)));
  view.rerender(
    <RitualOfficeMappingEditor
      scope={scope}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByDisplayValue("privateLateOffice")).toBeNull();
});
it("hides an in-flight save during pending session resolution and retains identical retry ownership", async () => {
  const d = deferred();
  mocks.save.mockReturnValueOnce(d.promise);
  const view = show();
  await edit();
  fireEvent.click(saveButton());
  const request = mocks.save.mock.calls[0][0];
  mocks.session.mockReturnValue({ isPending: true, data: null });
  view.rerender(
    <RitualOfficeMappingEditor
      scope={scope}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  expect(screen.queryByRole("combobox")).toBeNull();
  await act(async () =>
    d.resolve({
      ok: true,
      unchanged: true,
      snapshot: snapshot({
        revision: 3,
        status: "current",
        storedBindingSchemaSha256: "b".repeat(64),
        overrides: { stolistes: null },
      }),
    }),
  );
  mocks.session.mockReturnValue(settled(id(1)));
  view.rerender(
    <RitualOfficeMappingEditor
      scope={scope}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain(
    "The save could not be confirmed",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry same mapping" }));
  await screen.findByText("Current settings match your submission.");
  expect(mocks.save.mock.calls[1][0]).toBe(request);
});
it("does not offer No office when the role already has no standard office", async () => {
  show();
  fireEvent.mouseDown(roleBox("customSpeaker").getByRole("combobox"));
  await screen.findByRole("listbox");
  expect(screen.queryByRole("option", { name: "No office" })).toBeNull();
});
function SwitchLanguage() {
  const ui = useUiLanguage();
  return (
    <button type="button" onClick={() => void ui.choose("he")}>
      Synthetic Hebrew switch
    </button>
  );
}
it("keeps the draft through English-to-Hebrew UI changes and isolates English role labels", async () => {
  render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <RitualOfficeMappingEditor
        scope={scope}
        initial={{ ok: true, snapshot: snapshot() }}
      />
      <SwitchLanguage />
    </LocaleProvider>,
  );
  await select("Custom office key");
  fireEvent.change(
    roleBox().getByRole("textbox", { name: "Custom office key" }),
    { target: { value: "privateCustomOffice" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Synthetic Hebrew switch" }),
  );
  const field = await screen.findByRole("textbox", {
    name: "מפתח משרה מותאם אישית",
  });
  expect((field as HTMLInputElement).value).toBe("privateCustomOffice");
  expect(field.getAttribute("lang")).toBe("en");
  expect(field.getAttribute("dir")).toBe("ltr");
  const label = screen
    .getByRole("heading", { name: "Stolistes" })
    .querySelector("bdi");
  expect(label?.getAttribute("lang")).toBe("en");
  expect(mocks.save).not.toHaveBeenCalled();
});
