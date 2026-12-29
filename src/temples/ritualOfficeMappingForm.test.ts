import { describe, expect, it } from "vitest";
import {
  ritualOfficeMappingForm as form,
  ritualOfficeOverridesFromForm as overrides,
  parseBoundRitualOfficeMappingSnapshot as parse,
  parseRitualOfficeMappingSaveReply as reply,
  ritualOfficeMappingRequest as request,
} from "./ritualOfficeMappingForm";
import type { OpenCurrentRitualOfficeMapping } from "./ritualOfficeMappingOpen";
import type { RitualOfficeMappingSnapshot } from "./ritualOfficeMappingSql";

const scope: OpenCurrentRitualOfficeMapping = {
  version: 1,
  expectedActorId: "019d0000-0000-7000-8000-000000000001",
  templeId: "019d0000-0000-7000-8000-000000000002",
  ritualId: "019d0000-0000-7000-8000-000000000003",
  locale: "en",
};
function snapshot(
  change: Partial<RitualOfficeMappingSnapshot> = {},
): RitualOfficeMappingSnapshot {
  return {
    version: 1,
    templeId: scope.templeId,
    ritualId: scope.ritualId,
    locale: "en",
    contentSha256: "a".repeat(64),
    bindingSchemaSha256: "b".repeat(64),
    storedBindingSchemaSha256: null,
    revision: 0,
    status: "default",
    overrides: {},
    removedRoles: [],
    roles: [
      { role: "candidate", bindable: false, defaultOffice: null },
      { role: "customSpeaker", bindable: true, defaultOffice: null },
      { role: "stolistes", bindable: true, defaultOffice: "stolistes" },
    ],
    ...change,
  };
}
describe("owned mapping editor snapshots", () => {
  it("owns nested input instead of retaining mutable server data", () => {
    const source = snapshot(),
      parsed = parse(source, scope, 0);
    expect(parsed).toEqual(source);
    expect(parsed).not.toBe(source);
    expect(parsed?.roles).not.toBe(source.roles);
    expect(Object.isFrozen(parsed?.roles[0])).toBe(true);
    expect(Object.isFrozen(parsed?.overrides)).toBe(true);
  });
  it.each([
    { version: 2 },
    { templeId: scope.ritualId },
    { ritualId: scope.templeId },
    { locale: "he" },
    { revision: -1 },
    { revision: 1.5 },
    { revision: 2147483648 },
    { contentSha256: "A".repeat(64) },
    { status: "current" },
    { storedBindingSchemaSha256: "b".repeat(64) },
    { overrides: { stolistes: null } },
    { removedRoles: ["oldSpeaker"] },
    { roles: [{ role: "hiero", bindable: true, defaultOffice: "hierophant" }] },
    { roles: [{ role: "candidate", bindable: true, defaultOffice: null }] },
    { roles: [{ role: "stolistes", bindable: true, defaultOffice: null }] },
    {
      roles: [
        { role: "stolistes", bindable: true, defaultOffice: "stolistes" },
        { role: "stolistes", bindable: true, defaultOffice: "stolistes" },
      ],
    },
  ])("rejects inconsistent snapshot %j", (change) =>
    expect(parse({ ...snapshot(), ...change }, scope, 0)).toBeNull(),
  );
  it("requires an exact removed-role list only for stale state", () => {
    const stale = snapshot({
      revision: 2,
      status: "stale",
      overrides: { oldSpeaker: "sentinel" },
      storedBindingSchemaSha256: "c".repeat(64),
      removedRoles: ["oldSpeaker"],
    });
    expect(parse(stale, scope, 2)).toEqual(stale);
    expect(parse(stale, scope, 3)).toBeNull();
    expect(parse({ ...stale, removedRoles: [] }, scope, 0)).toBeNull();
    expect(
      parse(
        {
          ...stale,
          status: "current",
          storedBindingSchemaSha256: stale.bindingSchemaSha256,
        },
        scope,
        0,
      ),
    ).toBeNull();
    expect(parse({ ...stale, revision: 0 }, scope, 0)).toBeNull();
  });
  it("rejects extra fields and nested accessors without invocation", () => {
    let calls = 0;
    expect(parse({ ...snapshot(), extra: true }, scope, 0)).toBeNull();
    expect(
      parse(
        {
          ...snapshot(),
          roles: [
            {
              get role() {
                calls++;
                return "candidate";
              },
              bindable: false,
              defaultOffice: null,
            },
          ],
        },
        scope,
        0,
      ),
    ).toBeNull();
    const sparse = new Array(1);
    expect(parse({ ...snapshot(), roles: sparse }, scope, 0)).toBeNull();
    expect(calls).toBe(0);
  });
});
describe("normalized local drafts and acknowledgement", () => {
  it("drops removed roles from stale drafts but never mutates the retained snapshot", () => {
    const s = snapshot({
      revision: 1,
      status: "stale",
      overrides: { oldSpeaker: "sentinel", customSpeaker: "stolistes" },
      storedBindingSchemaSha256: "c".repeat(64),
      removedRoles: ["oldSpeaker"],
    });
    const f = form(s);
    expect(Object.keys(f)).toEqual(["customSpeaker", "stolistes"]);
    expect(overrides(f, s)).toEqual({ customSpeaker: "stolistes" });
    expect(s.overrides).toHaveProperty("oldSpeaker");
  });
  it("normalizes default choices and refuses invalid custom keys or missing fields", () => {
    const s = snapshot(),
      f = form(s);
    f.stolistes = { choice: "office", office: "stolistes" };
    expect(overrides(f, s)).toEqual({});
    f.stolistes = { choice: "none", office: "" };
    expect(overrides(f, s)).toEqual({ stolistes: null });
    f.customSpeaker = { choice: "office", office: "preparedCustomOffice" };
    expect(overrides(f, s)).toEqual({
      customSpeaker: "preparedCustomOffice",
      stolistes: null,
    });
    f.customSpeaker.office = "aspirant";
    expect(overrides(f, s)).toBeNull();
    delete f.customSpeaker;
    expect(overrides(f, s)).toBeNull();
  });
  it("pins exact current content, schema and revision in the owned request", () => {
    const s = snapshot({ revision: 4 }),
      f = form(s),
      r = request(scope, s, f)!;
    expect(r).toEqual({
      ...scope,
      expectedContentSha256: s.contentSha256,
      bindingSchemaSha256: s.bindingSchemaSha256,
      expectedRevision: 4,
      overrides: {},
    });
    f.stolistes = { choice: "none", office: "" };
    expect(r.overrides).toEqual({});
  });
  it("accepts absent empty confirmation and higher matching state without claiming authorship", () => {
    const s = snapshot(),
      r = request(scope, s, form(s))!;
    expect(
      reply({ ok: true, unchanged: true, snapshot: s }, scope, 0, r),
    ).toEqual(s);
    expect(
      reply(
        { ok: true, unchanged: true, snapshot: { ...s, revision: 5 } },
        scope,
        3,
        r,
      )?.revision,
    ).toBe(5);
    expect(
      reply(
        { ok: true, unchanged: false, snapshot: { ...s, revision: 1 } },
        scope,
        0,
        r,
      )?.revision,
    ).toBe(1);
    expect(
      reply(
        { ok: true, unchanged: false, snapshot: { ...s, revision: 2 } },
        scope,
        0,
        r,
      ),
    ).toBeNull();
  });
  it.each([
    { contentSha256: "c".repeat(64) },
    { bindingSchemaSha256: "c".repeat(64) },
    { revision: 0 },
    { overrides: { customSpeaker: "sentinel" } },
    { status: "stale", storedBindingSchemaSha256: "c".repeat(64) },
  ])("treats wrong acknowledgement as unknown %j", (change) => {
    const s = snapshot({
      revision: 1,
      status: "current",
      storedBindingSchemaSha256: "b".repeat(64),
      overrides: { customSpeaker: "stolistes" },
    });
    const r = request(scope, s, form(s))!;
    expect(
      reply(
        { ok: true, unchanged: true, snapshot: { ...s, ...change } },
        scope,
        1,
        r,
      ),
    ).toBeNull();
  });
});

it("accepts the server's role count independently of the64-entry override bound", () => {
  const roles = Array.from({ length: 65 }, (_, n) => ({
    role: `customRole${String(n).padStart(3, "0")}`,
    bindable: true,
    defaultOffice: null,
  }));
  const s = snapshot({ roles });
  expect(parse(s, scope, 0)?.roles).toHaveLength(65);
  expect(request(scope, s, form(s))?.overrides).toEqual({});
});
