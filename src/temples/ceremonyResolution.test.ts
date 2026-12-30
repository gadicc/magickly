// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ceremonySchema } from "../../tests/fixtures/ceremonySchema";
import { createEnglishParticipantPronouns } from "../doc/ritualParticipantComponents";
import {
  createCeremonyPayload,
  readCeremonyPayloadJson,
  serializeCeremonyPayload,
} from "./ceremonyPayload";
import { resolveCeremonyRoles } from "./ceremonyResolution";

vi.mock("server-only", () => ({}));
const schema = ceremonySchema(),
  membershipId = "019b085a-0000-7000-8000-000000000004";
const grammar = createEnglishParticipantPronouns({ preset: "they" });
const member = () => ({
  membershipId,
  settingsRevision: 3,
  settings: { title: "Soror", pronouns: grammar },
});
const row = () => ({
  role: "candidate",
  entered: null as unknown,
  member: member() as unknown,
});
const resolve = (rows: unknown) => resolveCeremonyRoles(schema, rows);

describe("server-only whole-source ceremony selection", () => {
  it("copies member forms for a non-office role with coupled agreement and separate minimal lineage", () => {
    const output = resolve([row()])!;
    expect(output.roles).toEqual([
      {
        role: "candidate",
        needs: { title: true, grammar: true },
        binding: { kind: "value", title: "Soror", pronouns: grammar },
      },
    ]);
    expect(output.lineage).toEqual([
      {
        role: "candidate",
        source: { kind: "member", membershipId, settingsRevision: 3 },
      },
    ]);
    expect(JSON.stringify(output.roles)).not.toContain(membershipId);
    expect(JSON.stringify(output.roles)).not.toContain("settingsRevision");
    expect(Object.isFrozen(output.lineage[0].source)).toBe(true);
  });
  it("roundtrips selected roles through the real payload boundary without server lineage", () => {
    const resolved = resolve([row()])!;
    const payloadInput = JSON.parse(
      readFileSync(
        new URL("../../tests/fixtures/ceremonyPayloadV1.txt", import.meta.url),
        "utf8",
      ),
    );
    payloadInput.roles = resolved.roles;
    const payload = createCeremonyPayload(payloadInput, schema)!;
    const bytes = serializeCeremonyPayload(payload);
    expect(
      readCeremonyPayloadJson(bytes, schema, payloadInput.pin)?.roles,
    ).toEqual(resolved.roles);
    for (const privateField of [
      membershipId,
      "membershipId",
      "settingsRevision",
      "lineage",
    ])
      expect(bytes).not.toContain(privateField);
    expect(
      createCeremonyPayload(
        { ...payloadInput, lineage: resolved.lineage },
        schema,
      ),
    ).toBeNull();
  });
  it("uses null for absent or unpermitted member sources without inventing fallback reasons", () => {
    expect(
      resolve([{ role: "candidate", entered: null, member: null }]),
    ).toEqual(resolve([]));
    expect(resolve([])?.lineage).toEqual([
      { role: "candidate", source: { kind: "fallback" } },
    ]);
  });
  it("honors an explicit entered fallback above valid member settings", () => {
    const input = row();
    input.entered = { kind: "fallback" };
    expect(resolve([input])?.roles[0].binding).toEqual({ kind: "fallback" });
    expect(resolve([input])?.lineage[0].source).toEqual({ kind: "fallback" });
  });
  it("never fills missing entered grammar from another source", () => {
    const input = row();
    input.entered = { kind: "value", title: "Frater", pronouns: null };
    const output = resolve([input])!;
    expect(output.roles[0].binding).toEqual({
      kind: "value",
      title: "Frater",
      pronouns: null,
    });
    expect(output.lineage[0].source).toEqual({ kind: "entered" });
  });
  it("an irrelevant entered component still wins before projection, producing matching fallback lineage", () => {
    const onlyGrammar = ceremonySchema([
      { role: "candidate", title: false, grammar: true },
    ]);
    const input = row();
    input.entered = { kind: "value", title: "Frater", pronouns: null };
    const output = resolveCeremonyRoles(onlyGrammar, [input])!;
    expect(output.roles[0].binding).toEqual({ kind: "fallback" });
    expect(output.lineage[0].source).toEqual({ kind: "fallback" });
  });
  it.each(["title-only", "grammar-only", "both-null"])(
    "validates a full stored record with %s components",
    (kind) => {
      const input = row(),
        copy = member();
      const settings = {
        title:
          kind === "grammar-only" || kind === "both-null"
            ? null
            : copy.settings.title,
        pronouns:
          kind === "title-only" || kind === "both-null"
            ? null
            : copy.settings.pronouns,
      };
      input.member = { ...copy, settings };
      const output = resolve([input])!;
      expect(output).not.toBeNull();
      expect(output.roles[0].binding).toEqual(
        kind === "both-null"
          ? { kind: "fallback" }
          : { kind: "value", ...settings },
      );
      expect(output.lineage[0].source.kind).toBe(
        kind === "both-null" ? "fallback" : "member",
      );
    },
  );
  it("records no member lineage if its only configured component is not needed", () => {
    const onlyGrammar = ceremonySchema([
      { role: "candidate", title: false, grammar: true },
    ]);
    const input = row();
    input.member = {
      ...member(),
      settings: { title: "Soror", pronouns: null },
    };
    expect(
      resolveCeremonyRoles(onlyGrammar, [input])?.lineage[0].source,
    ).toEqual({ kind: "fallback" });
  });
  it.each([0, -1, 1.5, 2_147_483_648, "3"])(
    "rejects invalid or nonexistent settings revision %s",
    (settingsRevision) => {
      const input = row();
      input.member = { ...member(), settingsRevision };
      expect(resolve([input])).toBeNull();
    },
  );
  it.each([
    "partial-grammar",
    "all-null-entered",
    "invalid-title",
    "malformed-lower",
  ])("refuses %s instead of silently selecting other wording", (kind) => {
    const input = row();
    if (kind === "partial-grammar")
      input.entered = {
        kind: "value",
        title: null,
        pronouns: { subject: "they", verbAgreement: "plural-verb" },
      };
    if (kind === "all-null-entered")
      input.entered = { kind: "value", title: null, pronouns: null };
    if (kind === "invalid-title")
      input.entered = { kind: "value", title: "", pronouns: null };
    if (kind === "malformed-lower") {
      input.entered = { kind: "fallback" };
      input.member = {
        ...member(),
        settings: { title: "Soror", pronouns: { subject: "they" } },
      };
    }
    expect(resolve([input])).toBeNull();
  });
  it.each(["Candidate", "stolistes", "candidate "])(
    "rejects unowned or non-canonical role key %s",
    (role) => expect(resolve([{ ...row(), role }])).toBeNull(),
  );
  it("rejects duplicate keys without silently overriding an earlier source", () => {
    const two = ceremonySchema([
      { role: "candidate", title: true, grammar: true },
      { role: "stolistes", title: true, grammar: false },
    ]);
    expect(resolveCeremonyRoles(two, [row(), row()])).toBeNull();
  });
  it("supports all64 real owned roles, independent of the generic16-field record bound", () => {
    const large = ceremonySchema(
      Array.from({ length: 64 }, (_, i) => ({
        role: `role${String(i).padStart(2, "0")}`,
        title: true,
        grammar: true,
      })),
    );
    const rows = large.roles.map(({ role }) => ({ ...row(), role })).reverse();
    const output = resolveCeremonyRoles(large, rows)!;
    expect(output.roles.map(({ role }) => role)).toEqual(
      large.roles.map(({ role }) => role),
    );
    expect(output.lineage).toHaveLength(64);
  });
  it("copies source input, exposes frozen projections and rejects unvalidated requirements", () => {
    const input = row(),
      copy = member();
    input.member = copy;
    const output = resolve([input])!;
    copy.settings.title = "Changed later";
    expect(output.roles[0].binding).toMatchObject({ title: "Soror" });
    expect(Object.isFrozen(output.roles)).toBe(true);
    expect(resolveCeremonyRoles({ ...schema }, [])).toBeNull();
    expect(resolveCeremonyRoles(ceremonySchema([]), [])).toEqual({
      roles: [],
      lineage: [],
    });
  });
  it("rejects accessors, sparse rows and extra server input keys without invoking getters", () => {
    const input = row(),
      getter = vi.fn(() => member());
    Object.defineProperty(input, "member", { get: getter, enumerable: true });
    expect(resolve([input])).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    const sparse = new Array(1);
    expect(resolve(sparse)).toBeNull();
    expect(
      resolve([{ ...row(), name: "Not part of the value contract" }]),
    ).toBeNull();
    expect(
      resolve([{ ...row(), member: { ...member(), userId: membershipId } }]),
    ).toBeNull();
  });
});
