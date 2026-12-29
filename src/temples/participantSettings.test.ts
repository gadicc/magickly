import { describe, expect, it } from "vitest";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  equalMemberParticipantSettings,
  PARTICIPANT_SETTINGS_MAX_REVISION,
  parseMemberParticipantSettings,
  parseParticipantSettingsScope,
  parseSaveParticipantSettings,
  parseStoredParticipantSettings,
} from "./participantSettings";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const scope = () => ({
  version: 1,
  expectedActorId: id(1),
  templeId: id(2),
  membershipId: id(3),
  locale: "en",
});
const request = () => ({
  ...scope(),
  expectedRevision: 0,
  title: null,
  pronouns: null,
});
const grammar = () => {
  const { title: _title, ...pronouns } = createEnglishParticipantSettings({
    title: "Soror",
    preset: "he",
  });
  return pronouns;
};

describe("personal participant settings boundary (no database)", () => {
  it.each([
    { title: null, pronouns: null },
    { title: "Soror", pronouns: null },
    { title: null, pronouns: grammar() },
    { title: "Soror", pronouns: grammar() },
  ])("keeps independent choices %j", (value) => {
    expect(parseMemberParticipantSettings(value)).toEqual(value);
  });
  it("owns/freeze-copies a full request without mutating it", () => {
    const input = { ...request(), title: "Frater", pronouns: grammar() },
      before = JSON.stringify(input);
    const parsed = parseSaveParticipantSettings(input);
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    expect(parsed?.pronouns).not.toBe(input.pronouns);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed?.pronouns)).toBe(true);
    expect(JSON.stringify(input)).toBe(before);
  });
  it.each([null, undefined, [], new Date(), "request", 1])(
    "rejects non-record %j",
    (value) => {
      expect(parseSaveParticipantSettings(value)).toBeNull();
      expect(parseParticipantSettingsScope(value)).toBeNull();
    },
  );
  it.each([
    { version: 2 },
    { locale: "he" },
    { locale: "en-US" },
    { templeId: "old-temple" },
    { templeId: id(2).toUpperCase() },
    { membershipId: id(3).replace("7000", "4000") },
    { expectedActorId: null },
    { expectedRevision: -1 },
    { expectedRevision: 0.5 },
    { expectedRevision: NaN },
    { expectedRevision: "0" },
    { expectedRevision: PARTICIPANT_SETTINGS_MAX_REVISION + 1 },
    { title: " Frater" },
    { title: "" },
    { title: undefined },
    { pronouns: undefined },
    { pronouns: { subject: "he" } },
    { pronouns: { ...grammar(), title: "Soror" } },
  ])("rejects invalid change %j", (change) => {
    expect(
      parseSaveParticipantSettings({ ...request(), ...change }),
    ).toBeNull();
  });
  it.each([
    "sex",
    "userId",
    "admin",
    "updatedAt",
    "nowMs",
    "operationId",
    "settings",
  ])("refuses extra field %s", (key) => {
    expect(
      parseSaveParticipantSettings({ ...request(), [key]: "unexpected" }),
    ).toBeNull();
    expect(
      parseParticipantSettingsScope({ ...scope(), [key]: "unexpected" }),
    ).toBeNull();
  });
  it.each(Object.keys(request()))("requires field %s", (key) => {
    const input: Record<string, unknown> = request();
    delete input[key];
    expect(parseSaveParticipantSettings(input)).toBeNull();
  });
  it("rejects getters without invoking them, symbols and nonenumerable data", () => {
    let reads = 0;
    const input = { ...request() };
    Object.defineProperty(input, "title", {
      enumerable: true,
      get: () => {
        reads++;
        return "Soror";
      },
    });
    expect(parseSaveParticipantSettings(input)).toBeNull();
    expect(reads).toBe(0);
    expect(
      parseSaveParticipantSettings({ ...request(), [Symbol("extra")]: true }),
    ).toBeNull();
    const hidden = { ...request() };
    Object.defineProperty(hidden, "title", { enumerable: false, value: null });
    expect(parseSaveParticipantSettings(hidden)).toBeNull();
  });
  it("compares parsed grammar independent of key order and distinguishes absence", () => {
    const a = { title: "Soror", pronouns: grammar() };
    const b = parseMemberParticipantSettings({
      title: "Soror",
      pronouns: Object.fromEntries(Object.entries(grammar()).reverse()),
    });
    expect(b && equalMemberParticipantSettings(a, b)).toBe(true);
    expect(equalMemberParticipantSettings(a, { ...a, pronouns: null })).toBe(
      false,
    );
    expect(equalMemberParticipantSettings(a, { ...a, title: "Frater" })).toBe(
      false,
    );
    for (const key of [
      "subject",
      "object",
      "possessiveDeterminer",
      "possessivePronoun",
      "reflexive",
    ] as const) {
      expect(
        equalMemberParticipantSettings(a, {
          ...a,
          pronouns: { ...a.pronouns, [key]: "other" },
        }),
      ).toBe(false);
    }
    expect(
      equalMemberParticipantSettings(a, {
        ...a,
        pronouns: { ...a.pronouns, verbAgreement: "plural-verb" },
      }),
    ).toBe(false);
  });
  it("uses a separate narrow read scope", () => {
    expect(parseParticipantSettingsScope(scope())).toEqual(scope());
    expect(parseParticipantSettingsScope(request())).toBeNull();
    expect(parseSaveParticipantSettings(scope())).toBeNull();
  });
});

it("validates present stored rows independently from SQL locking", () => {
  const row = {
    schemaVersion: 1,
    revision: 3,
    title: null,
    pronouns: grammar(),
  };
  const parsed = parseStoredParticipantSettings(row);
  expect(parsed).toEqual({ revision: 3, title: null, pronouns: grammar() });
  expect(Object.isFrozen(parsed)).toBe(true);
  expect(parsed?.pronouns).not.toBe(row.pronouns);
  for (const change of [
    { schemaVersion: 2 },
    { revision: 0 },
    { revision: 1.5 },
    { revision: "1" },
    { revision: PARTICIPANT_SETTINGS_MAX_REVISION + 1 },
    { title: " bad " },
    { pronouns: { subject: "he" } },
  ])
    expect(parseStoredParticipantSettings({ ...row, ...change })).toBeNull();
  expect(parseStoredParticipantSettings(undefined)).toBeNull();
  expect(
    parseStoredParticipantSettings({ ...row, updatedAt: new Date() }),
  ).toBeNull();
});
