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
import LocaleProvider from "@/i18n/LocaleProvider";
import LocaleTheme from "@/i18n/LocaleTheme";
import { messages } from "@/locales/en/messages.js";
import type { TempleContextWithdrawalResult } from "@/temples/templeContextWithdrawalSql";
import { TempleContextWithdrawalPanel } from "./TempleContextWithdrawalPanel";

const actor = "019b085a-0000-7000-8000-000000000001",
  templeId = "019b085a-0000-7000-8000-000000000002";
const session = vi.hoisted(() => ({
  id: "019b085a-0000-7000-8000-000000000001" as string | null,
  pending: false,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/temples/admin/synthetic",
}));
vi.mock("@/auth/client", () => ({
  useSession: () => ({
    isPending: session.pending,
    data: session.id ? { user: { id: session.id } } : null,
  }),
}));
vi.mock("../../templeContextWithdrawalActions", () => ({
  openTempleContextWithdrawalAction: vi.fn(),
  withdrawEarlierTempleContextsAction: vi.fn(),
}));
const success = (
  generation = 3,
  unchanged = true,
): TempleContextWithdrawalResult => ({
  ok: true,
  snapshot: { version: 1, templeId, generation },
  unchanged,
});
function actions() {
  return {
    open: vi.fn(
      async (_input: unknown): Promise<TempleContextWithdrawalResult> =>
        success(),
    ),
    withdraw: vi.fn(
      async (_input: unknown): Promise<TempleContextWithdrawalResult> =>
        success(4, false),
    ),
  };
}
function view(
  ports: ReturnType<typeof actions>,
  props = { actorId: actor, templeId },
) {
  return (
    <LocaleProvider locale="en" messages={messages} policy="private">
      <LocaleTheme>
        <TempleContextWithdrawalPanel {...props} actions={ports} />
      </LocaleTheme>
    </LocaleProvider>
  );
}
async function open() {
  fireEvent.click(
    screen.getByRole("button", { name: "Withdraw earlier defaults" }),
  );
  return screen.findByRole("dialog", {
    name: "Withdraw earlier temple defaults?",
  });
}
async function confirm() {
  const dialog = await screen.findByRole("dialog", {
    name: "Withdraw earlier temple defaults?",
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Withdraw earlier copies" }),
  );
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  session.id = actor;
  session.pending = false;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("current-account withdrawal controls and complete-state retries", () => {
  it("loads fresh admin state, explains the copy boundary, and confirms the selected generation", async () => {
    const ports = actions();
    render(view(ports));
    await open();
    expect(ports.open).toHaveBeenCalledWith({
      version: 1,
      expectedActorId: actor,
      templeId,
    });
    expect(ports.withdraw).not.toHaveBeenCalled();
    await confirm();
    await screen.findByText(
      "Earlier copies will be withdrawn at their next online check.",
    );
    expect(ports.withdraw).toHaveBeenCalledWith({
      version: 1,
      expectedActorId: actor,
      templeId,
      expectedGeneration: 3,
    });
  });
  it("canceling confirmation never writes", async () => {
    const ports = actions();
    render(view(ports));
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(ports.withdraw).not.toHaveBeenCalled();
  });
  it("retries an unconfirmed withdrawal byte-for-byte and accepts a reached boundary without claiming authorship", async () => {
    const ports = actions();
    ports.withdraw
      .mockRejectedValueOnce(new Error("Synthetic lost acknowledgment"))
      .mockResolvedValueOnce(success(4, true));
    render(view(ports));
    await open();
    await confirm();
    await screen.findByRole("button", { name: "Retry same withdrawal" });
    fireEvent.click(
      screen.getByRole("button", { name: "Retry same withdrawal" }),
    );
    await screen.findByText(
      "Earlier copies will be withdrawn at their next online check.",
    );
    expect(ports.withdraw.mock.calls[1][0]).toEqual(
      ports.withdraw.mock.calls[0][0],
    );
    expect(ports.open).toHaveBeenCalledOnce();
  });
  it("loads a fresh boundary for a new explicitly confirmed intent and warns that the earlier one may have completed", async () => {
    const ports = actions();
    ports.withdraw.mockRejectedValueOnce(
      new Error("Synthetic lost acknowledgment"),
    );
    render(view(ports));
    await open();
    await confirm();
    await screen.findByRole("button", { name: "Retry same withdrawal" });
    ports.open.mockResolvedValueOnce(success(4));
    fireEvent.click(
      screen.getByRole("button", { name: "Load current withdrawal state" }),
    );
    await screen.findByText(
      "A previous withdrawal may already have completed. Confirming now starts a new withdrawal from the current state.",
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    ports.open.mockResolvedValueOnce(success(4));
    await open();
    expect(
      screen.getByText(
        "A previous withdrawal may already have completed. Confirming now starts a new withdrawal from the current state.",
      ),
    ).toBeTruthy();
    ports.withdraw.mockResolvedValueOnce(success(5, false));
    await confirm();
    await screen.findByText(
      "Earlier copies will be withdrawn at their next online check.",
    );
    expect(ports.withdraw.mock.calls[1][0]).toMatchObject({
      expectedGeneration: 4,
    });
  });
  it("does not accept a wrong-temple or regressing read snapshot", async () => {
    const ports = actions();
    render(view(ports));
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    ports.open.mockResolvedValueOnce(success(2));
    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw earlier defaults" }),
    );
    await screen.findByText(
      "Withdrawal state is unavailable. Load current state before trying again.",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ports.withdraw).not.toHaveBeenCalled();
  });
  it.each(["NOT_FOUND", "ACCOUNT_CHANGED", "NOT_AUTHENTICATED"] as const)(
    "fresh %s refusal closes the operation without a retry token",
    async (code) => {
      const ports = actions();
      ports.withdraw.mockResolvedValueOnce({ ok: false, code });
      render(view(ports));
      await open();
      await confirm();
      await screen.findByText(
        "Sign in with the same account and current temple administration access to withdraw earlier copies.",
      );
      expect(
        screen.queryByRole("button", { name: "Retry same withdrawal" }),
      ).toBeNull();
    },
  );
  it("handles a temple with no historical officer copy without manufacturing another command", async () => {
    const ports = actions();
    ports.open.mockResolvedValueOnce(success(0));
    ports.withdraw.mockResolvedValueOnce(success(0));
    render(view(ports));
    await open();
    await confirm();
    await screen.findByText(
      "There are no earlier officer defaults to withdraw.",
    );
    expect(ports.withdraw).toHaveBeenCalledOnce();
  });
  it("suppresses a late response after an away-and-back account cycle", async () => {
    const ports = actions(),
      held = deferred<TempleContextWithdrawalResult>();
    ports.withdraw.mockReturnValueOnce(held.promise);
    const mounted = render(view(ports));
    await open();
    await confirm();
    session.id = "019b085a-0000-7000-8000-000000000099";
    mounted.rerender(view(ports));
    expect(
      screen.queryByRole("button", { name: "Withdraw earlier defaults" }),
    ).toBeNull();
    session.id = actor;
    mounted.rerender(view(ports));
    await act(async () => {
      held.resolve(success(4));
    });
    expect(
      screen.queryByText(
        "Earlier copies will be withdrawn at their next online check.",
      ),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Retry same withdrawal" }),
    ).toBeNull();
  });
  it("keeps opening and withdrawal single-flight before React paints busy state", async () => {
    const ports = actions(),
      held = deferred<TempleContextWithdrawalResult>();
    ports.open.mockReturnValueOnce(held.promise);
    render(view(ports));
    const button = screen.getByRole("button", {
      name: "Withdraw earlier defaults",
    });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(ports.open).toHaveBeenCalledOnce();
    await act(async () => {
      held.resolve(success());
    });
    await confirm();
    await screen.findByText(
      "Earlier copies will be withdrawn at their next online check.",
    );
    expect(ports.withdraw).toHaveBeenCalledOnce();
  });
});
