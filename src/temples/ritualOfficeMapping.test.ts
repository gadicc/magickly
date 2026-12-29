import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import {
  OFFICE_MAPPING_APPLICABILITY_DOMAIN,
  serializeRitualOfficeMappingApplicability,
} from "../doc/ritualOfficeMappingApplicability";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  equalRitualOfficeMappingState,
  NON_BINDABLE_RITUAL_ROLES,
  parseRitualOfficeOverrides,
  parseStoredRitualOfficeMapping,
  RITUAL_OFFICE_MAPPING_MAX_BYTES,
  resolveRitualOfficeMapping,
} from "./ritualOfficeMapping";
import { parseSaveRitualOfficeMapping } from "./ritualOfficeMappingCommands";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
function schema(roles: string[] = ["stolistes", "customSpeaker", "candidate"]) {
  return readRitualParticipantBindingSchema(
    JSON.stringify({
      version: 2,
      locale: "en",
      participantFallbacks: Object.fromEntries(
        roles.map((role) => [
          role,
          createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
        ]),
      ),
      children: roles.map((role) => ({
        type: "person",
        referenceId: createRitualNodeId(),
        role,
        form: "title",
      })),
    }),
  )!;
}
const sha = (value: ReturnType<typeof schema>) =>
  createHash("sha256")
    .update(
      OFFICE_MAPPING_APPLICABILITY_DOMAIN +
        serializeRitualOfficeMappingApplicability(value),
      "utf8",
    )
    .digest("hex");
const row = (overrides: unknown = {}, bindingSchemaSha256: unknown = null) => ({
  schemaVersion: 1,
  revision: 1,
  bindingSchemaSha256,
  overrides,
});
const request = () => ({
  version: 1,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  locale: "en",
  expectedContentSha256: "a".repeat(64),
  expectedRevision: 0,
  bindingSchemaSha256: "b".repeat(64),
  overrides: { stolistes: null },
});

