// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import type { TempleDefaultRole } from "../temples/participantDefaults";
import {
  templeContextProjectionMaxBytes as maxBytes,
  parseTempleContextProjection as parse,
  parseTempleContextRequest,
  serializeTempleContextProjection as serialize,
} from "./templeContextContract";

function schemaFor(
  roles: readonly { role: string; title: boolean; grammar: boolean }[],
) {
  const bytes = JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      roles.map(({ role }) => [
        role,
        createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
      ]),
    ),
    children: roles.flatMap(({ role, title, grammar }) => [
      ...(title
        ? [
            {
              type: "person",
              referenceId: createRitualNodeId(),
              role,
              form: "title",
            },
          ]
        : []),
      ...(grammar
        ? [
            {
              type: "person",
              referenceId: createRitualNodeId(),
              role,
              form: "subject",
            },
          ]
        : []),
    ]),
  });
  const schema = readRitualParticipantBindingSchema(bytes);
  if (!schema) throw Error("Invalid synthetic profile");
  return schema;
}
const grammar = () => {
  const { title: _title, ...value } = createEnglishParticipantSettings({
    title: "Soror",
    preset: "they",
  });
  return value;
};
const schema = schemaFor([
  { role: "candidate", title: true, grammar: false },
  { role: "customSpeaker", title: false, grammar: true },
  { role: "stolistes", title: true, grammar: true },
]);
type MutableRole = {
  -readonly [P in keyof TempleDefaultRole]: TempleDefaultRole[P];
};
function roles(): MutableRole[] {
  return [
    {
      role: "candidate",
      needs: { title: true, grammar: false },
      binding: { kind: "none" },
    },
    {
      role: "customSpeaker",
      needs: { title: false, grammar: true },
      binding: { kind: "holder", pronouns: grammar() },
    },
    {
      role: "stolistes",
      needs: { title: true, grammar: true },
      binding: { kind: "holder", title: "Soror", pronouns: null },
    },
  ];
}
describe("minimal standalone temple context projection", () => {
  it("round-trips required-only components and owns every nested object", () => {
    const input = roles(),
      json = serialize(input, schema),
      parsed = parse(json, schema)!;
    expect(parsed).toEqual({ version: 1, roles: input });
    expect(Object.isFrozen(parsed.roles[1].binding)).toBe(true);
    expect(Object.isFrozen(parsed.roles[1].needs)).toBe(true);
    expect(parsed.roles).not.toBe(input);
    expect(json).not.toMatch(
      /templeId|ritualId|mapping|revision|membershipId|baselineTag|office/,
    );
  });
  it("permits explicit null components, vacancy and no binding without inventing grammar", () => {
    const input = roles();
    input[1].binding = { kind: "unassigned" };
    input[2].binding = { kind: "holder", title: null, pronouns: null };
    expect(parse(serialize(input, schema), schema)?.roles).toEqual(input);
  });
  it.each([
    (r: TempleDefaultRole[]) => r.slice(0, 2),
    (r: TempleDefaultRole[]) => [r[1], r[0], r[2]],
    (r: TempleDefaultRole[]) => [r[0], r[0], r[2]],
    (r: TempleDefaultRole[]) => [r[0], r[1], { ...r[2], role: "hiero" }],
    (r: TempleDefaultRole[]) => [
      r[0],
      r[1],
      { ...r[2], needs: { title: true, grammar: false } },
    ],
    (r: TempleDefaultRole[]) => [
      { ...r[0], binding: { kind: "holder", title: "Soror" } },
      r[1],
      r[2],
    ],
    (r: TempleDefaultRole[]) => [
      { ...r[0], binding: { kind: "unassigned" } },
      r[1],
      r[2],
    ],
    (r: TempleDefaultRole[]) => [
      r[0],
      {
        ...r[1],
        binding: { kind: "holder", title: "UNNEEDED", pronouns: grammar() },
      },
      r[2],
    ],
    (r: TempleDefaultRole[]) => [
      r[0],
      r[1],
      { ...r[2], binding: { kind: "holder", title: "Soror" } },
    ],
    (r: TempleDefaultRole[]) => [
      r[0],
      r[1],
      {
        ...r[2],
        binding: {
          kind: "holder",
          title: "Soror",
          pronouns: { subject: "they" },
        },
      },
    ],
  ])("withholds the whole malformed or mismatched projection %s", (change) => {
    const value = { version: 1, roles: change(roles()) };
    expect(parse(JSON.stringify(value), schema)).toBeNull();
    expect(() => serialize(value.roles as TempleDefaultRole[], schema)).toThrow(
      "Invalid temple context projection",
    );
  });
  it("rejects duplicate and extra keys, including semantic duplicate escape spellings", () => {
    const json = serialize(roles(), schema);
    expect(
      parse(json.replace('"version":1', '"version":1,"version":1'), schema),
    ).toBeNull();
    expect(
      parse(
        json.replace('"version":1', '"version":1,"\\u0076ersion":1'),
        schema,
      ),
    ).toBeNull();
    expect(
      parse(
        json.replace('"version":1', '"version":1,"mapping":"private"'),
        schema,
      ),
    ).toBeNull();
    expect(
      parse(
        json.replace('"kind":"none"', '"kind":"none","membershipId":"private"'),
        schema,
      ),
    ).toBeNull();
  });
  it("does not invoke getters or accept sparse/extended arrays during serialization", () => {
    let calls = 0;
    const input = roles();
    Object.defineProperty(input[2], "binding", {
      enumerable: true,
      get() {
        calls++;
        return { kind: "none" };
      },
    });
    expect(() => serialize(input, schema)).toThrow();
    expect(calls).toBe(0);
    const sparse = roles();
    delete sparse[1];
    expect(() => serialize(sparse, schema)).toThrow();
    const extended = Object.assign(roles(), { extra: 1 });
    expect(() => serialize(extended, schema)).toThrow();
  });
  it.each(["אחות", "😀", "a\u0301", 'quote"value', "slash\\value"])(
    "preserves exact valid Unicode/escaping %s",
    (title) => {
      const input = roles();
      input[2].binding = { kind: "holder", title, pronouns: grammar() };
      expect(parse(serialize(input, schema), schema)?.roles[2].binding).toEqual(
        input[2].binding,
      );
    },
  );
  it("rejects escaped lone surrogates and ignores no size bound", () => {
    const json = serialize(roles(), schema);
    expect(parse(json.replace('"Soror"', '"\\ud800"'), schema)).toBeNull();
    expect(parse(json + " ".repeat(maxBytes(schema) + 1), schema)).toBeNull();
    expect(() => maxBytes({ ...schema })).toThrow();
  });
  it("bounds maximum legal components using the owned participant limit and actual role names", () => {
    const requirements = Array.from(
      { length: RITUAL_V2_LIMITS.participants },
      (_, n) => ({
        role: `custom${String(n).padStart(3, "0")}${"X".repeat(80)}`,
        title: true,
        grammar: true,
      }),
    );
    const profile = schemaFor(requirements),
      field = "界".repeat(256),
      longGrammar = {
        subject: field,
        object: field,
        possessiveDeterminer: field,
        possessivePronoun: field,
        reflexive: field,
        verbAgreement: "singular-verb" as const,
      };
    const input = profile.roles.map((r) => ({
      role: r.role,
      needs: { title: true, grammar: true },
      binding: { kind: "holder" as const, title: field, pronouns: longGrammar },
    }));
    const json = serialize(input, profile);
    expect(new TextEncoder().encode(json).byteLength).toBeLessThanOrEqual(
      maxBytes(profile),
    );
    expect(parse(json, profile)?.roles).toHaveLength(
      RITUAL_V2_LIMITS.participants,
    );
    for (const role of input) role.binding.title = "\\".repeat(256);
    expect(parse(serialize(input, profile), profile)).not.toBeNull();
  });
});

