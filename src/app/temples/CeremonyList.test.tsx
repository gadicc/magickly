// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CeremonyList } from "./CeremonyList";

const mocks = vi.hoisted(() => ({ session: vi.fn(), list: vi.fn() }));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("./ceremonyAdminActions", () => ({ listCeremoniesAction: mocks.list }));
const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const scope = { version: 1 as const, expectedActorId: id(1), templeId: id(2) };
const row = (n: number, time = -n) => ({
  ceremonyId: id(n),
  ritualId: id(3),
  label: `Synthetic event ${n}`,
  headVersion: 1,
  latestRevision: 0,
  performanceInstantMs: time,
  timeZone: "UTC",
  latestRetained: false,
  retainedCopies: false,
});
const page = () => ({
  ok: true,
  templeId: id(2),
  ceremonies: [row(4)],
  nextCursor: null,
  titles: [{ id: id(3), title: "Example ritual" }],
});
const show = (initial: unknown = page()) =>
  render(<CeremonyList scope={scope} initial={initial} />);
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue({
    isPending: false,
    data: { user: { id: id(1) } },
  });
  mocks.list.mockResolvedValue(page());
});
afterEach(cleanup);
describe("scoped ceremony metadata list", () => {
  it("keeps event labels, unavailable titles and available-version status distinct", () => {
    const value = page();
    value.ceremonies[0].label = null as never;
    value.ceremonies[0].latestRevision = 2;
    value.ceremonies[0].retainedCopies = true;
    value.titles = null as never;
    show(value);
    expect(screen.getByText("Unlabelled ceremony")).toBeTruthy();
    expect(screen.getByText("Ritual title unavailable")).toBeTruthy();
    expect(
      screen.getByText(
        "Latest version withdrawn. Older copies are still retained.",
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Edit ceremony draft" })
        .getAttribute("href"),
    ).toBe(`/temples/admin/${scope.templeId}/ceremonies/${id(4)}/draft`);
  });
  it("replaces the first page and clears stale optional title decorations", async () => {
    const value = page();
    value.titles = null as never;
    mocks.list.mockResolvedValue(value);
    show();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony list" }),
    );
    await screen.findByText("Ritual title unavailable");
    expect(screen.queryByText("Example ritual")).toBeNull();
  });
  it("loads an exclusive next page and retains the first page", async () => {
    const rows = Array.from({ length: 50 }, (_, i) => row(i + 4));
    const value = {
      ...page(),
      ceremonies: rows,
      nextCursor: {
        ceremonyId: rows[49].ceremonyId,
        performanceInstantMs: rows[49].performanceInstantMs,
      },
    };
    mocks.list.mockResolvedValue({ ...page(), ceremonies: [row(54)] });
    show(value);
    fireEvent.click(
      screen.getByRole("button", { name: "Load more ceremonies" }),
    );
    await screen.findByText("Synthetic event 54");
    expect(mocks.list).toHaveBeenCalledWith({
      ...scope,
      before: value.nextCursor,
    });
    expect(screen.getByText("Synthetic event 4")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Load more ceremonies" }),
    ).toBeNull();
  });
  it("clears all displayed metadata on a fresh known scope denial", async () => {
    mocks.list.mockResolvedValue({ ok: false, code: "NOT_FOUND" });
    show();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony list" }),
    );
    await screen.findByText(/These ceremonies were not found/);
    expect(screen.queryByText("Synthetic event 4")).toBeNull();
    expect(screen.queryByText("Example ritual")).toBeNull();
  });
  it("keeps transiently stale metadata marked and refuses malformed new scopes", async () => {
    mocks.list.mockResolvedValue({ ...page(), templeId: id(9) });
    show();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony list" }),
    );
    await screen.findByText(/Previously loaded entries may be out of date/);
    expect(screen.getByText("Synthetic event 4")).toBeTruthy();
  });
  it("does not adopt a late response after switching accounts", async () => {
    let resolve!: (v: unknown) => void;
    mocks.list.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = show();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh ceremony list" }),
    );
    mocks.session.mockReturnValue({
      isPending: false,
      data: { user: { id: id(9) } },
    });
    view.rerender(<CeremonyList scope={scope} initial={page()} />);
    await act(async () => resolve(page()));
    expect(screen.queryByText("Synthetic event 4")).toBeNull();
    expect(screen.queryByRole("link", { name: "Create ceremony" })).toBeNull();
  });
});
