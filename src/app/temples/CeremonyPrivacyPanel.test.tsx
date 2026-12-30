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
import { CeremonyPrivacyPanel } from "./CeremonyPrivacyPanel";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
  clear: vi.fn(),
  erase: vi.fn(),
  withdraw: vi.fn(),
}));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("./ceremonyAdminActions", () => ({
  readCeremonyPrivacyAction: mocks.read,
  clearCeremonyLabelAction: mocks.clear,
  eraseCeremonyEntryAction: mocks.erase,
  withdrawCeremonyRevisionAction: mocks.withdraw,
}));
const id = (n: number) =>
    `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`,
  sha = "a".repeat(64);
const scope = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  ceremonyId: id(4),
};
const preview = {
  entryId: id(5),
  rolePreview: "Stolistes",
  roleTruncated: false,
};
const revision = (n = 1, copies = true) => ({
  revision: n,
  contentSha256: sha,
  payloadSha256: sha,
  performanceInstantMs: 0,
  timeZone: "UTC",
  withdrawn: false,
  enteredCopies: copies ? [{ ...preview }] : [],
});
const snapshot = () => ({
  ceremonyId: id(4),
  templeId: id(2),
  ritualId: id(3),
  headVersion: 3,
  latestRevision: 1,
  label: "Synthetic meeting" as string | null,
  performanceInstantMs: 0,
  timeZone: "old/unknown",
  enteredDraftEntries: [
    {
      entryId: id(5),
      roles: [{ rolePreview: "Stolistes", roleTruncated: false }],
    },
  ],
  unmanagedDraftChoices: false,
});
const reply = () => ({
  ok: true,
  snapshot: snapshot(),
  revisions: [revision()],
  title: "Example ritual" as string | null,
});
const settled = (actor: string | null) => ({
  isPending: false,
  data: actor ? { user: { id: actor } } : null,
});
const show = (initial: unknown = reply()) =>
  render(<CeremonyPrivacyPanel scope={scope} initial={initial} />);
