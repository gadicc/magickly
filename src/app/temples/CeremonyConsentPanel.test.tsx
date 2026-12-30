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
import { CeremonyConsentPanel } from "./CeremonyConsentPanel";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  read: vi.fn(),
  set: vi.fn(),
}));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("./ceremonyConsentActions", () => ({
  readCeremonyConsentAction: mocks.read,
  setCeremonyConsentAction: mocks.set,
}));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const scope = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  membershipId: id(3),
};
const snapshot = (allowed = false, revision = 0) => ({
  templeId: id(2),
  membershipId: id(3),
  allowed,
  revision,
  noticeVersion: allowed ? 1 : null,
});
const reply = (allowed = false, revision = 0, unchanged = true) => ({
  ok: true,
  unchanged,
  snapshot: snapshot(allowed, revision),
});
const settled = (actor: string | null) => ({
  isPending: false,
  data: actor ? { user: { id: actor } } : null,
});
const show = (initial: unknown = reply()) =>
  render(<CeremonyConsentPanel scope={scope} initial={initial} />);
const allow = () =>
  screen.getByRole("button", { name: "Allow ceremony copies" });
function defer<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue(settled(id(1)));
  mocks.read.mockResolvedValue(reply());
  mocks.set.mockImplementation(async (r) =>
    reply(r.allowed, r.expectedRevision + 1, false),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("independent saved-settings ceremony permission", () => {
  it("shows the complete notice while off and after enabling, without a checkbox draft", async () => {
    show();
    expect(screen.getByText(/off unless you turn it on/)).toBeTruthy();
    expect(screen.getByText(/any participant, including you/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText("Ceremony copies are off.")).toBeTruthy();
    fireEvent.click(allow());
    await screen.findByText("Ceremony-copy choice saved.");
    expect(mocks.set).toHaveBeenCalledWith({
      ...scope,
      expectedRevision: 0,
      allowed: true,
      noticeVersion: 1,
    });
    expect(screen.getByText("Ceremony copies are on.")).toBeTruthy();
    expect(screen.getByText(/off unless you turn it on/)).toBeTruthy();
  });
  it("requires an explicit whole-version confirmation before revocation", async () => {
    show(reply(true, 2));
    fireEvent.click(
      screen.getByRole("button", { name: "Stop ceremony copies" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Stop copies and withdraw affected versions?",
    });
    expect(
      within(dialog).getByText(/Each whole version becomes unavailable/),
    ).toBeTruthy();
    expect(mocks.set).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stop ceremony copies" }),
    );
    await screen.findByText("Ceremony copies are off.");
    expect(mocks.set).toHaveBeenCalledWith({
      ...scope,
      expectedRevision: 2,
      allowed: false,
      noticeVersion: null,
    });
  });
  it("retains the identical uncertain request and does not offer an inverse toggle", async () => {
    mocks.set.mockRejectedValueOnce(new Error("synthetic transport"));
    show();
    fireEvent.click(allow());
    await screen.findByText(/permission change could not be confirmed/);
    expect(
      screen.queryByRole("button", { name: "Stop ceremony copies" }),
    ).toBeNull();
    const first = mocks.set.mock.calls[0][0];
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same permission change" }),
    );
    await screen.findByText("Ceremony copies are on.");
    expect(mocks.set.mock.calls[1][0]).toBe(first);
  });
  it.each(["INVALID_REQUEST", "REVISION_EXHAUSTED", "REVISION_CHANGED"])(
    "does not automatically retry definitive %s",
    async (code) => {
      mocks.set.mockResolvedValue({ ok: false, code });
      show();
      fireEvent.click(allow());
      await waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(
          screen.queryByRole("button", {
            name: "Retry the same permission change",
          }),
        ).toBeNull(),
      );
      if (code === "REVISION_CHANGED")
        expect(
          screen.queryByRole("button", { name: "Allow ceremony copies" }),
        ).toBeNull();
    },
  );
  it("explicitly loads current state after a conflict without claiming authorship", async () => {
    mocks.set.mockResolvedValue({ ok: false, code: "REVISION_CHANGED" });
    mocks.read.mockResolvedValue(reply(true, 5));
    show();
    fireEvent.click(allow());
    await screen.findByText(/choice changed elsewhere/);
    fireEvent.click(
      screen.getByRole("button", { name: "Load current ceremony-copy choice" }),
    );
    await screen.findByText("Current ceremony-copy choice confirmed.");
    expect(screen.getByText("Ceremony copies are on.")).toBeTruthy();
    expect(screen.queryByText("Ceremony-copy choice saved.")).toBeNull();
  });
  it("loads despite an unavailable initial read and keeps the notice visible", async () => {
    show({ ok: false, code: "UNAVAILABLE" });
    expect(screen.getByText(/any participant, including you/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Load current ceremony-copy choice" }),
    );
    await screen.findByText("Ceremony copies are off.");
  });
  it("rejects mismatched enrollment replies as uncertain rather than accepting success", async () => {
    mocks.set.mockResolvedValue({
      ...reply(true, 1, false),
      snapshot: { ...snapshot(true, 1), membershipId: id(8) },
    });
    show();
    fireEvent.click(allow());
    await screen.findByText(/permission change could not be confirmed/);
    expect(screen.getByText("Ceremony copies are off.")).toBeTruthy();
  });
  it("clears a pending request on account switch and ignores its late response", async () => {
    const held = defer<ReturnType<typeof reply>>();
    mocks.set.mockReturnValue(held.promise);
    const view = show();
    fireEvent.click(allow());
    await waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(1));
    mocks.session.mockReturnValue(settled(id(9)));
    view.rerender(<CeremonyConsentPanel scope={scope} initial={reply()} />);
    await act(async () => held.resolve(reply(true, 1, false)));
    expect(screen.queryByText("Ceremony copies are on.")).toBeNull();
    expect(screen.queryByText("Ceremony copies are off.")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Retry the same permission change",
      }),
    ).toBeNull();
    expect(
      screen.getByText(/pending permission change may already have completed/),
    ).toBeTruthy();
  });
  it("suspends controls while session pending and refuses late replies across that epoch", async () => {
    const held = defer<ReturnType<typeof reply>>();
    mocks.set.mockReturnValue(held.promise);
    const view = show();
    fireEvent.click(allow());
    mocks.session.mockReturnValue({ isPending: true, data: null });
    view.rerender(<CeremonyConsentPanel scope={scope} initial={reply()} />);
    expect(
      (
        screen.getByRole("button", {
          name: "Load current ceremony-copy choice",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await act(async () => held.resolve(reply(true, 1, false)));
    mocks.session.mockReturnValue(settled(id(1)));
    view.rerender(<CeremonyConsentPanel scope={scope} initial={reply()} />);
    expect(
      screen.getByRole("button", { name: "Retry the same permission change" }),
    ).toBeTruthy();
    expect(screen.queryByText("Ceremony copies are on.")).toBeNull();
  });
  it("handles an initially uncertain departure as unknown, then clears on not-found", async () => {
    mocks.set
      .mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" })
      .mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    show();
    fireEvent.click(allow());
    await screen.findByText(/permission change could not be confirmed/);
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same permission change" }),
    );
    await screen.findByText(
      /pending permission change may already have completed/,
    );
    expect(screen.queryByText("Ceremony-copy choice saved.")).toBeNull();
    expect(screen.queryByText("Ceremony copies are off.")).toBeNull();
  });
  it("rejects a regressing reload and preserves the confirmed state", async () => {
    mocks.read.mockResolvedValue(reply(false, 1));
    show(reply(true, 3));
    fireEvent.click(
      screen.getByRole("button", { name: "Load current ceremony-copy choice" }),
    );
    await screen.findByText(/permission is unavailable/);
    expect(screen.getByText("Ceremony copies are on.")).toBeTruthy();
  });
});
