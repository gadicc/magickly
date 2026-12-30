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
import { prepareOfficerForm } from "@/temples/officerForm";
import type { OfficerAdminSnapshot } from "@/temples/officerRead";
import { OfficerAdministration } from "./OfficerAdministration";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  prepare: vi.fn(),
  publish: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/auth/client", () => ({ useSession: mocks.session }));
vi.mock("./officerActions", () => ({
  prepareOfficerAction: mocks.prepare,
  publishOfficerAction: mocks.publish,
  refreshOfficersAction: mocks.refresh,
}));
const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const snapshot = (): OfficerAdminSnapshot => ({
  templeId: id(3),
  revision: 2,
  serverTimeMs: Date.parse("2026-11-27T12:00:00.000Z"),
  history: { terms: [], appointments: [] },
  current: [],
  members: [
    {
      membershipId: id(7),
      displayName: "Synthetic current member",
      motto: null,
      currentMember: true,
    },
  ],
});
const show = (value = snapshot()) =>
  render(
    <OfficerAdministration
      naming={{ hemisphere: "south", upcoming: { year: 2027, march: true } }}
      actorId={id(2)}
      templeId={id(3)}
      initial={{ ok: true, snapshot: value }}
    />,
  );
const settled = (value: unknown) => ({
  isPending: false,
  data: { user: { id: value } },
});
function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fillNewTerm() {
  fireEvent.click(screen.getByRole("button", { name: "Add installation" }));
  fireEvent.change(screen.getByLabelText(/Installation name/), {
    target: { value: "Synthetic installation" },
  });
  fireEvent.change(screen.getByRole("combobox", { name: /Time zone/ }), {
    target: { value: "Asia/Jerusalem" },
  });
  fireEvent.change(screen.getByLabelText("Starts"), {
    target: { value: "2027-04-09T19:00" },
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue(settled(id(2)));
  mocks.prepare.mockImplementation(async (input) => prepareOfficerForm(input));
  mocks.publish.mockResolvedValue({
    ok: true,
    templeId: id(3),
    eventId: id(9),
    beforeRevision: 2,
    afterRevision: 3,
    replayed: false,
  });
  mocks.refresh.mockResolvedValue({
    ok: true,
    snapshot: { ...snapshot(), revision: 3 },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("officer administration pending requests", () => {
  it("opens Add installation with the temple's suggested season", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add installation" }));
    expect(
      (screen.getByLabelText(/Installation name/) as HTMLInputElement).value,
    ).toBe("2027 Autumn Equinox");
  });
  it("prepares, freezes and publishes canonical dates, then refreshes after known success", async () => {
    show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await screen.findByText("Officer changes saved.");
    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.publish).toHaveBeenCalledOnce();
    expect(mocks.publish.mock.calls[0][0]).toMatchObject({
      expectedActorId: id(2),
      templeId: id(3),
      expectedRevision: 2,
      operations: [{ startsAt: "2027-04-09T16:00:00.000Z" }],
    });
    expect(mocks.refresh).toHaveBeenCalledWith(id(3), id(2));
    expect(
      screen.queryByRole("button", { name: "Retry same request" }),
    ).toBeNull();
  });
  it("retries exactly the frozen request after a lost response without preparing again", async () => {
    mocks.publish.mockRejectedValueOnce(new Error("SYNTHETIC_LOST_RESPONSE"));
    show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    const retry = await screen.findByRole("button", {
      name: "Retry same request",
    });
    await waitFor(() =>
      expect((retry as HTMLButtonElement).disabled).toBe(false),
    );
    expect(
      (screen.getByLabelText(/Installation name/) as HTMLInputElement).disabled,
    ).toBe(true);
    fireEvent.click(retry);
    await screen.findByText("Officer changes saved.");
    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(mocks.publish.mock.calls[0][0])).toBe(
      JSON.stringify(mocks.publish.mock.calls[1][0]),
    );
  });
  it("distinguishes a confirmed save from a failed or too-old refresh", async () => {
    mocks.refresh.mockResolvedValue({
      ok: true,
      snapshot: { ...snapshot(), revision: 2 },
    });
    show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await screen.findByText(
      "The changes were saved, but the refreshed history is unavailable. Refresh before making another change.",
    );
    expect(
      screen.queryByRole("button", { name: "Retry same request" }),
    ).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Add installation",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it("keeps an authorization refusal unknown and redacts prior history", async () => {
    mocks.publish.mockResolvedValue({ ok: false, code: "NOT_FOUND" });
    show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await screen.findByRole("button", { name: "Retry same request" });
    expect(screen.queryByLabelText(/Installation name/)).toBeNull();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.prepare).toHaveBeenCalledOnce();
  });
  it("does not re-key an operation conflict and asks before discarding it", async () => {
    mocks.publish.mockResolvedValue({ ok: false, code: "OPERATION_CONFLICT" });
    show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await screen.findByText(
      "This request cannot be retried safely. Discard it and refresh the history.",
    );
    expect(
      screen.queryByRole("button", { name: "Retry same request" }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Discard request and refresh" }),
    );
    await screen.findByRole("dialog");
    expect(mocks.refresh).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Discard and refresh" }),
    );
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(mocks.publish).toHaveBeenCalledOnce();
  });
  it("suppresses a late preparation response after account scope changes", async () => {
    const pending = defer<ReturnType<typeof prepareOfficerForm>>();
    mocks.prepare.mockReturnValue(pending.promise);
    const view = show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await waitFor(() => expect(mocks.prepare).toHaveBeenCalledOnce());
    const old = prepareOfficerForm(mocks.prepare.mock.calls[0][0]);
    mocks.session.mockReturnValue(settled(id(8)));
    view.rerender(
      <OfficerAdministration
        naming={{ hemisphere: "south", upcoming: { year: 2027, march: true } }}
        actorId={id(8)}
        templeId={id(3)}
        initial={{ ok: false, code: "NOT_FOUND" }}
      />,
    );
    await act(async () => pending.resolve(old));
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Installation name/)).toBeNull();
  });
  it("keeps fields editable after conclusive preparation failure", async () => {
    mocks.prepare.mockResolvedValue({ ok: false, code: "INVALID_REQUEST" });
    show();
    fillNewTerm();
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await screen.findByText(
      "The changes could not be prepared. Check the details and your sign-in, then try again.",
    );
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText(/Installation name/) as HTMLInputElement).disabled,
    ).toBe(false);
  });
  it("preserves unedited stored bounds when changing only an installation label", async () => {
    const value = snapshot();
    value.history = {
      terms: [
        {
          id: id(4),
          templeId: id(3),
          label: "Synthetic existing installation",
          timeZone: "Asia/Jerusalem",
          startsAtMs: Date.parse("2020-04-01T16:03:04.567Z"),
          endsAtMs: null,
        },
      ],
      appointments: [],
    };
    show(value);
    fireEvent.click(screen.getByRole("button", { name: "Edit installation" }));
    fireEvent.change(screen.getByLabelText(/Installation name/), {
      target: { value: "Synthetic relabel" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    await screen.findByText("Officer changes saved.");
    expect(mocks.prepare.mock.calls[0][0]).toMatchObject({
      operations: [{ startsAt: { instant: "2020-04-01T16:03:04.567Z" } }],
    });
    expect(mocks.publish.mock.calls[0][0]).toMatchObject({
      operations: [{ startsAt: "2020-04-01T16:03:04.567Z" }],
    });
  });
});

it("does not accept an older revision on a later manual refresh after a confirmed save", async () => {
  mocks.refresh.mockResolvedValue({
    ok: true,
    snapshot: { ...snapshot(), revision: 2 },
  });
  show();
  fillNewTerm();
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByText(
    "The changes were saved, but the refreshed history is unavailable. Refresh before making another change.",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Refresh officer history" }),
  );
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(2));
  expect(
    (
      screen.getByRole("button", {
        name: "Add installation",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  mocks.refresh.mockResolvedValue({
    ok: true,
    snapshot: { ...snapshot(), revision: 3 },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Refresh officer history" }),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Add installation",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
});

it("isolates a browser-unsupported zone without crashing other terms or editing its dates", () => {
  const Native = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions,
  ) {
    if (options?.timeZone === "America/Ciudad_Juarez")
      throw new RangeError("Synthetic older browser");
    return new Native(locales, options);
  } as typeof Intl.DateTimeFormat);
  const value = snapshot();
  value.history = {
    terms: [
      {
        id: id(4),
        templeId: id(3),
        label: "Synthetic unsupported installation",
        timeZone: "America/Ciudad_Juarez",
        startsAtMs: Date.parse("2020-01-01T00:00:00.000Z"),
        endsAtMs: Date.parse("2026-01-01T00:00:00.000Z"),
      },
      {
        id: id(14),
        templeId: id(3),
        label: "Synthetic supported installation",
        timeZone: "UTC",
        startsAtMs: Date.parse("2026-01-01T00:00:00.000Z"),
        endsAtMs: null,
      },
    ],
    appointments: [],
  };
  show(value);
  const old = screen.getByRole("button", {
    name: /Synthetic unsupported installation/,
  });
  fireEvent.click(old);
  const unsupported = screen.getByRole("region", {
    name: /Synthetic unsupported installation/,
  });
  expect(
    within(unsupported).getByText(/This browser does not support/),
  ).toBeTruthy();
  expect(
    within(unsupported).getByText(/2020-01-01T00:00:00.000Z/),
  ).toBeTruthy();
  expect(
    (
      within(unsupported).getByRole("button", {
        name: "Edit installation",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  const supported = screen.getByRole("region", {
    name: /Synthetic supported installation/,
  });
  expect(
    (
      within(supported).getByRole("button", {
        name: "Edit installation",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});

it("retires a late same-component publish response on session change and warns that it may have saved", async () => {
  const response =
    defer<
      Awaited<
        ReturnType<typeof import("./officerActions").publishOfficerAction>
      >
    >();
  mocks.publish.mockReturnValue(response.promise);
  const view = show();
  fillNewTerm();
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce());
  mocks.session.mockReturnValue(settled(id(8)));
  view.rerender(
    <OfficerAdministration
      naming={{ hemisphere: "south", upcoming: { year: 2027, march: true } }}
      actorId={id(2)}
      templeId={id(3)}
      initial={{ ok: true, snapshot: snapshot() }}
    />,
  );
  await screen.findByText(
    "An earlier save may have completed. Refresh its history after signing in again.",
  );
  await act(async () =>
    response.resolve({
      ok: true,
      templeId: id(3),
      eventId: id(9),
      beforeRevision: 2,
      afterRevision: 3,
      replayed: false,
    }),
  );
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "Temple officers" })).toBeNull();
});

it("retains edits on a revision refusal, and uses a new operation ID only after a conclusive refusal", async () => {
  mocks.publish.mockResolvedValueOnce({ ok: false, code: "INVALID_CHANGE" });
  show();
  fillNewTerm();
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByText(
    "This change is not valid for the recorded service. Review its dates and history.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByText("Officer changes saved.");
  expect(mocks.prepare.mock.calls[0][0].operationId).not.toBe(
    mocks.prepare.mock.calls[1][0].operationId,
  );
});

it("ignores a preparation echo for another operation and serializes double saves", async () => {
  const response = defer<ReturnType<typeof prepareOfficerForm>>();
  mocks.prepare.mockReturnValue(response.promise);
  show();
  fillNewTerm();
  const save = screen.getByRole("button", { name: "Save officers" });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(mocks.prepare).toHaveBeenCalledOnce());
  const parsed = prepareOfficerForm({
    ...mocks.prepare.mock.calls[0][0],
    operationId: id(99),
  });
  await act(async () => response.resolve(parsed));
  expect(mocks.publish).not.toHaveBeenCalled();
});

it("keeps a revision-conflicted draft visible and blocks saving until a warned refresh", async () => {
  mocks.publish.mockResolvedValue({ ok: false, code: "REVISION_CHANGED" });
  show();
  fillNewTerm();
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByText(
    "Officer history changed. Discard these edits and refresh before saving again.",
  );
  expect(
    (screen.getByLabelText(/Installation name/) as HTMLInputElement).value,
  ).toBe("Synthetic installation");
  expect(
    (screen.getByRole("button", { name: "Save officers" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Refresh officer history" }),
  );
  await screen.findByRole("dialog");
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it("selects future service and withdraw controls from server time, not the device clock", () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2099-01-01T00:00:00Z"));
  const value = snapshot();
  value.history = {
    terms: [
      {
        id: id(4),
        templeId: id(3),
        label: "Synthetic upcoming",
        timeZone: "UTC",
        startsAtMs: Date.parse("2027-01-01T00:00:00Z"),
        endsAtMs: null,
      },
    ],
    appointments: [
      {
        id: id(5),
        termId: id(4),
        membershipId: id(7),
        office: "stolistes",
      },
    ],
  };
  show(value);
  expect(
    screen.getByRole("button", { name: "Withdraw future appointment" }),
  ).toBeTruthy();
  expect(screen.getAllByText("Upcoming").length).toBe(2);
});

it("focuses a new form and restores the opening control when cancelled", () => {
  show();
  const open = screen.getByRole("button", { name: "Add installation" });
  open.focus();
  fireEvent.click(open);
  expect(document.activeElement).toBe(
    screen.getByLabelText(/Installation name/),
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(open);
});

it("replaces stale server fold choices after a wall-time edit and submits the chosen exact occurrence", async () => {
  show();
  fillNewTerm();
  fireEvent.change(screen.getByRole("combobox", { name: /Time zone/ }), {
    target: { value: "America/New_York" },
  });
  fireEvent.change(screen.getByLabelText("Starts"), {
    target: { value: "2026-11-01T01:30" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByRole("radiogroup");
  fireEvent.click(screen.getAllByRole("radio")[1]);
  fireEvent.change(screen.getByLabelText("Starts"), {
    target: { value: "2026-11-01T01:45" },
  });
  expect(screen.queryByRole("radiogroup")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByRole("radiogroup");
  expect(
    mocks.prepare.mock.calls[1][0].operations[0].startsAt.chosenInstant,
  ).toBeUndefined();
  fireEvent.click(screen.getAllByRole("radio")[1]);
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  await screen.findByText("Officer changes saved.");
  expect(
    mocks.prepare.mock.calls[2][0].operations[0].startsAt.chosenInstant,
  ).toBe("2026-11-01T06:45:00.000Z");
  expect(mocks.publish.mock.calls[0][0].operations[0].startsAt).toBe(
    "2026-11-01T06:45:00.000Z",
  );
});