async function confirm(label: string) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Confirm privacy action" }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue(settled(id(1)));
  mocks.read.mockResolvedValue(reply());
  mocks.clear.mockResolvedValue({
    ok: true,
    ceremonyId: id(4),
    headVersion: 4,
    cleared: true,
  });
  mocks.erase.mockResolvedValue({
    ok: true,
    ceremonyId: id(4),
    entryId: id(5),
    headVersion: 4,
    draftChanged: true,
    retiredRevisions: 1,
  });
  mocks.withdraw.mockImplementation(async (r) => ({
    ok: true,
    pin: r.pin,
    payloadSha256: r.payloadSha256,
    withdrawn: true,
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("ceremony metadata privacy controls", () => {
  it("shows metadata, deduplicates entry identities and supports unknown stored zones", () => {
    show();
    expect(screen.getByText("1970-01-01T00:00:00.000Z")).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "Erase entered entry" }),
    ).toHaveLength(1);
    expect(screen.getByText(id(5))).toBeTruthy();
    expect(screen.queryByText(sha)).toBeNull();
  });
  it("requires confirmation and sends a no-CAS label command, then refreshes", async () => {
    const next = reply();
    next.snapshot.headVersion = 4;
    next.snapshot.label = null;
    mocks.read.mockResolvedValue(next);
    fireEvent.click(
      show().getByRole("button", { name: "Clear ceremony label" }),
    );
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").textContent).toContain(
      "Published versions never contain the label",
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm privacy action",
      }),
    );
    await screen.findByText("Label clearing acknowledged.");
    expect(mocks.clear).toHaveBeenCalledWith({
      version: 1,
      expectedActorId: id(1),
      ceremonyId: id(4),
    });
    await screen.findByText("Unlabelled ceremony");
  });
  it("requires refresh and a new confirmation after an uncertain non-CAS label clear", async () => {
    mocks.clear.mockRejectedValueOnce(new Error("lost"));
    show();
    await confirm("Clear ceremony label");
    await screen.findByText(/privacy action could not be confirmed/);
    expect(mocks.clear).toHaveBeenCalledTimes(1);
    expect(
      (
        screen.getByRole("button", {
          name: "Clear ceremony label",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText(/Label clearing is still unconfirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm label clearing again" }),
    );
    expect(mocks.clear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeTruthy();
    const next = reply();
    next.snapshot.label = null;
    next.snapshot.headVersion = 4;
    mocks.read.mockResolvedValue(next);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm privacy action",
      }),
    );
    await screen.findByText("Label clearing acknowledged.");
    expect(mocks.clear).toHaveBeenCalledTimes(2);
  });
  it("can confirm only the current single label state after an unknown clear", async () => {
    mocks.clear.mockResolvedValue({ ok: false, code: "UNAVAILABLE" });
    show();
    await confirm("Clear ceremony label");
    await screen.findByText(/privacy action could not be confirmed/);
    const next = reply();
    next.snapshot.label = null;
    mocks.read.mockResolvedValue(next);
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText("The ceremony currently has no label.");
    expect(
      screen.queryByRole("button", { name: "Confirm label clearing again" }),
    ).toBeNull();
    expect(mocks.clear).toHaveBeenCalledTimes(1);
  });
  it("reloads page2-only entries and never treats loaded absence as global erasure", async () => {
    const initial = reply();
    initial.snapshot.enteredDraftEntries = [];
    initial.snapshot.latestRevision = 201;
    initial.revisions = Array.from({ length: 100 }, (_, i) =>
      revision(i + 1, false),
    );
    let afterUnknown = false;
    mocks.read.mockImplementation(async (r) => ({
      ...initial,
      revisions: Array.from({ length: 100 }, (_, i) =>
        revision(
          r.afterRevision + i + 1,
          !afterUnknown && r.afterRevision + i + 1 === 150,
        ),
      ),
    }));
    mocks.erase
      .mockImplementationOnce(async () => {
        afterUnknown = true;
        return { ok: false, code: "UNAVAILABLE" };
      })
      .mockResolvedValueOnce({
        ok: true,
        ceremonyId: id(4),
        entryId: id(5),
        headVersion: 3,
        draftChanged: false,
        retiredRevisions: 1,
      });
    show(initial);
    fireEvent.click(
      screen.getByRole("button", { name: "Load more published versions" }),
    );
    await screen.findByText(id(5));
    await confirm("Erase entered entry");
    await screen.findByText(/privacy action could not be confirmed/);
    const count = mocks.read.mock.calls.length;
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText(/Absence from loaded pages does not prove erasure/);
    expect(
      mocks.read.mock.calls.slice(count).map(([r]) => r.afterRevision),
    ).toEqual([0, 100]);
    expect(screen.queryByText(/Entry erasure acknowledged/)).toBeNull();
    expect(mocks.erase).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Load more published versions" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm erasure again" }),
    );
    expect(mocks.erase).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog").textContent).toContain(
      "including versions not loaded here",
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm privacy action",
      }),
    );
    await screen.findByText(
      "Entry erasure acknowledged, including all linked published versions.",
    );
    expect(mocks.erase.mock.calls[1][0]).toEqual({
      version: 1,
      expectedActorId: id(1),
      ceremonyId: id(4),
      entryId: id(5),
    });
  });
  it("does not allow another erasure if its all-loaded-pages refresh fails", async () => {
    mocks.erase.mockResolvedValue({ ok: false, code: "UNAVAILABLE" });
    mocks.read.mockRejectedValue(new Error("offline"));
    show();
    await confirm("Erase entered entry");
    await screen.findByText(/privacy action could not be confirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText(/privacy metadata is unavailable/);
    expect(
      screen.queryByRole("button", { name: "Confirm erasure again" }),
    ).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Clear ceremony label",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it("retries only the exact immutable withdrawal request", async () => {
    mocks.withdraw.mockRejectedValueOnce(new Error("lost"));
    show();
    await confirm("Withdraw published version");
    await screen.findByText(
      /published-version withdrawal is still unconfirmed/,
    );
    const request = mocks.withdraw.mock.calls[0][0];
    fireEvent.click(
      screen.getByRole("button", { name: "Retry exact version withdrawal" }),
    );
    await screen.findByText("Published version withdrawal acknowledged.");
    expect(mocks.withdraw.mock.calls[1][0]).toBe(request);
    expect(request.pin).toEqual({
      templeId: id(2),
      ceremonyId: id(4),
      ritualId: id(3),
      revision: 1,
      contentSha256: sha,
      locale: "en",
    });
  });
  it("clears metadata and pointers on a known fresh access denial", async () => {
    mocks.read.mockResolvedValue({ ok: false, code: "NOT_FOUND" });
    show();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText(/ceremony was not found/);
    expect(screen.queryByText(id(5))).toBeNull();
    expect(screen.queryByText("Example ritual")).toBeNull();
  });
  it("clears a stale title when its optional fresh decoration is unavailable", async () => {
    const next = reply();
    next.title = null;
    mocks.read.mockResolvedValue(next);
    show();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText("Ritual title unavailable");
    expect(screen.queryByText("Example ritual")).toBeNull();
  });
  it("retains erasure controls for unmanaged draft choices and unknown roles", () => {
    const value = reply();
    value.snapshot.unmanagedDraftChoices = true;
    value.snapshot.enteredDraftEntries[0].roles = [];
    show(value);
    expect(screen.getByText(/Some draft choices cannot be shown/)).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Erase entered entry",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
  it("clears an in-flight erasure and ignores its response after an account switch", async () => {
    const held = defer<unknown>();
    mocks.erase.mockReturnValue(held.promise);
    const view = show();
    await confirm("Erase entered entry");
    await waitFor(() => expect(mocks.erase).toHaveBeenCalledTimes(1));
    mocks.session.mockReturnValue(settled(id(9)));
    view.rerender(<CeremonyPrivacyPanel scope={scope} initial={reply()} />);
    await act(async () =>
      held.resolve({
        ok: true,
        ceremonyId: id(4),
        entryId: id(5),
        headVersion: 4,
        draftChanged: true,
        retiredRevisions: 1,
      }),
    );
    expect(screen.queryByText(id(5))).toBeNull();
    expect(screen.queryByText(/Entry erasure acknowledged/)).toBeNull();
    expect(
      screen.getByText(/pending privacy action may already have completed/),
    ).toBeTruthy();
  });
  it("keeps an earlier uncertain erasure after re-confirmation is definitively refused", async () => {
    mocks.erase
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code: "REVISION_EXHAUSTED" });
    show();
    await confirm("Erase entered entry");
    await screen.findByText(/privacy action could not be confirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText(/Erasure is still unconfirmed/);
    await confirm("Confirm erasure again");
    await screen.findByText(/privacy metadata is unavailable/);
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await screen.findByText(/Erasure is still unconfirmed/);
    expect(
      screen.getByRole("button", { name: "Confirm erasure again" }),
    ).toBeTruthy();
    expect(mocks.erase).toHaveBeenCalledTimes(2);
  });
  it("separates acknowledged mutation success from an unavailable refresh", async () => {
    mocks.read.mockRejectedValue(new Error("refresh offline"));
    show();
    await confirm("Withdraw published version");
    await screen.findByText("Published version withdrawal acknowledged.");
    await screen.findByText(/privacy metadata is unavailable/);
    expect(
      screen.queryByText(/privacy action could not be confirmed/),
    ).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Erase entered entry",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it("unlocks other privacy actions after a definitively refused exact withdrawal retry and refresh", async () => {
    mocks.withdraw
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code: "INVALID_REQUEST" });
    show();
    await confirm("Withdraw published version");
    await screen.findByText(
      /published-version withdrawal is still unconfirmed/,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Retry exact version withdrawal" }),
    );
    await screen.findByText(/privacy metadata is unavailable/);
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony privacy" }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Erase entered entry",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    expect(
      screen.queryByRole("button", { name: "Retry exact version withdrawal" }),
    ).toBeNull();
    expect(mocks.withdraw).toHaveBeenCalledTimes(2);
  });
});
