// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CeremonyEditorForm,
  ceremonyEditorForm,
} from "@/temples/ceremonyEditorForm";
import type { CeremonyMemberChoice } from "@/temples/ceremonyMemberChoices";
import { CeremonyRoleFields } from "./CeremonyRoleFields";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const form = () =>
  ceremonyEditorForm({
    contentSha256: "a".repeat(64),
    performanceInstantMs: 0,
    timeZone: "UTC",
    label: null,
    bindings: [
      { role: "candidate", kind: "fallback" },
      { role: "stolistes", kind: "fallback" },
    ],
    enteredForms: {},
  });
const member: CeremonyMemberChoice = {
  membershipId: id(7),
  displayName: "Synthetic stale name",
  sortKey: "Synthetic stale name",
  nameTruncated: false,
  motto: null,
  mottoTruncated: false,
};
afterEach(cleanup);
describe("bounded explicit ceremony role fields", () => {
  it("never renders complete very-long role identities in DOM labels or attributes", () => {
    const role = "a" + "x".repeat(2_000_000) + "Z",
      value = form();
    render(
      <CeremonyRoleFields
        form={{
          ...value,
          values: { ...value.values, bindings: [{ role, kind: "fallback" }] },
        }}
        disabled={false}
        members={[]}
        selected={[]}
        onChange={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Role 1 of 1", { exact: false }).textContent?.length,
    ).toBeLessThan(180);
    expect(document.body.innerHTML.includes(role)).toBe(false);
    expect(
      screen.getByText("Role 1 of 1", { exact: false }).textContent,
    ).toContain("Z");
  });
  it.each([null, []] as const)(
    "never lets a stale page label override a missing or unknown selected enrollment: %s",
    (selected) => {
      const value = form();
      render(
        <CeremonyRoleFields
          form={{
            ...value,
            values: {
              ...value.values,
              bindings: [
                {
                  role: "stolistes",
                  kind: "member",
                  membershipId: member.membershipId,
                },
              ],
            },
          }}
          disabled={false}
          members={[member]}
          selected={selected}
          onChange={vi.fn()}
        />,
      );
      expect(document.body.textContent?.includes(member.displayName)).toBe(
        false,
      );
      expect(
        screen.getByRole("combobox", { name: "Temple member" }).textContent,
      ).toContain(
        selected === null ? "Member status unknown" : "Member unavailable",
      );
    },
  );
  it("creates fresh empty wording only on explicit source choice and can deliberately share an existing draft entry", () => {
    const updates = vi.fn<(form: CeremonyEditorForm) => void>();
    function Harness() {
      const [value, set] = useState(form);
      return (
        <CeremonyRoleFields
          form={value}
          disabled={false}
          members={[]}
          selected={[]}
          onChange={(next) => {
            updates(next);
            set(next);
          }}
        />
      );
    }
    render(<Harness />);
    fireEvent.mouseDown(
      screen.getAllByRole("combobox", { name: "Participant source" })[0],
    );
    fireEvent.click(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Wording for this ceremony",
      }),
    );
    expect(updates).toHaveBeenCalledTimes(1);
    let latest = updates.mock.calls.at(-1)![0],
      first = Object.keys(latest.forms)[0];
    expect(latest.forms[first]).toMatchObject({
      titleChoice: "unset",
      pronounsChoice: "unset",
    });
    fireEvent.mouseDown(
      screen.getAllByRole("combobox", { name: "Participant source" })[1],
    );
    fireEvent.click(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Wording for this ceremony",
      }),
    );
    latest = updates.mock.calls.at(-1)![0];
    expect(Object.keys(latest.forms)).toHaveLength(2);
    fireEvent.mouseDown(
      screen.getAllByRole("combobox", { name: "Wording entry" })[1],
    );
    fireEvent.click(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Wording entry 1",
      }),
    );
    latest = updates.mock.calls.at(-1)![0];
    expect(Object.keys(latest.forms)).toEqual([first]);
    expect(
      latest.values.bindings.map((b) =>
        b.kind === "entered" ? b.entryId : null,
      ),
    ).toEqual([first, first]);
  });
});
