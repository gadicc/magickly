import { describe, expect, it } from "vitest";
import { parseOpenCurrentRitualOfficeMapping } from "./ritualOfficeMappingOpen";

const scope = {
  version: 1,
  expectedActorId: "019d0000-0000-7000-8000-000000000001",
  templeId: "019d0000-0000-7000-8000-000000000002",
  ritualId: "019d0000-0000-7000-8000-000000000003",
  locale: "en",
};
describe("owned current mapping opening", () => {
  it("owns and freezes the exact scope", () => {
    const input = { ...scope },
      parsed = parseOpenCurrentRitualOfficeMapping(input);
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
    { ...scope, templeId: "temple-slug" },
    { ...scope, expectedContentSha256: "a".repeat(64) },
    { ...scope, overrides: {} },
    { ...scope, ritualId: undefined },
    { ...scope, ritualId: "019D0000-0000-7000-8000-000000000003" },
    Object.create(scope),
    { ...scope, [Symbol("extra")]: 1 },
  ])("refuses nonexact scope %j", (input) => {
    expect(parseOpenCurrentRitualOfficeMapping(input)).toBeNull();
  });
  it("never invokes getters", () => {
    let calls = 0;
    const input = {
      ...scope,
      get ritualId() {
        calls++;
        return scope.ritualId;
      },
    };
    expect(parseOpenCurrentRitualOfficeMapping(input)).toBeNull();
    expect(calls).toBe(0);
  });
});