// The expected account is never treated as a grant; the actual SQL issuer owns authorization.
describe("standalone context request binding", () => {
  const scope = {
    version: 1,
    requestId: "019b085a-0000-7000-8000-000000000001",
    expectedActorId: "019b085a-0000-7000-8000-000000000002",
    templeId: "019b085a-0000-7000-8000-000000000003",
    ritualId: "019b085a-0000-7000-8000-000000000004",
    locale: "en",
    expectedContentSha256: "a".repeat(64),
  };
  it("owns an exact request while keeping account epochs entirely local", () => {
    const input = { ...scope },
      parsed = parseTempleContextRequest(input);
    expect(parsed).toEqual(scope);
    expect(parsed).not.toBe(input);
    expect(Object.isFrozen(parsed)).toBe(true);
    input.templeId = scope.ritualId;
    expect(parsed?.templeId).toBe(scope.templeId);
  });
  it.each([
    null,
    [],
    { ...scope, version: 2 },
    { ...scope, locale: "he" },
    { ...scope, accountEpoch: scope.requestId },
    { ...scope, roles: [] },
    { ...scope, requestId: undefined },
    { ...scope, requestId: "019B085A-0000-7000-8000-000000000001" },
    { ...scope, templeId: "temple-slug" },
    { ...scope, expectedContentSha256: "A".repeat(64) },
    Object.create(scope),
  ])("rejects unowned/extra/alias/versioned scope %j", (value) =>
    expect(parseTempleContextRequest(value)).toBeNull(),
  );
  it("retains null as an explicit own-temple bootstrap, never a ritual-id substitution", () => {
    expect(parseTempleContextRequest({ ...scope, templeId: null })).toEqual({
      ...scope,
      templeId: null,
    });
  });
  it("does not invoke request accessors", () => {
    let calls = 0;
    const input = {
      ...scope,
      get requestId() {
        calls++;
        return scope.requestId;
      },
    };
    expect(parseTempleContextRequest(input)).toBeNull();
    expect(calls).toBe(0);
  });
});
