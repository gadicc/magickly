// @vitest-environment node
import { readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { describe, expect, it } from "vitest";

const catalog = await formatter({ lineNumbers: false }).parse(
  readFileSync(
    new URL("../../locales/he/messages.po", import.meta.url),
    "utf8",
  ),
  { locale: "he", sourceLocale: "en", filename: "src/locales/he/messages.po" },
);
const translated = (message: string) => catalog[message]?.translation ?? "";
describe("ceremony Hebrew state meanings", () => {
  it("does not describe uncertain local changes or attempts as confirmed server saves", () => {
    const save = translated(
        "Saving could not be confirmed. Your changes are kept here and editing is paused. An earlier attempt may already have saved. Retry it, or load the current draft and discard your local attempt.",
      ),
      publish = translated(
        "Publication could not be confirmed. The same publication attempt is kept here and editing is paused. An earlier attempt may already have published, even if a later retry reports that the ritual changed. Retry it, or load the current draft and discard your local attempt.",
      );
    expect(save).toContain("נותרים כאן");
    expect(save).not.toContain("נשמרים כאן");
    expect(publish).toContain("נותר כאן");
    expect(publish).not.toContain("נשמר כאן");
    expect(translated("Ceremony draft saved.")).toContain("נשמרה");
  });
  it("keeps local adoption terminology distinct from Save, including every retained target kind", () => {
    for (const message of [
      "Keep reviewed choices and adopt current content",
      "Retain selected original membership",
      "Retain selected office",
      "Retain entered wording",
    ]) {
      expect(translated(message).startsWith("השארת")).toBe(true);
      expect(translated(message).startsWith("שמירת")).toBe(false);
    }
    expect(translated("Save ceremony draft").startsWith("שמירת")).toBe(true);
  });
  it("points admins to the same temple-wide copy choice members see", () => {
    const explanation = translated(
      "To share a saved title and pronouns, the member can select “Allow ceremony copies” in Participant settings. This covers all ceremonies in this temple. Each published version uses the ritual’s wording for anything missing or unshared.",
    );
    expect(explanation).toContain(translated("Allow ceremony copies"));
    expect(explanation).toContain("כל אירועי הטקס במקדש זה");
  });
  it("distinguishes a temple office from a ritual role in the chooser and review", () => {
    for (const message of [
      "Office at the performance time",
      "Retain selected office",
      "Office key",
      "When you publish, the saved performance time determines who holds the office. If the office is vacant, the ritual’s wording applies.",
    ])
      expect(translated(message)).toContain("משרה");
    expect(translated("Role {position} of {count}")).toContain("תפקיד");
    expect(translated("Previous role {position} of {count}")).toContain(
      "הקודמת",
    );
  });
  it("keeps office-default application local and distinct from saved appointments and persistence", () => {
    expect(translated("Apply reviewed office choices").startsWith("החלת")).toBe(
      true,
    );
    expect(
      translated(
        "Office choices updated here. Save the ceremony draft to store them.",
      ),
    ).toContain("עודכנו כאן");
    expect(
      translated(
        "Office choices updated here. Save the ceremony draft to store them.",
      ),
    ).not.toContain("נשמרו כאן");
    expect(
      translated("Keep this choice: no office default").startsWith("השארת"),
    ).toBe(true);
    expect(translated("Current role choice")).toContain("תפקיד");
    expect(translated("Review office defaults")).toContain("משרות");
    expect(translated("Review temple office mapping")).toContain(
      "מיפוי התפקידים למשרות",
    );
  });
});
