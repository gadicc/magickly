import { describe, expect, it } from "vitest";
import { createEnglishParticipantPronouns } from "../doc/ritualParticipantComponents";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  chooseParticipantPronouns,
  equalParticipantSettingsForms,
  participantSettingsForm,
  participantSettingsFromForm,
} from "./participantSettingsForm";

describe("independent participant settings form (pure)", () => {
  it("starts entirely unset and roundtrips without implied title or grammar", () => {
    expect(
      participantSettingsFromForm(
        participantSettingsForm({ title: null, pronouns: null }),
      ),
    ).toEqual({ title: null, pronouns: null });
  });
  it.each(["Frater", "Soror", "Mx", "אחות"])(
    "roundtrips literal title %s independently",
    (title) => {
      const value = { title, pronouns: null };
      expect(
        participantSettingsFromForm(participantSettingsForm(value)),
      ).toEqual(value);
    },
  );
  it.each(["he", "she", "they"] as const)(
    "populates only %s grammar and owns it",
    (preset) => {
      const initial = participantSettingsForm({
        title: "Soror",
        pronouns: null,
      });
      const selected = chooseParticipantPronouns(initial, preset);
      expect(selected.titleChoice).toBe("Soror");
      expect(initial.pronounsChoice).toBe("unset");
      expect(participantSettingsFromForm(selected)).toEqual({
        title: "Soror",
        pronouns: createEnglishParticipantPronouns({ preset }),
      });
      expect(
        Object.keys(createEnglishParticipantPronouns({ preset })),
      ).not.toContain("title");
    },
  );
  it("preserves explicit custom reflexive and agreement", () => {
    const pronouns = createEnglishParticipantPronouns({
      preset: "they",
      reflexive: "themselves",
    });
    const form = participantSettingsForm({ title: null, pronouns });
    expect(form.pronounsChoice).toBe("custom");
    expect(form.grammar).not.toBe(pronouns);
    expect(participantSettingsFromForm(form)).toEqual({
      title: null,
      pronouns,
    });
    expect(chooseParticipantPronouns(form, "unset").grammar.reflexive).toBe(
      "themselves",
    );
    expect(
      participantSettingsFromForm(chooseParticipantPronouns(form, "unset")),
    ).toEqual({ title: null, pronouns: null });
  });
  it("rejects incomplete custom data and preserves dirty invalid drafts", () => {
    const initial = participantSettingsForm({ title: null, pronouns: null });
    const invalid = { ...initial, pronounsChoice: "custom" as const };
    expect(participantSettingsFromForm(invalid)).toBeNull();
    expect(equalParticipantSettingsForms(initial, invalid)).toBe(false);
    expect(
      participantSettingsFromForm({
        ...initial,
        titleChoice: "custom",
        customTitle: " bad ",
      }),
    ).toBeNull();
  });
  it("keeps the existing complete-document preset contract unchanged", () => {
    for (const preset of ["he", "she", "they"] as const) {
      const { title: _title, ...existing } = createEnglishParticipantSettings({
        title: "Soror",
        preset,
      });
      expect(createEnglishParticipantPronouns({ preset })).toEqual(existing);
    }
    expect(() =>
      createEnglishParticipantPronouns({ preset: "bad" as "he" }),
    ).toThrow("Unknown pronoun preset");
    expect(() =>
      createEnglishParticipantPronouns({ preset: "he", reflexive: "" }),
    ).toThrow("Invalid participant settings");
  });
});

it.each(["he", "she", "they"] as const)(
  "shows a stored exact %s preset without inferring from a title",
  (preset) => {
    const form = participantSettingsForm({
      title: "Soror",
      pronouns: createEnglishParticipantPronouns({ preset }),
    });
    expect(form.pronounsChoice).toBe(preset);
    expect(form.titleChoice).toBe("Soror");
  },
);
it("does not mark hidden or label-only grammar changes dirty when their submitted state is equal", () => {
  const initial = participantSettingsForm({ title: null, pronouns: null });
  expect(
    equalParticipantSettingsForms(
      initial,
      chooseParticipantPronouns(
        chooseParticipantPronouns(initial, "he"),
        "unset",
      ),
    ),
  ).toBe(true);
  const preset = chooseParticipantPronouns(initial, "he");
  expect(
    equalParticipantSettingsForms(preset, {
      ...preset,
      pronounsChoice: "custom",
    }),
  ).toBe(true);
});