describe("canonical owned office mapping state", () => {
  it("sorts and owns only deliberate deviations, including explicit suppression", () => {
    const input = { stolistes: null, customSpeaker: "sentinel" };
    const parsed = parseRitualOfficeOverrides(input)!;
    expect(parsed).toEqual(input);
    expect(Object.keys(parsed)).toEqual(["customSpeaker", "stolistes"]);
    expect(Object.isFrozen(parsed)).toBe(true);
    input.stolistes = null;
    input.customSpeaker = "hierophant";
    expect(parsed.customSpeaker).toBe("sentinel");
  });
  it.each([
    { stolistes: "stolistes" },
    { customSpeaker: null },
    { hiero: "sentinel" },
    { customSpeaker: "hiero" },
    { customSpeaker: "aspirant" },
    { customSpeaker: "candidate" },
    { customSpeaker: "member" },
    { customSpeaker: "all" },
    { candidate: "sentinel" },
    { aspirant: "sentinel" },
    { member: "sentinel" },
    { all: "sentinel" },
    { customSpeaker: undefined },
    { customSpeaker: true },
    { customSpeaker: {} },
    { "invalid-role": "sentinel" },
  ])("rejects redundant, reserved or malformed overrides %j", (input) =>
    expect(parseRitualOfficeOverrides(input)).toBeNull(),
  );
  it("accepts deliberate individual custom roles despite plural-looking names", () =>
    expect(
      parseRitualOfficeOverrides({
        officers: "sentinel",
        chiefs: "customOffice",
      }),
    ).toEqual({ chiefs: "customOffice", officers: "sentinel" }));
  it("accepts a safe constructor-named custom role as own data rather than a prototype", () => {
    const parsed = parseRitualOfficeOverrides(
      JSON.parse('{"constructor":"sentinel"}'),
    );
    expect(parsed).not.toBeNull();
    expect(Object.hasOwn(parsed!, "constructor")).toBe(true);
    expect(parsed!.constructor).toBe("sentinel");
    expect(
      parseRitualOfficeOverrides(JSON.parse('{"__proto__":"sentinel"}')),
    ).toBeNull();
  });
  it("accepts64 entries without the fixed-envelope parser's16-key limit", () => {
    const entries = Object.fromEntries(
      Array.from({ length: 64 }, (_, i) => [`custom${i}`, "sentinel"]),
    );
    expect(Object.keys(parseRitualOfficeOverrides(entries)!)).toHaveLength(64);
    expect(
      parseRitualOfficeOverrides({ ...entries, extra: "sentinel" }),
    ).toBeNull();
  });
  it("enforces its exact canonical byte bound", () => {
    const overhead = JSON.stringify({ r: "stolistes" }).length - 1,
      key = "r".repeat(RITUAL_OFFICE_MAPPING_MAX_BYTES - overhead);
    expect(
      new TextEncoder().encode(JSON.stringify({ [key]: "stolistes" })),
    ).toHaveLength(RITUAL_OFFICE_MAPPING_MAX_BYTES);
    expect(parseRitualOfficeOverrides({ [key]: "stolistes" })).not.toBeNull();
    expect(parseRitualOfficeOverrides({ [key + "r"]: "stolistes" })).toBeNull();
  });
  it("refuses accessors, hidden fields, symbols and inherited dictionaries without calling getters", () => {
    let called = false;
    const getter = {
      get customSpeaker() {
        called = true;
        throw Error("Do not execute");
      },
    };
    expect(parseRitualOfficeOverrides(getter)).toBeNull();
    expect(called).toBe(false);
    const hidden = {};
    Object.defineProperty(hidden, "customSpeaker", { value: "sentinel" });
    for (const value of [
      hidden,
      { [Symbol()]: "sentinel" },
      Object.create({ customSpeaker: "sentinel" }),
      [],
    ])
      expect(parseRitualOfficeOverrides(value)).toBeNull();
    expect(
      parseRitualOfficeOverrides(
        Object.assign(Object.create(null), { customSpeaker: "sentinel" }),
      ),
    ).toEqual({ customSpeaker: "sentinel" });
  });
  it("structurally distinguishes reset-empty from a schema-bound nonempty row", () => {
    expect(parseStoredRitualOfficeMapping(row())).toEqual(row());
    expect(parseStoredRitualOfficeMapping(row({}, "a".repeat(64)))).toBeNull();
    expect(
      parseStoredRitualOfficeMapping(row({ stolistes: null }, null)),
    ).toBeNull();
    const parsed = parseStoredRitualOfficeMapping(
      row({ stolistes: null }, "a".repeat(64)),
    )!;
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.overrides)).toBe(true);
  });
  it.each([
    { schemaVersion: 2 },
    { revision: 0 },
    { revision: -1 },
    { revision: 1.5 },
    { revision: 2147483648 },
    { revision: "1" },
    { extra: true },
    { bindingSchemaSha256: "A".repeat(64) },
  ])("refuses malformed/future stored state %j", (change) =>
    expect(
      parseStoredRitualOfficeMapping({
        ...row({ stolistes: null }, "a".repeat(64)),
        ...change,
      }),
    ).toBeNull(),
  );
  it("treats revalidation as a state change and canonical reset as equal to absence", () => {
    const current = parseStoredRitualOfficeMapping(
      row({ stolistes: null }, "a".repeat(64)),
    )!;
    const overrides = parseRitualOfficeOverrides({ stolistes: null })!;
    expect(
      equalRitualOfficeMappingState(current, overrides, "a".repeat(64)),
    ).toBe(true);
    expect(
      equalRitualOfficeMappingState(current, overrides, "b".repeat(64)),
    ).toBe(false);
    expect(
      equalRitualOfficeMappingState(
        null,
        parseRitualOfficeOverrides({})!,
        "b".repeat(64),
      ),
    ).toBe(true);
    expect(
      equalRitualOfficeMappingState(
        parseStoredRitualOfficeMapping(row()),
        {},
        "b".repeat(64),
      ),
    ).toBe(true);
  });
});

