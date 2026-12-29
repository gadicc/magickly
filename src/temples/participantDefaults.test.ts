import { describe, expect, it } from "vitest";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  parseTempleParticipantDefaultRequest,
  projectTempleDefaultRoles,
  ritualOfficeResolutionProblem,
} from "./participantDefaults";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const request = () => ({
  version: 1,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  locale: "en",
  expectedContentSha256: "a".repeat(64),
});
const settings = createEnglishParticipantSettings({
  title: "Soror",
  preset: "she",
});
const { title: _title, ...pronouns } = settings;
function schemaFor(references: [string, string][]) {
  return readRitualParticipantBindingSchema(
    JSON.stringify({
      version: 2,
      locale: "en",
      participantFallbacks: Object.fromEntries(
        references.map(([role]) => [
          role,
          createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
        ]),
      ),
      children: references.map(([role, form]) => ({
        type: "person",
        referenceId: createRitualNodeId(),
        role,
        form,
      })),
    }),
  )!;
}
describe("internal temple default request and minimal projection", () => {
  it("owns and freezes the exact request", () => {
    const input = request();
    const parsed = parseTempleParticipantDefaultRequest(input)!;
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    expect(Object.isFrozen(parsed)).toBe(true);
  });
  it.each([
    { version: 2 },
    { locale: "he" },
    { templeId: "legacy-label" },
    { expectedActorId: id(1).toUpperCase() },
    { expectedContentSha256: "A".repeat(64) },
    { roles: [] },
    { nowMs: 0 },
    { membershipId: id(4) },
  ])("rejects untrusted or unsupported scope %j", (change) =>
    expect(
      parseTempleParticipantDefaultRequest({ ...request(), ...change }),
    ).toBeNull(),
  );
  it("rejects hidden fields, accessors, inherited fields and symbols", () => {
    const hidden = request();
    Object.defineProperty(hidden, "private", { value: true });
    expect(parseTempleParticipantDefaultRequest(hidden)).toBeNull();
    expect(
      parseTempleParticipantDefaultRequest(Object.create(request())),
    ).toBeNull();
    expect(
      parseTempleParticipantDefaultRequest({ ...request(), [Symbol()]: true }),
    ).toBeNull();
    const getter = {
      ...request(),
      get templeId() {
        throw Error("Must not read getter");
      },
    };
    expect(parseTempleParticipantDefaultRequest(getter)).toBeNull();
  });
  it("distinguishes nonoffice, vacancy and an assigned holder with unset components", () => {
    expect(
      projectTempleDefaultRoles(
        schemaFor([
          ["candidate", "title"],
          ["dadouchos", "title"],
          ["stolistes", "subject"],
        ]),
        new Map([["stolistes", { title: null, pronouns: null }]]),
      ),
    ).toEqual([
      {
        role: "candidate",
        needs: { title: true, grammar: false },
        binding: { kind: "none" },
      },
      {
        role: "dadouchos",
        needs: { title: true, grammar: false },
        binding: { kind: "unassigned" },
      },
      {
        role: "stolistes",
        needs: { title: false, grammar: true },
        binding: { kind: "holder", pronouns: null },
      },
    ]);
  });
  it("copies only needed components and deeply freezes the projection", () => {
    const roles = projectTempleDefaultRoles(
      schemaFor([
        ["stolistes", "title"],
        ["dadouchos", "subject"],
      ]),
      new Map([
        ["stolistes", { title: settings.title, pronouns }],
        ["dadouchos", { title: settings.title, pronouns }],
      ]),
    );
    expect(roles[0].binding).toEqual({ kind: "holder", pronouns });
    expect(roles[1].binding).toEqual({ kind: "holder", title: "Soror" });
    expect(Object.isFrozen(roles)).toBe(true);
    for (const role of roles) {
      expect(Object.isFrozen(role)).toBe(true);
      expect(Object.isFrozen(role.needs)).toBe(true);
      expect(Object.isFrozen(role.binding)).toBe(true);
    }
    if (roles[0].binding.kind === "holder")
      expect(Object.isFrozen(roles[0].binding.pronouns)).toBe(true);
  });
  it("refuses a forged schema and malformed holder", () => {
    const schema = schemaFor([["stolistes", "title"]]);
    expect(() => projectTempleDefaultRoles({ ...schema }, new Map())).toThrow();
    expect(() =>
      projectTempleDefaultRoles(
        schema,
        new Map([["stolistes", { title: "", pronouns: null }]]),
      ),
    ).toThrow();
  });
});

it("preserves exact resolved-office invariant errors without loading any database", () => {
  const schema = schemaFor([
    ["candidate", "title"],
    ["stolistes", "title"],
  ]);
  if (!schema) throw Error("Synthetic schema required");
  const cases: [Map<string, string | null>, string | null][] = [
    [
      new Map([
        ["candidate", null],
        ["stolistes", "stolistes"],
      ]),
      null,
    ],
    [new Map([["candidate", null]]), "Invalid resolved role offices"],
    [
      new Map([
        ["candidate", null],
        ["stolistes", "stolistes"],
        ["other", null],
      ]),
      "Invalid resolved role offices",
    ],
    [
      new Map([
        ["candidate", "sentinel"],
        ["stolistes", "stolistes"],
      ]),
      "Invalid resolved role office",
    ],
    [
      new Map([
        ["candidate", null],
        ["stolistes", "invalid key"],
      ]),
      "Invalid resolved role office",
    ],
  ];
  for (const [offices, problem] of cases) {
    expect(ritualOfficeResolutionProblem(schema, offices)).toBe(problem);
    if (problem)
      expect(() =>
        projectTempleDefaultRoles(schema, new Map(), offices),
      ).toThrow(problem);
  }
});
