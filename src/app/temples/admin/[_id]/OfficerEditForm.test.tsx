// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OfficerAdminSnapshot } from "@/temples/officerRead";
import { OfficerEditForm, type OfficerEditTarget } from "./OfficerEditForm";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const data = (): OfficerAdminSnapshot => ({
  templeId: id(3),
  revision: 2,
  serverTimeMs: Date.parse("2026-11-27T12:00:00.000Z"),
  history: {
    terms: [
      {
        id: id(4),
        templeId: id(3),
        label: "Synthetic installation",
        timeZone: "Asia/Jerusalem",
        startsAtMs: Date.parse("2027-04-09T16:00:00.123Z"),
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
  },
  current: [],
  members: [
    {
      membershipId: id(7),
      displayName: "Synthetic current",
      motto: "Fiat Pax",
      currentMember: true,
    },
    {
      membershipId: id(8),
      displayName: "Synthetic former name",
      motto: "Synthetic former motto",
      currentMember: false,
    },
  ],
});
const show = (target: OfficerEditTarget) => {
  const submit = vi.fn(),
    cancel = vi.fn();
  render(
    <OfficerEditForm
      target={target}
      snapshot={data()}
      disabled={false}
      submit={submit}
      cancel={cancel}
    />,
  );
  return { submit, cancel };
};
afterEach(cleanup);
describe("officer term and appointment editing", () => {
  it("uses the saved zone for the new term and its local date", () => {
    const { submit } = show({
      kind: "newTerm",
      suggestedName: "2027 Spring Equinox",
      defaultTimeZone: "Europe/Paris",
    });
    expect(
      (screen.getByRole("combobox", { name: /Time zone/ }) as HTMLInputElement)
        .value,
    ).toBe("Europe/Paris");
    fireEvent.change(screen.getByLabelText("Starts"), {
      target: { value: "2027-03-21T19:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          timeZone: "Europe/Paris",
          startsAt: { civil: "2027-03-21T19:00", timeZone: "Europe/Paris" },
        }),
      ],
      null,
    );
  });
  it("offers an editable name without choosing installation dates", () => {
    const { submit } = show({
      kind: "newTerm",
      suggestedName: "2027 Spring Equinox",
    });
    const field = screen.getByLabelText(
      /Installation name/,
    ) as HTMLInputElement;
    expect(field.value).toBe("2027 Spring Equinox");
    expect((screen.getByLabelText("Starts") as HTMLInputElement).value).toBe(
      "",
    );
    fireEvent.change(field, { target: { value: "Michaelmas" } });
    fireEvent.change(screen.getByRole("combobox", { name: /Time zone/ }), {
      target: { value: "Asia/Jerusalem" },
    });
    expect(field.value).toBe("Michaelmas");
    fireEvent.change(screen.getByLabelText("Starts"), {
      target: { value: "2027-09-29T19:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          kind: "addTerm",
          label: "Michaelmas",
          startsAt: { civil: "2027-09-29T19:00", timeZone: "Asia/Jerusalem" },
        }),
      ],
      null,
    );
  });

  it("finds cities with spaces and commits the chosen zone by keyboard", () => {
    const { submit } = show({
      kind: "newTerm",
      suggestedName: "2027 Spring Equinox",
    });
    const zone = screen.getByRole("combobox", {
      name: /Time zone/,
    }) as HTMLInputElement;
    fireEvent.change(zone, { target: { value: "new york" } });
    expect(
      screen.getByRole("option", { name: "America/New_York" }),
    ).toBeTruthy();
    expect(zone.getAttribute("aria-invalid")).toBe("false");
    fireEvent.keyDown(zone, { key: "ArrowDown" });
    fireEvent.keyDown(zone, { key: "Enter" });
    expect(zone.value).toBe("America/New_York");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Starts"), {
      target: { value: "2027-03-20T19:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          timeZone: "America/New_York",
          startsAt: { civil: "2027-03-20T19:00", timeZone: "America/New_York" },
        }),
      ],
      null,
    );
  });
  it("keeps valid typed aliases when the browser has no zone list", () => {
    const spy = vi.spyOn(Intl, "supportedValuesOf").mockReturnValue([]);
    try {
      const { submit } = show({
        kind: "newTerm",
        suggestedName: "2027 Spring Equinox",
      });
      const zone = screen.getByRole("combobox", {
        name: /Time zone/,
      }) as HTMLInputElement;
      fireEvent.click(screen.getByRole("button", { name: "Open" }));
      fireEvent.click(screen.getByRole("option", { name: "UTC" }));
      expect(zone.value).toBe("UTC");
      fireEvent.change(zone, { target: { value: "US/Eastern" } });
      fireEvent.blur(zone);
      expect(zone.value).toBe("US/Eastern");
      expect(zone.getAttribute("aria-invalid")).toBe("false");
      fireEvent.change(screen.getByLabelText("Starts"), {
        target: { value: "2027-03-20T19:00" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
      expect(submit).toHaveBeenCalledWith(
        [expect.objectContaining({ timeZone: "US/Eastern" })],
        null,
      );
    } finally {
      spy.mockRestore();
    }
  });
  it("leaves an existing installation's name alone", () => {
    show({ kind: "term", id: id(4) });
    expect(
      (screen.getByLabelText(/Installation name/) as HTMLInputElement).value,
    ).toBe("Synthetic installation");
  });
  it("requires confirmation before converting untouched dates into an edited zone", () => {
    const { submit } = show({ kind: "term", id: id(4) });
    fireEvent.change(screen.getByRole("combobox", { name: /Time zone/ }), {
      target: { value: "UTC" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I have checked these dates in the new time zone.",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          kind: "correctTerm",
          timeZone: "UTC",
          startsAt: { civil: "2027-04-09T16:00:00.123", timeZone: "UTC" },
          endsAt: null,
        }),
      ],
      null,
    );
  });
  it("offers only current original enrollments and preserves explicit inheritance", () => {
    const { submit } = show({ kind: "newAppointment", termId: id(4) });
    fireEvent.mouseDown(screen.getByRole("combobox", { name: /Member/ }));
    expect(
      screen.queryByRole("option", { name: "Synthetic former motto" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Fiat Pax" }));
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          kind: "appoint",
          membershipId: id(7),
          office: "stolistes",
          termId: id(4),
          timeZone: "Asia/Jerusalem",
          startsAt: null,
          endsAt: null,
        }),
      ],
      null,
    );
  });
  it("allows explicit bounds without changing a recorded appointment identity", () => {
    const { submit } = show({ kind: "appointment", id: id(5) });
    expect(screen.queryByRole("combobox", { name: /Member/ })).toBeNull();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Use installation end" }),
    );
    fireEvent.change(screen.getByLabelText("Ends"), {
      target: { value: "2027-05-01T19:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
    expect(submit).toHaveBeenCalledWith(
      [
        {
          kind: "correctAppointment",
          id: id(5),
          termId: id(4),
          timeZone: "Asia/Jerusalem",
          startsAt: null,
          endsAt: { civil: "2027-05-01T19:00", timeZone: "Asia/Jerusalem" },
        },
      ],
      null,
    );
  });
  it.each(["voidTerm", "voidAppointment"] as const)(
    "identifies the %s correction and requires its reason and explicit confirmation",
    (kind) => {
      const { submit } = show({
        kind,
        id: kind === "voidTerm" ? id(4) : id(5),
      });
      expect(screen.getByText("Synthetic installation")).toBeTruthy();
      if (kind === "voidAppointment")
        expect(screen.getByText("Fiat Pax")).toBeTruthy();
      fireEvent.change(screen.getByLabelText(/Reason for correction/), {
        target: { value: "Synthetic correction reason" },
      });
      expect(
        (
          screen.getByRole("button", {
            name: "Void mistaken record",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      fireEvent.click(
        screen.getByRole("checkbox", { name: "Confirm this correction" }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Void mistaken record" }),
      );
      expect(submit).toHaveBeenCalledWith(
        [
          {
            kind,
            id: kind === "voidTerm" ? id(4) : id(5),
            reason: "Synthetic correction reason",
          },
        ],
        null,
      );
    },
  );
  it("withdraws future service without pretending that it deletes history", () => {
    const { submit } = show({ kind: "withdrawAppointment", id: id(5) });
    expect(screen.queryByLabelText(/Reason for correction/)).toBeNull();
    expect(
      screen.getByText(
        "This cancels service that has not started. The appointment stays in history.",
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Confirm this correction" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw future appointment" }),
    );
    expect(submit).toHaveBeenCalledWith(
      [{ kind: "withdrawAppointment", id: id(5) }],
      null,
    );
  });
});

it("maps a typed visible office name to its canonical ritual key", () => {
  const { submit } = show({ kind: "newAppointment", termId: id(4) });
  fireEvent.mouseDown(screen.getByRole("combobox", { name: /Member/ }));
  fireEvent.click(screen.getByRole("option", { name: "Fiat Pax" }));
  fireEvent.change(screen.getByRole("combobox", { name: /Office/ }), {
    target: { value: "Hiereus" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save officers" }));
  expect(submit).toHaveBeenCalledWith(
    [expect.objectContaining({ office: "hiereus" })],
    null,
  );
});
