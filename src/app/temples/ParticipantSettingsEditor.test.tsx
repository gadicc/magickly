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
import type { ParticipantSettingsSnapshot } from "@/temples/participantSettingsSql";
import { ParticipantSettingsEditor } from "./ParticipantSettingsEditor";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("./participantSettingsActions", () => ({
  readParticipantSettingsAction: mocks.read,
  saveParticipantSettingsAction: mocks.save,
}));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const scope = () => ({
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  membershipId: id(3),
  locale: "en" as const,
});
const snapshot = (): ParticipantSettingsSnapshot => ({
  templeId: id(2),
  membershipId: id(3),
  locale: "en",
  templeName: "Synthetic temple",
  revision: 2,
  title: null,
  pronouns: null,
});
const settled = (actor: string | null) => ({
  isPending: false,
  data: actor ? { user: { id: actor } } : null,
});
const show = (value = snapshot()) =>
  render(
    <ParticipantSettingsEditor
      scope={scope()}
      initial={{ ok: true, snapshot: value }}
    />,
  );
function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function select(label: string, value: string) {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: value }));
}
async function title() {
  await select("Title choice", "Soror");
}
const saveButton = () =>
  screen.getByRole("button", { name: "Save participant settings" });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue(settled(id(1)));
  mocks.save.mockImplementation(async (request) => ({
    ok: true,
    unchanged: false,
    snapshot: {
      ...snapshot(),
      title: request.title,
      pronouns: request.pronouns,
      revision: request.expectedRevision + 1,
    },
  }));
  mocks.read.mockResolvedValue({ ok: true, snapshot: snapshot() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("personal settings drafts, scope and uncertain saves", () => {
  it("saves a title without inventing pronouns and adopts the new revision", async () => {
    show();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    await title();
    fireEvent.click(saveButton());
    await screen.findByText("Participant settings saved.");
    expect(mocks.save).toHaveBeenCalledWith({
      ...scope(),
      expectedRevision: 2,
      title: "Soror",
      pronouns: null,
    });
    await select("Title choice", "Frater");
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1][0].expectedRevision).toBe(3);
  });
  it("makes preset grammar explicit, preserves the title and permits an explicit reflexive", async () => {
    show();
    await title();
    await select("Pronoun choice", "they / them");
    expect(
      (
        screen.getByRole("textbox", {
          name: /Reflexive pronoun/,
        }) as HTMLInputElement
      ).value,
    ).toBe("themself");
    fireEvent.change(
      screen.getByRole("textbox", { name: /Reflexive pronoun/ }),
      {
        target: { value: "themselves" },
      },
    );
    fireEvent.click(saveButton());
    await screen.findByText("Participant settings saved.");
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      title: "Soror",
      pronouns: {
        subject: "they",
        reflexive: "themselves",
        verbAgreement: "plural-verb",
      },
    });
  });
  it("freezes the exact request on a lost response and retries it without allowing edits", async () => {
    mocks.save.mockRejectedValueOnce(new Error("Synthetic lost response"));
    show();
    await title();
    fireEvent.click(saveButton());
    const retry = await screen.findByRole("button", {
      name: "Retry same choices",
    });
    expect(
      screen
        .getByRole("combobox", { name: "Title choice" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    const original = mocks.save.mock.calls[0][0];
    expect(Object.isFrozen(original)).toBe(true);
    fireEvent.click(retry);
    await screen.findByText("Participant settings saved.");
    expect(mocks.save.mock.calls[1][0]).toBe(original);
    expect(
      screen.queryByRole("button", { name: "Retry same choices" }),
    ).toBeNull();
  });
  it("treats unchanged as success and adopts its newer current revision", async () => {
    mocks.save.mockImplementationOnce(async (request) => ({
      ok: true,
      unchanged: true,
      snapshot: { ...snapshot(), title: request.title, revision: 7 },
    }));
    show();
    await title();
    fireEvent.click(saveButton());
    await screen.findByText("Participant settings saved.");
    await select("Title choice", "Frater");
    fireEvent.click(saveButton());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1][0].expectedRevision).toBe(7);
  });
  it("keeps a two-tab conflict draft without claiming its earlier uncertain save never applied", async () => {
    mocks.save
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code: "REVISION_CHANGED" });
    show();
    await title();
    fireEvent.click(saveButton());
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry same choices" }),
    );
    await screen.findByText(
      "Your choices changed elsewhere. Your draft is kept here; load the current settings to continue.",
    );
    expect(
      screen.getByRole("combobox", { name: "Title choice" }).textContent,
    ).toContain("Soror");
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    mocks.read.mockResolvedValueOnce({
      ok: true,
      snapshot: { ...snapshot(), revision: 4, title: "Frater" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Load current settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(mocks.read).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Load current settings" }),
    );
    await screen.findByText("Current participant settings loaded.");
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "Title choice" }).textContent,
      ).toContain("Frater"),
    );
  });
  it("rejects a wrong-scope save response and preserves its retry", async () => {
    mocks.save.mockResolvedValueOnce({
      ok: true,
      unchanged: false,
      snapshot: { ...snapshot(), templeId: id(9), title: "Soror", revision: 3 },
    });
    show();
    await title();
    fireEvent.click(saveButton());
    await screen.findByRole("button", { name: "Retry same choices" });
    expect(screen.queryByText("Participant settings saved.")).toBeNull();
  });
  it("rejects a successful response with different values", async () => {
    mocks.save.mockResolvedValueOnce({
      ok: true,
      unchanged: false,
      snapshot: { ...snapshot(), title: "Frater", revision: 3 },
    });
    show();
    await title();
    fireEvent.click(saveButton());
    await screen.findByRole("button", { name: "Retry same choices" });
    expect(screen.queryByText("Participant settings saved.")).toBeNull();
  });
  it("never regresses below a confirmed revision on a later refresh", async () => {
    show();
    await title();
    fireEvent.click(saveButton());
    await screen.findByText("Participant settings saved.");
    fireEvent.click(
      screen.getByRole("button", { name: "Load current settings" }),
    );
    await screen.findByText(
      "Participant settings are unavailable. Try loading them again.",
    );
    expect(
      screen.getByRole("combobox", { name: "Title choice" }).textContent,
    ).toContain("Soror");
    expect(
      screen.queryByText("Current participant settings loaded."),
    ).toBeNull();
  });
  it("redacts a private draft on account change and ignores the old save response", async () => {
    const pending = defer<Awaited<ReturnType<typeof mocks.save>>>();
    mocks.save.mockReturnValueOnce(pending.promise);
    const view = show();
    await select("Title choice", "Custom title");
    fireEvent.change(screen.getByRole("textbox", { name: /Custom title/ }), {
      target: { value: "Synthetic private form" },
    });
    fireEvent.click(saveButton());
    mocks.session.mockReturnValue(settled(id(8)));
    view.rerender(
      <ParticipantSettingsEditor
        scope={scope()}
        initial={{ ok: true, snapshot: snapshot() }}
      />,
    );
    expect(screen.queryByDisplayValue("Synthetic private form")).toBeNull();
    await act(async () =>
      pending.resolve({
        ok: true,
        unchanged: false,
        snapshot: {
          ...snapshot(),
          title: "Synthetic private form",
          revision: 3,
        },
      }),
    );
    expect(screen.queryByText("Participant settings saved.")).toBeNull();
    expect(
      screen.getByText(
        "Your account or access changed. A pending save may already have completed.",
      ),
    ).not.toBeNull();
  });
  it("redacts settings and warns about the previous unknown save when server access changes", async () => {
    mocks.save
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    show();
    await title();
    fireEvent.click(saveButton());
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry same choices" }),
    );
    await screen.findByText(
      "Your account or access changed. A pending save may already have completed.",
    );
    expect(screen.queryByRole("combobox", { name: "Title choice" })).toBeNull();
  });
  it("warns on unloading an unsaved draft and never saves on a choice change", async () => {
    show();
    await title();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("requires explicit confirmation before replacing an invalid draft", async () => {
    show();
    await select("Pronoun choice", "Custom pronouns");
    fireEvent.click(
      screen.getByRole("button", { name: "Load current settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep draft" }));
    expect(mocks.read).not.toHaveBeenCalled();
    expect(
      (
        (await screen.findByRole("textbox", {
          name: /Subject pronoun/,
        })) as HTMLInputElement
      ).value,
    ).toBe("");
  });
});

