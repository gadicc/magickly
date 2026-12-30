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
import { CeremonyCreateForm } from "./CeremonyCreateForm";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  prepare: vi.fn(),
  create: vi.fn(),
  privacy: vi.fn(),
  id: vi.fn(),
}));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("@/lib/ids", async (original) => ({
  ...(await original<typeof import("@/lib/ids")>()),
  createUuidV7: mocks.id,
}));
vi.mock("./ceremonyAdminActions", () => ({
  prepareCeremonyCreateAction: mocks.prepare,
  createCeremonyAction: mocks.create,
  readCeremonyPrivacyAction: mocks.privacy,
}));
const id = (n: number) =>
    `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`,
  sha = "a".repeat(64);
const scope = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
};
const prepared = (hash = sha) => ({
  ok: true,
  templeId: id(2),
  ritualId: id(3),
  defaultTimeZone: "UTC",
  current: { kind: "ready", contentSha256: hash },
});
const privacy = (temple = id(2), ritual = id(3)) => ({
  ok: true,
  title: null,
  snapshot: {
    ceremonyId: id(4),
    templeId: temple,
    ritualId: ritual,
    headVersion: 3,
    latestRevision: 0,
    label: null,
    performanceInstantMs: 0,
    timeZone: "UTC",
    enteredDraftEntries: [],
    unmanagedDraftChoices: false,
  },
  revisions: [],
});
const created = (r: Record<string, unknown>, replayed = false) => ({
  ok: true,
  replayed,
  snapshot: {
    ceremonyId: r.ceremonyId,
    templeId: r.templeId,
    ritualId: r.ritualId,
    headVersion: 1,
    latestRevision: 0,
    label: null,
    draft: {
      contentSha256: r.expectedContentSha256,
      performanceInstantMs: r.performanceInstantMs,
      timeZone: r.timeZone,
    },
  },
});
const settled = (actor: string | null) => ({
  isPending: false,
  data: actor ? { user: { id: actor } } : null,
});
const show = () =>
  render(<CeremonyCreateForm scope={scope} initial={prepared()} />);
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Create ceremony" }));
const date = (value = "2026-11-28T12:00") =>
  fireEvent.change(screen.getByLabelText("Ceremony date and time"), {
    target: { value },
  });
const zone = (value: string) =>
  fireEvent.change(screen.getByLabelText("Time zone"), { target: { value } });
