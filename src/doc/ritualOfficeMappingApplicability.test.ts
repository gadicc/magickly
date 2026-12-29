import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRitualNodeId } from "./ritualNodeIds";
import {
  OFFICE_MAPPING_APPLICABILITY_DOMAIN,
  serializeRitualOfficeMappingApplicability,
} from "./ritualOfficeMappingApplicability";
import {
  readRitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "./ritualParticipantBindings";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { canonicalRole } from "./ritualRoles";

function schema(refs: [string, string][], extra: string[] = []) {
  return readRitualParticipantBindingSchema(
    JSON.stringify({
      version: 2,
      locale: "en",
      participantFallbacks: Object.fromEntries(
        [...refs.map(([role]) => canonicalRole(role)), ...extra].map((role) => [
          role,
          createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
        ]),
      ),
      children: refs.map(([role, form]) => ({
        type: "person",
        referenceId: createRitualNodeId(),
        role,
        form,
      })),
    }),
  )!;
}
const identity = (value: ReturnType<typeof schema>) =>
  createHash("sha256")
    .update(
      OFFICE_MAPPING_APPLICABILITY_DOMAIN +
        serializeRitualOfficeMappingApplicability(value),
      "utf8",
    )
    .digest("hex");
describe("office applicability uses owned required role keys only", () => {
  it("keeps identity when existing roles gain different title/grammar needs", () => {
    const before = schema([["stolistes", "title"]]),
      after = schema([
        ["stolistes", "subject"],
        ["stolistes", "reflexive"],
      ]);
    expect(serializeRitualParticipantBindingSchema(before)).not.toBe(
      serializeRitualParticipantBindingSchema(after),
    );
    expect(identity(before)).toBe(identity(after));
  });
  it("ignores node IDs, aliases, source order and unused declarations", () => {
    const a = schema(
        [
          ["hiero", "title"],
          ["stolistes", "subject"],
        ],
        ["unused"],
      ),
      b = schema([
        ["stolistes", "title"],
        ["hierophant", "subject"],
      ]);
    expect(serializeRitualOfficeMappingApplicability(a)).toBe(
      '{"extractorVersion":1,"locale":"en","roles":["hierophant","stolistes"]}',
    );
    expect(identity(a)).toBe(identity(b));
  });
  it("changes identity for added, removed or renamed required roles", () => {
    const base = identity(schema([["stolistes", "title"]]));
    for (const refs of [
      [],
      [
        ["stolistes", "title"],
        ["dadouchos", "title"],
      ],
      [["dadouchos", "title"]],
    ] as [string, string][][])
      expect(identity(schema(refs))).not.toBe(base);
  });
  it("refuses a structural or deserialized imitation of an owned schema", () => {
    const actual = schema([["stolistes", "title"]]);
    expect(() =>
      serializeRitualOfficeMappingApplicability({ ...actual }),
    ).toThrow(TypeError);
    expect(() =>
      serializeRitualOfficeMappingApplicability(
        JSON.parse(JSON.stringify(actual)),
      ),
    ).toThrow(TypeError);
  });
  it("uses a distinct pinned domain instead of the content/default baseline domain", () => {
    expect(OFFICE_MAPPING_APPLICABILITY_DOMAIN).toBe(
      "magickli/ritual-office-mapping/applicability/v1\n",
    );
    const serialized = serializeRitualOfficeMappingApplicability(
      schema([["stolistes", "title"]]),
    );
    expect(createHash("sha256").update(serialized).digest("hex")).not.toBe(
      createHash("sha256")
        .update(OFFICE_MAPPING_APPLICABILITY_DOMAIN + serialized)
        .digest("hex"),
    );
  });
});
