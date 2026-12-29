import { describe, expect, it, vi } from "vitest";
import {
  createEnglishParticipantPronouns,
  parseEnglishParticipantPronouns,
  parseEnglishParticipantTitle,
} from "./ritualParticipantComponents";
import {
  createEnglishParticipantSettings,
  parseEnglishParticipantSettings,
} from "./ritualParticipants";

const grammar = () => ({
  subject: "they",
  object: "them",
  possessiveDeterminer: "their",
  possessivePronoun: "theirs",
  reflexive: "themself",
  verbAgreement: "plural-verb",
});
describe("independent participant-language components", () => {
  it.each(["Frater", "Soror", "Mx.", "Custom title", "אחות"])(
    "accepts explicit title %s without requiring or choosing pronouns",
    (title) => expect(parseEnglishParticipantTitle(title)).toBe(title),
  );
  it.each([
    null,
    undefined,
    {},
    "",
    " Frater",
    "Frater ",
    "x".repeat(257),
    "a\n",
    "a\u202e",
    "a\ud800",
  ])("refuses an invalid explicit title (%#)", (value) =>
    expect(parseEnglishParticipantTitle(value)).toBeNull(),
  );
  it("owns a complete bundle without inventing a title or coupling it to one", () => {
    const input = grammar();
    const parsed = parseEnglishParticipantPronouns(input);
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    input.subject = "changed";
    expect(parsed?.subject).toBe("they");
    expect(Object.keys(parsed!)).not.toContain("title");
    expect(
      parseEnglishParticipantSettings({ ...parsed, title: "Frater" }),
    ).not.toBeNull();
    expect(
      parseEnglishParticipantSettings({ ...parsed, title: "Soror" }),
    ).not.toBeNull();
  });
  it.each([
    "subject",
    "object",
    "possessiveDeterminer",
    "possessivePronoun",
    "reflexive",
    "verbAgreement",
  ] as const)("refuses a partial bundle missing %s", (key) => {
    const partial: Record<string, unknown> = grammar();
    delete partial[key];
    expect(parseEnglishParticipantPronouns(partial)).toBeNull();
  });
  it.each([
    null,
    undefined,
    [],
    "they",
    { ...grammar(), title: "Soror" },
    { ...grammar(), sex: "female" },
    { ...grammar(), verbAgreement: "guess" },
    { ...grammar(), reflexive: "" },
    { ...grammar(), subject: "a\u202e" },
    { ...grammar(), object: "x".repeat(257) },
  ])("refuses malformed or mixed bundle data (%#)", (value) =>
    expect(parseEnglishParticipantPronouns(value)).toBeNull(),
  );
  it("does not invoke a supplied grammar accessor", () => {
    const getter = vi.fn(() => "they");
    const value = Object.defineProperty(grammar(), "subject", {
      get: getter,
      enumerable: true,
    });
    expect(parseEnglishParticipantPronouns(value)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
  it("preserves explicit custom reflexive and agreement independently", () => {
    expect(
      parseEnglishParticipantPronouns({
        ...grammar(),
        reflexive: "themselves",
      }),
    ).toMatchObject({ reflexive: "themselves", verbAgreement: "plural-verb" });
    const { title: _title, ...existing } = createEnglishParticipantSettings({
      title: "Soror",
      preset: "he",
    });
    expect(parseEnglishParticipantPronouns(existing)).toEqual(existing);
    expect(
      parseEnglishParticipantSettings({ ...existing, title: "Soror" }),
    ).toMatchObject({
      title: "Soror",
      subject: "he",
      verbAgreement: "singular-verb",
    });
  });
});

it.each(["he", "she", "they"] as const)(
  "keeps the compiler preset behavior for %s without returning a title",
  (preset) => {
    const { title: _title, ...expected } = createEnglishParticipantSettings({
      title: "Unrelated title",
      preset,
      reflexive: preset === "they" ? "themselves" : undefined,
    });
    const result = createEnglishParticipantPronouns({
      preset,
      reflexive: preset === "they" ? "themselves" : undefined,
    });
    expect(result).toEqual(expected);
    expect(Object.hasOwn(result, "title")).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
  },
);
it("keeps invalid preset/reflexive refusal at the existing compiler boundary", () => {
  expect(() =>
    createEnglishParticipantPronouns({ preset: "unknown" as "he" }),
  ).toThrow();
  expect(() =>
    createEnglishParticipantPronouns({ preset: "he", reflexive: "" }),
  ).toThrow();
});