function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.id.mockReturnValue(id(4));
  mocks.session.mockReturnValue(settled(id(1)));
  mocks.prepare.mockResolvedValue(prepared());
  mocks.create.mockImplementation(async (request) => created(request));
  mocks.privacy.mockResolvedValue({ ok: false, code: "NOT_FOUND" });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("fixed ceremony creation intent", () => {
  it("uses a temple default for local civil time on creation", async () => {
    render(
      <CeremonyCreateForm
        scope={scope}
        initial={{ ...prepared(), defaultTimeZone: "Asia/Jerusalem" }}
      />,
    );
    date();
    submit();
    await screen.findByText("Ceremony created.");
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        timeZone: "Asia/Jerusalem",
        performanceInstantMs: Date.parse("2026-11-28T10:00:00Z"),
      }),
    );
  });
  it("keeps a deliberate override on a later successful preparation", async () => {
    render(<CeremonyCreateForm scope={scope} initial={null} />);
    fireEvent.change(screen.getByLabelText("Time zone"), {
      target: { value: "Europe/Paris" },
    });
    date();
    mocks.prepare.mockResolvedValue({
      ...prepared(),
      defaultTimeZone: "Asia/Jerusalem",
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Check current ritual format" }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Create ceremony",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    submit();
    await screen.findByText("Ceremony created.");
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        timeZone: "Europe/Paris",
        performanceInstantMs: Date.parse("2026-11-28T11:00:00Z"),
      }),
    );
  });
  it("clears the default and preserves the local time when choosing a city", async () => {
    show();
    date();
    fireEvent.focus(screen.getByRole("combobox", { name: "Time zone" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const field = screen.getByRole("combobox", {
      name: "Time zone",
    }) as HTMLInputElement;
    expect(field.value).toBe("");
    fireEvent.change(field, { target: { value: "Jerusalem" } });
    fireEvent.click(screen.getByRole("option", { name: "Asia/Jerusalem" }));
    expect(field.value).toBe("Asia/Jerusalem");
    submit();
    await screen.findByText("Ceremony created.");
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        timeZone: "Asia/Jerusalem",
        performanceInstantMs: Date.parse("2026-11-28T10:00:00Z"),
      }),
    );
  });
  it("creates an unpublished fallback draft for the explicit date and zone", async () => {
    show();
    date();
    submit();
    await screen.findByText("Ceremony created.");
    expect(
      screen
        .getByRole("link", { name: "Edit ceremony draft" })
        .getAttribute("href"),
    ).toBe(`/temples/admin/${scope.templeId}/ceremonies/${id(4)}/draft`);
    expect(mocks.create).toHaveBeenCalledWith({
      ...scope,
      ceremonyId: id(4),
      expectedContentSha256: sha,
      performanceInstantMs: Date.parse("2026-11-28T12:00:00.000Z"),
      timeZone: "UTC",
    });
    expect(mocks.id).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole("link", { name: "Manage ceremony privacy" })
        .getAttribute("href"),
    ).toContain(id(4));
  });
  it("retains exactly the same request during an unknown outcome and blocks form edits", async () => {
    mocks.create.mockRejectedValueOnce(new Error("synthetic transport"));
    show();
    date();
    submit();
    await screen.findByText(/Creation could not be confirmed/);
    expect(
      (screen.getByLabelText("Time zone") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Check current ritual format",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    const first = mocks.create.mock.calls[0][0];
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same creation" }),
    );
    await screen.findByText("Ceremony created.");
    expect(
      screen
        .getByRole("link", { name: "Edit ceremony draft" })
        .getAttribute("href"),
    ).toBe(`/temples/admin/${scope.templeId}/ceremonies/${id(4)}/draft`);
    expect(mocks.create.mock.calls[1][0]).toBe(first);
    expect(mocks.id).toHaveBeenCalledTimes(1);
  });
  it("probes a committed unknown creation after recompile makes its retry CONTENT_CHANGED", async () => {
    mocks.create
      .mockRejectedValueOnce(new Error("lost"))
      .mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    mocks.privacy.mockResolvedValue(privacy());
    show();
    date();
    submit();
    await screen.findByText(/Creation could not be confirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same creation" }),
    );
    await screen.findByText(/saved details may differ from this form/);
    expect(mocks.privacy).toHaveBeenCalledWith({
      version: 1,
      expectedActorId: id(1),
      ceremonyId: id(4),
      afterRevision: 0,
    });
    expect(screen.queryByText("Ceremony created.")).toBeNull();
    expect(mocks.id).toHaveBeenCalledTimes(1);
  });
  it.each([
    [id(8), id(3)],
    [id(2), id(8)],
  ])(
    "does not adopt a conflicting probe scope %s/%s",
    async (temple, ritual) => {
      mocks.create.mockResolvedValue({ ok: false, code: "OPERATION_CONFLICT" });
      mocks.privacy.mockResolvedValue(privacy(temple, ritual));
      show();
      date();
      submit();
      await screen.findByText(/ID conflicts with another creation/);
      expect(
        screen.queryByRole("link", { name: "Manage ceremony privacy" }),
      ).toBeNull();
      expect(mocks.id).toHaveBeenCalledTimes(1);
    },
  );
  it("retains the intent ID through a definitive refusal, date change and explicit re-prepare", async () => {
    mocks.create.mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    mocks.prepare.mockResolvedValue(prepared("b".repeat(64)));
    show();
    date();
    submit();
    await screen.findByText(/ritual changed/);
    date("2026-11-29T13:00");
    fireEvent.click(
      screen.getByRole("button", { name: "Check current ritual format" }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Create ceremony",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    submit();
    await screen.findByText("Ceremony created.");
    expect(
      screen
        .getByRole("link", { name: "Edit ceremony draft" })
        .getAttribute("href"),
    ).toBe(`/temples/admin/${scope.templeId}/ceremonies/${id(4)}/draft`);
    expect(mocks.create.mock.calls[1][0]).toMatchObject({
      ceremonyId: id(4),
      expectedContentSha256: "b".repeat(64),
      performanceInstantMs: Date.parse("2026-11-29T13:00:00Z"),
    });
    expect(mocks.id).toHaveBeenCalledTimes(1);
    expect(mocks.privacy).not.toHaveBeenCalled();
  });
  it("keeps an unresolved probe uncertain and does not generate a replacement ID", async () => {
    mocks.create.mockResolvedValue({ ok: false, code: "OPERATION_CONFLICT" });
    mocks.privacy.mockResolvedValue({ ok: false, code: "UNAVAILABLE" });
    show();
    date();
    submit();
    await screen.findByText(/Creation could not be confirmed/);
    expect(
      screen.getByRole("button", { name: "Retry the same creation" }),
    ).toBeTruthy();
    expect(mocks.id).toHaveBeenCalledTimes(1);
  });
  it("rejects a malformed success as unknown instead of claiming creation", async () => {
    mocks.create.mockResolvedValue({ ok: true, replayed: false, snapshot: {} });
    show();
    date();
    submit();
    await screen.findByText(/Creation could not be confirmed/);
    expect(screen.queryByText("Ceremony created.")).toBeNull();
  });
  it("refuses a DST gap and requires an explicit fold occurrence", async () => {
    show();
    zone("America/New_York");
    date("2026-03-08T02:30");
    submit();
    await screen.findByText(/local time does not exist/);
    expect(mocks.create).not.toHaveBeenCalled();
    date("2026-11-01T01:30");
    submit();
    await screen.findByText(/Choose which occurrence of this local time/);
    const radios = screen.getAllByRole("radio");
    fireEvent.click(radios[1]);
    submit();
    await screen.findByText("Ceremony created.");
    expect(
      screen
        .getByRole("link", { name: "Edit ceremony draft" })
        .getAttribute("href"),
    ).toBe(`/temples/admin/${scope.templeId}/ceremonies/${id(4)}/draft`);
    expect(mocks.create.mock.calls[0][0].performanceInstantMs).toBe(
      Date.parse("2026-11-01T06:30:00.000Z"),
    );
  });
  it("does not send invalid time zones", async () => {
    show();
    zone("not-a-zone");
    date();
    submit();
    await screen.findByText(/Enter a valid date/);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("clears private form state and ignores a late response after an account switch", async () => {
    const held = defer<ReturnType<typeof created>>();
    mocks.create.mockReturnValue(held.promise);
    const view = show();
    date();
    submit();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    mocks.session.mockReturnValue(settled(id(9)));
    view.rerender(<CeremonyCreateForm scope={scope} initial={prepared()} />);
    await act(async () => held.resolve(created(mocks.create.mock.calls[0][0])));
    expect(screen.queryByText("Ceremony created.")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Manage ceremony privacy" }),
    ).toBeNull();
    expect(
      (screen.getByLabelText("Ceremony date and time") as HTMLInputElement)
        .value,
    ).toBe("");
    expect(
      screen.queryByRole("button", { name: "Retry the same creation" }),
    ).toBeNull();
  });
  it("keeps earlier-create uncertainty after a missing probe and probes every later refusal", async () => {
    mocks.create
      .mockRejectedValueOnce(new Error("lost"))
      .mockResolvedValueOnce({ ok: false, code: "UNSUPPORTED_CONTENT" })
      .mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" });
    show();
    date();
    submit();
    await screen.findByText(/Creation could not be confirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same creation" }),
    );
    await screen.findByText(
      /An earlier attempt may already have created this ceremony/,
    );
    await waitFor(() => expect(mocks.privacy).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Create ceremony",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    date("2026-11-29T13:00");
    submit();
    await screen.findByText(/ritual changed/);
    expect(mocks.privacy).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls.every(([r]) => r.ceremonyId === id(4))).toBe(
      true,
    );
    expect(mocks.id).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Check current ritual format" }),
    );
    await waitFor(() => expect(mocks.prepare).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Create ceremony",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    expect(
      screen.getByText(
        /An earlier attempt may already have created this ceremony/,
      ),
    ).toBeTruthy();
  });
  it("links a matching same-ID ceremony after editing the date and receiving OPERATION_CONFLICT", async () => {
    mocks.create
      .mockResolvedValueOnce({ ok: false, code: "CONTENT_CHANGED" })
      .mockResolvedValueOnce({ ok: false, code: "OPERATION_CONFLICT" });
    mocks.privacy.mockResolvedValue(privacy());
    show();
    date();
    submit();
    await screen.findByText(/ritual changed/);
    date("2026-11-30T14:00");
    fireEvent.click(
      screen.getByRole("button", { name: "Check current ritual format" }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Create ceremony",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    submit();
    await screen.findByText(/saved details may differ from this form/);
    expect(mocks.create.mock.calls[1][0]).toMatchObject({
      ceremonyId: id(4),
      performanceInstantMs: Date.parse("2026-11-30T14:00:00Z"),
    });
    expect(
      screen
        .getByRole("link", { name: "Manage ceremony privacy" })
        .getAttribute("href"),
    ).toContain(id(4));
    expect(mocks.id).toHaveBeenCalledTimes(1);
  });
  it("discards only after confirmation, closes this intent and never claims server cancellation", async () => {
    mocks.create.mockRejectedValue(new Error("lost"));
    show();
    date();
    submit();
    await screen.findByText(/Creation could not be confirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Discard local creation attempt" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Discard this local creation attempt?",
    });
    expect(
      within(dialog).getByText(/does not cancel or delete a ceremony/),
    ).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Discard local creation attempt",
      }),
    );
    await screen.findByText(/This local creation attempt is closed/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    expect(
      screen.queryByRole("button", { name: "Retry the same creation" }),
    ).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Create ceremony",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(mocks.id).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});
