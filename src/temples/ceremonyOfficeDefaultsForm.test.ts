// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  ceremonyEditorForm,
  replaceCeremonyEditorBindings,
} from "./ceremonyEditorForm";
import { previewCeremonyOfficeDefaults } from "./ceremonyOfficeDefaultsForm";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const form = () =>
  ceremonyEditorForm({
    contentSha256: "a".repeat(64),
    performanceInstantMs: 0,
    timeZone: "UTC",
    label: "Synthetic meeting",
    bindings: [
      { role: "candidate", kind: "entered", entryId: id(5) },
      { role: "customSpeaker", kind: "entered", entryId: id(6) },
      { role: "stolistes", kind: "entered", entryId: id(5) },
    ],
    enteredForms: {
      [id(5)]: { title: "Soror", pronouns: null },
      [id(6)]: { title: "Frater", pronouns: null },
    },
  });
const roles = [
  { role: "candidate", office: null },
  { role: "customSpeaker", office: "sentinel" },
  { role: "stolistes", office: "stolistes" },
];
describe("local mapped-only office defaults", () => {
  it("preserves candidate/shared raw wording and metadata, dropping only the last removed draft entry", () => {
    const original = form();
    original.forms[id(5)].pronounsChoice = "custom";
    original.forms[id(5)].grammar = {
      ...original.forms[id(5)].grammar,
      subject: "incomplete",
    };
    const date = { civil: "2026-11-01T01:30", timeZone: "America/New_York" };
    const edited = { ...original, date };
    const result = previewCeremonyOfficeDefaults(edited, roles);
    expect(result?.changedRoles).toEqual(["customSpeaker", "stolistes"]);
    expect(result?.droppedEntryIds).toEqual([id(6)]);
    expect(result?.form.values.bindings).toEqual([
      original.values.bindings[0],
      { role: "customSpeaker", kind: "office", office: "sentinel" },
      { role: "stolistes", kind: "office", office: "stolistes" },
    ]);
    expect(result?.form.forms[id(5)]).toBe(original.forms[id(5)]);
    expect(result?.form.forms[id(5)].grammar.subject).toBe("incomplete");
    expect(result?.form.date).toBe(date);
    expect(result?.form.values.label).toBe(original.values.label);
    expect(result?.form.values.contentSha256).toBe(
      original.values.contentSha256,
    );
    expect(Object.keys(original.forms)).toEqual([id(5), id(6)]);
    expect(original.values.bindings[1].kind).toBe("entered");
  });
  it("does not assign a replacement form on a no-op, including an already dirty raw form", () => {
    const original = form();
    original.forms[id(5)].titleChoice = "custom";
    original.forms[id(5)].customTitle = "unsaved local";
    const result = previewCeremonyOfficeDefaults(
      original,
      roles.map(({ role }) => ({ role, office: null })),
    );
    expect(result?.form).toBe(original);
    expect(result?.changedRoles).toEqual([]);
    expect(result?.droppedEntryIds).toEqual([]);
    const matching = {
      ...original,
      values: {
        ...original.values,
        bindings: original.values.bindings.map((b) =>
          b.role === "stolistes"
            ? { role: b.role, kind: "office" as const, office: "stolistes" }
            : b,
        ),
      },
    };
    expect(
      previewCeremonyOfficeDefaults(matching, [
        { role: "candidate", office: null },
        { role: "customSpeaker", office: null },
        { role: "stolistes", office: "stolistes" },
      ])?.form,
    ).toBe(matching);
  });
  it("preserves an incomplete unmapped member or empty office without changing its source", () => {
    const original = form();
    const raw = {
      ...original,
      values: {
        ...original.values,
        bindings: [
          { role: "candidate", kind: "member" as const, membershipId: "" },
          { role: "customSpeaker", kind: "office" as const, office: "" },
          original.values.bindings[2],
        ],
      },
    };
    const result = previewCeremonyOfficeDefaults(raw, [
      { role: "candidate", office: null },
      { role: "customSpeaker", office: null },
      { role: "stolistes", office: "stolistes" },
    ]);
    expect(result?.form.values.bindings.slice(0, 2)).toEqual(
      raw.values.bindings.slice(0, 2),
    );
  });
  it("refuses mismatched role sets/order and invalid office eligibility", () => {
    expect(previewCeremonyOfficeDefaults(form(), roles.slice(1))).toBeNull();
    expect(
      previewCeremonyOfficeDefaults(form(), [roles[1], roles[0], roles[2]]),
    ).toBeNull();
    expect(
      previewCeremonyOfficeDefaults(form(), [
        { role: "candidate", office: "sentinel" },
        ...roles.slice(1),
      ]),
    ).toBeNull();
    expect(
      previewCeremonyOfficeDefaults(form(), [
        roles[0],
        { role: "customSpeaker", office: "invalid key" },
        roles[2],
      ]),
    ).toBeNull();
  });
  it("bulk local edits compare fields independently of property order and reject changed role identities", () => {
    const original = form(),
      same = original.values.bindings.map((b) =>
        b.kind === "entered"
          ? { entryId: b.entryId, kind: b.kind, role: b.role }
          : b,
      );
    expect(replaceCeremonyEditorBindings(original, same)).toBe(original);
    expect(replaceCeremonyEditorBindings(original, same.slice(1))).toBe(
      original,
    );
  });
});