describe("office mapping complete-state command", () => {
  it("owns and freezes canonical scope and a full parsed dictionary", () => {
    const input = request(),
      parsed = parseSaveRitualOfficeMapping(input)!;
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    expect(parsed.overrides).not.toBe(input.overrides);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.overrides)).toBe(true);
  });
  it("requires a current request schema identity even for reset", () => {
    expect(
      parseSaveRitualOfficeMapping({ ...request(), overrides: {} }),
    ).not.toBeNull();
    expect(
      parseSaveRitualOfficeMapping({
        ...request(),
        overrides: {},
        bindingSchemaSha256: null,
      }),
    ).toBeNull();
  });
  it.each([
    { expectedRevision: -1 },
    { expectedRevision: 0.5 },
    { expectedRevision: 2147483648 },
    { locale: "he" },
    { templeId: "legacy" },
    { expectedActorId: id(1).toUpperCase() },
    { bindingSchemaSha256: "A".repeat(64) },
    { operationId: id(4) },
    { userId: id(4) },
    { nowMs: 0 },
    { overrides: { stolistes: "stolistes" } },
  ])("refuses unsupported or caller-claimed fields %j", (change) =>
    expect(
      parseSaveRitualOfficeMapping({ ...request(), ...change }),
    ).toBeNull(),
  );
});

describe("single role-office resolution", () => {
  it("makes absence and reset-empty exactly the same canonical mapping", () => {
    const s = schema(),
      a = resolveRitualOfficeMapping(s, sha(s), null),
      b = resolveRitualOfficeMapping(
        s,
        sha(s),
        parseStoredRitualOfficeMapping({ ...row(), revision: 7 }),
      );
    expect(a).toEqual(b);
    expect(a).toMatchObject({ ok: true, mapping: "canonical-office-v1" });
    if (a.ok)
      expect([...a.offices]).toEqual([
        ["candidate", null],
        ["customSpeaker", null],
        ["stolistes", "stolistes"],
      ]);
  });
  it("applies explicit null before default identity and deliberate custom office before no binding", () => {
    const s = schema(),
      mapping = parseStoredRitualOfficeMapping(
        row({ stolistes: null, customSpeaker: "customOffice" }, sha(s)),
      );
    const result = resolveRitualOfficeMapping(s, sha(s), mapping);
    expect(result).toMatchObject({ ok: true, mapping: "configured-office-v1" });
    if (result.ok)
      expect([...result.offices]).toEqual([
        ["candidate", null],
        ["customSpeaker", "customOffice"],
        ["stolistes", null],
      ]);
  });
  it("reports changed role sets as stale before checking removed old keys", () => {
    const old = schema(["oldSpeaker"]),
      current = schema(["newSpeaker"]),
      mapping = parseStoredRitualOfficeMapping(
        row({ oldSpeaker: "sentinel" }, sha(old)),
      );
    expect(resolveRitualOfficeMapping(current, sha(current), mapping)).toEqual({
      ok: false,
      code: "MAPPING_STALE",
    });
  });
  it("refuses out-of-schema keys carrying a forged current hash as corruption", () => {
    const s = schema(),
      mapping = parseStoredRitualOfficeMapping(
        row({ otherSpeaker: "sentinel" }, sha(s)),
      );
    expect(resolveRitualOfficeMapping(s, sha(s), mapping)).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
  });
  it("refuses a structural or deserialized imitation of parsed stored state", () => {
    const s = schema(),
      mapping = parseStoredRitualOfficeMapping(
        row({ stolistes: null }, sha(s)),
      )!;
    expect(resolveRitualOfficeMapping(s, sha(s), { ...mapping })).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
    expect(() => resolveRitualOfficeMapping({ ...s }, sha(s), mapping)).toThrow(
      TypeError,
    );
  });
  it("returns a fresh internal map without retaining caller dictionaries", () => {
    const s = schema(),
      input = { customSpeaker: "sentinel" };
    const mapping = parseStoredRitualOfficeMapping(row(input, sha(s)))!;
    input.customSpeaker = "hierophant";
    const result = resolveRitualOfficeMapping(s, sha(s), mapping);
    if (!result.ok) throw Error(result.code);
    expect(result.offices.get("customSpeaker")).toBe("sentinel");
    expect(result.offices.size).toBe(s.roles.length);
    expect(Object.isFrozen(NON_BINDABLE_RITUAL_ROLES)).toBe(true);
  });
});
