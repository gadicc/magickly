// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { OfficerDateField as Value } from "@/temples/officerForm";
import { OfficerDateField } from "./OfficerDateField";

afterEach(cleanup);
it("uses the chosen repeated occurrence and clears it when the wall time is edited", () => {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState<Value | null>({
      civil: "2026-11-01T01:30",
      timeZone: "America/New_York",
    });
    return (
      <OfficerDateField
        label="Synthetic start"
        value={value}
        timeZone="America/New_York"
        onChange={(next) => {
          changed(next);
          setValue(next);
        }}
        choices={[
          { instant: "2026-11-01T05:30:00.000Z", offsetSeconds: -14400 },
          { instant: "2026-11-01T06:30:00.000Z", offsetSeconds: -18000 },
        ]}
      />
    );
  }
  render(<Host />);
  fireEvent.click(screen.getAllByRole("radio")[1]);
  expect(changed).toHaveBeenLastCalledWith({
    civil: "2026-11-01T01:30",
    timeZone: "America/New_York",
    chosenInstant: "2026-11-01T06:30:00.000Z",
  });
  fireEvent.change(screen.getByLabelText("Synthetic start"), {
    target: { value: "2026-11-01T01:45" },
  });
  expect(changed).toHaveBeenLastCalledWith({
    civil: "2026-11-01T01:45",
    timeZone: "America/New_York",
  });
});
it("keeps an unformattable stored instant exact until the user edits it", () => {
  const changed = vi.fn();
  render(
    <OfficerDateField
      label="Synthetic start"
      value={{ instant: "2020-01-01T00:00:00.123Z" }}
      timeZone="not-a-zone"
      onChange={changed}
    />,
  );
  expect(
    screen.getByText(
      "The stored date is retained. Edit it only to replace it.",
    ),
  ).toBeTruthy();
  expect(changed).not.toHaveBeenCalled();
});
