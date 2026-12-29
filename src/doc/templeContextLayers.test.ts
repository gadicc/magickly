import { expect, it } from "vitest";
import type { TempleDefaultRole } from "../temples/participantDefaults";
import {
  createEnglishParticipantSettings,
  resolveEnglishParticipant,
} from "./ritualParticipants";
import { templeContextLayer } from "./templeContextLayers";

const fallback = createEnglishParticipantSettings({
  title: "Frater",
  preset: "he",
});
const { title: _title, ...pronouns } = createEnglishParticipantSettings({
  title: "Soror",
  preset: "she",
});
function resolve(
  binding: TempleDefaultRole["binding"],
  needs = { title: true, grammar: true },
) {
  return resolveEnglishParticipant("stolistes", fallback, {
    temple: templeContextLayer([{ role: "stolistes", needs, binding }]),
  }).settings;
}
it("keeps title independent and falls back to the whole document grammar", () => {
  expect(resolve({ kind: "holder", title: "Soror", pronouns: null })).toEqual({
    ...fallback,
    title: "Soror",
  });
});
it("uses a complete grammar without deriving a title", () => {
  expect(resolve({ kind: "holder", title: null, pronouns })).toEqual({
    ...fallback,
    ...pronouns,
  });
});
it.each(["none", "unassigned"] as const)(
  "%s adds no synthetic personal forms",
  (kind) => {
    expect(resolve({ kind })).toEqual(fallback);
  },
);
it("never projects components the schema does not require", () => {
  expect(
    resolve(
      { kind: "holder", title: "Soror", pronouns },
      { title: true, grammar: false },
    ),
  ).toEqual({ ...fallback, title: "Soror" });
});
it("returns a frozen map with no inherited role keys and never mutates the original grammar", () => {
  const layer = templeContextLayer([
    {
      role: "stolistes",
      needs: { title: false, grammar: true },
      binding: { kind: "holder", pronouns },
    },
  ]);
  expect(Object.getPrototypeOf(layer)).toBeNull();
  expect(Object.isFrozen(layer)).toBe(true);
  expect(Object.isFrozen(layer.stolistes)).toBe(true);
  expect(pronouns.subject).toBe("she");
});