it("keeps an unchanged success below the expected revision unconfirmed", async () => {
  mocks.save.mockResolvedValueOnce({
    ok: true,
    unchanged: true,
    snapshot: { ...snapshot(), title: "Soror", revision: 1 },
  });
  show();
  await title();
  fireEvent.click(saveButton());
  await screen.findByRole("button", { name: "Retry same choices" });
  expect(screen.queryByText("Participant settings saved.")).toBeNull();
});
it("hides fields while the session is pending and explains a retired save owner", async () => {
  const pending = defer<unknown>();
  mocks.save.mockReturnValueOnce(pending.promise);
  const view = show();
  await title();
  fireEvent.click(saveButton());
  mocks.session.mockReturnValue({
    isPending: true,
    data: { user: { id: id(1) } },
  });
  view.rerender(
    <ParticipantSettingsEditor
      scope={scope()}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  expect(screen.queryByRole("combobox", { name: "Title choice" })).toBeNull();
  await screen.findByText(
    "The save could not be confirmed. Retry the same choices or load the current settings before editing again.",
  );
  await act(async () =>
    pending.resolve({
      ok: true,
      unchanged: false,
      snapshot: { ...snapshot(), title: "Soror", revision: 3 },
    }),
  );
  expect(screen.queryByText("Participant settings saved.")).toBeNull();
});
it("serializes a double submit with one synchronous owner", async () => {
  const pending = defer<unknown>();
  mocks.save.mockReturnValueOnce(pending.promise);
  show();
  await title();
  const button = saveButton();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(mocks.save).toHaveBeenCalledOnce();
  await act(async () =>
    pending.resolve({
      ok: true,
      unchanged: false,
      snapshot: { ...snapshot(), title: "Soror", revision: 3 },
    }),
  );
  await screen.findByText("Participant settings saved.");
});
it("ignores a late private read after an account change", async () => {
  const pending = defer<unknown>();
  mocks.read.mockReturnValueOnce(pending.promise);
  const view = show();
  fireEvent.click(
    screen.getByRole("button", { name: "Load current settings" }),
  );
  mocks.session.mockReturnValue(settled(id(8)));
  view.rerender(
    <ParticipantSettingsEditor
      scope={scope()}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  await act(async () =>
    pending.resolve({
      ok: true,
      snapshot: { ...snapshot(), title: "Synthetic private read", revision: 5 },
    }),
  );
  expect(screen.queryByDisplayValue("Synthetic private read")).toBeNull();
  expect(screen.queryByText("Current participant settings loaded.")).toBeNull();
});
it("keeps an unknown future failure code pending for exact retry", async () => {
  mocks.save.mockResolvedValueOnce({ ok: false, code: "FUTURE_FAILURE" });
  show();
  await title();
  fireEvent.click(saveButton());
  await screen.findByRole("button", { name: "Retry same choices" });
  expect(
    screen
      .getByRole("combobox", { name: "Title choice" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});
it("keeps the unknown-save warning after a failed explicit reload", async () => {
  mocks.save.mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" });
  mocks.read.mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" });
  show();
  await title();
  fireEvent.click(saveButton());
  await screen.findByRole("button", { name: "Retry same choices" });
  fireEvent.click(
    screen.getByRole("button", { name: "Load current settings" }),
  );
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Load current settings" }),
  );
  await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce());
  await screen.findByText(
    "The save could not be confirmed. Retry the same choices or load the current settings before editing again.",
  );
  expect(
    await screen.findByRole("button", { name: "Retry same choices" }),
  ).not.toBeNull();
});
