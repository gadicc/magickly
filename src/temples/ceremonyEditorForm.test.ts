// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  ceremonyEditorForm,
  ceremonyEditorFormValues,
  changeCeremonyEditorBinding,
  previewCeremonyEditorFormAdoption,
} from "./ceremonyEditorForm";
import type { CeremonyEditorValues } from "./ceremonyEditorModel";

const entryId = "019b085a-0000-7000-8000-000000000001";
const values = (): CeremonyEditorValues => ({
  contentSha256: "a".repeat(64),
  performanceInstantMs: 0,
  timeZone: "UTC",
  label: null,
  bindings: [
    { role: "candidate", kind: "entered", entryId },
    { role: "stolistes", kind: "entered", entryId },
  ],
  enteredForms: { [entryId]: { title: "Soror", pronouns: null } },
});
describe("ceremony raw editor fields", () => {
  it("keeps exact saved values and replaces all local forms on full reload", () => {
    const form = ceremonyEditorForm(values());
    expect(ceremonyEditorFormValues(form)).toEqual(values());
    form.forms[entryId].customTitle = "local change";
    const replacement = ceremonyEditorForm({
      ...values(),
      label: null,
      bindings: [{ role: "candidate", kind: "fallback" }],
      enteredForms: {},
    });
    expect(replacement.forms).toEqual({});
    expect(replacement.values.label).toBeNull();
  });
  it("refuses incomplete manual grammar without silently dropping the participant", () => {
    const form = ceremonyEditorForm(values());
    form.forms[entryId].pronounsChoice = "custom";
    form.forms[entryId].grammar = {
      ...form.forms[entryId].grammar,
      subject: "she",
    };
    expect(ceremonyEditorFormValues(form)).toBeNull();
  });
  it("never manufactures a missing entry or imports historical wording", () => {
    const form = ceremonyEditorForm(values());
    expect(ceremonyEditorFormValues({ ...form, forms: {} })).toBeNull();
  });
  it("removes wording only after its last draft role stops using it", () => {
    const form = ceremonyEditorForm(values()),
      one = changeCeremonyEditorBinding(form, 0, {
        role: "candidate",
        kind: "fallback",
      });
    expect(one.forms[entryId]).toBeDefined();
    const none = changeCeremonyEditorBinding(one, 1, {
      role: "stolistes",
      kind: "fallback",
    });
    expect(none.forms).toEqual({});
    expect(values().enteredForms[entryId]).toBeDefined();
  });
  it("never applies a role choice by a preview or the wrong index", () => {
    const form = ceremonyEditorForm(values());
    expect(
      changeCeremonyEditorBinding(form, 0, {
        role: "stolistes",
        kind: "fallback",
      }),
    ).toBe(form);
  });
  it("reviews incomplete retained wording without replacing it and can drop an incomplete removed entry", () => {
    const form = ceremonyEditorForm(values());
    form.forms[entryId].pronounsChoice = "custom";
    form.forms[entryId].grammar = {
      ...form.forms[entryId].grammar,
      subject: "incomplete",
    };
    const retained = previewCeremonyEditorFormAdoption(form, {
      kind: "ready",
      contentSha256: "b".repeat(64),
      roles: [
        {
          role: "candidate",
          title: true,
          grammar: true,
          officeBindable: false,
        },
      ],
    })!;
    expect(retained.form.forms[entryId].grammar.subject).toBe("incomplete");
    expect(ceremonyEditorFormValues(retained.form)).toBeNull();
    expect(retained.removedRoles).toEqual(["stolistes"]);
    const removed = previewCeremonyEditorFormAdoption(form, {
      kind: "ready",
      contentSha256: "b".repeat(64),
      roles: [
        { role: "newRole", title: true, grammar: false, officeBindable: true },
      ],
    })!;
    expect(removed.droppedEntryIds).toEqual([entryId]);
    expect(removed.form.forms).toEqual({});
    expect(removed.form.values.bindings).toEqual([
      { role: "newRole", kind: "fallback" },
    ]);
  });
  it("keeps untouched instants exact, resolves edited civil time, and refuses gaps/folds without a choice", () => {
    const form = ceremonyEditorForm(values());
    expect(
      ceremonyEditorFormValues({
        ...form,
        date: { instant: "1970-01-01T00:00:00.001Z" },
      })?.performanceInstantMs,
    ).toBe(1);
    const edited = {
      ...form,
      values: { ...form.values, timeZone: "America/New_York" },
    };
    expect(
      ceremonyEditorFormValues({
        ...edited,
        date: { civil: "2026-03-08T02:30", timeZone: "America/New_York" },
      }),
    ).toBeNull();
    expect(
      ceremonyEditorFormValues({
        ...edited,
        date: { civil: "2026-11-01T01:30", timeZone: "America/New_York" },
      }),
    ).toBeNull();
    expect(
      ceremonyEditorFormValues({
        ...form,
        date: { civil: "1970-01-01T01:00", timeZone: "UTC" },
      })?.performanceInstantMs,
    ).toBe(3600000);
  });
});
