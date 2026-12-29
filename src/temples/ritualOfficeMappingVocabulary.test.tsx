import { describe, expect, it } from "vitest";
import { roles } from "../doc/ritualBlocks/roles";
import { isTempleOfficerKey } from "./officerKeys";
import {
  isBindableRitualMappingRole,
  isRitualMappingOffice,
  NON_BINDABLE_RITUAL_ROLES,
} from "./ritualOfficeMapping";

describe("mapping-only participant vocabulary", () => {
  it("pins the three named participants against actual ritual presentation", () => {
    for (const key of ["candidate", "aspirant", "member"]) {
      expect(Object.hasOwn(roles, key)).toBe(true);
      expect(NON_BINDABLE_RITUAL_ROLES).toContain(key);
      expect(isBindableRitualMappingRole(key)).toBe(false);
      expect(isRitualMappingOffice(key)).toBe(false);
    }
    expect(NON_BINDABLE_RITUAL_ROLES).toContain("all");
    expect([...NON_BINDABLE_RITUAL_ROLES]).toEqual([
      "all",
      "candidate",
      "aspirant",
      "member",
    ]);
  });
  it("preserves the older custom-office predicate while excluding aspirant in this new feature", () => {
    for (const key of ["all", "candidate", "member"])
      expect(isTempleOfficerKey(key)).toBe(false);
    expect(isTempleOfficerKey("aspirant")).toBe(true);
    expect(isRitualMappingOffice("aspirant")).toBe(false);
  });
  it("does not infer semantics from plural-looking custom role names", () => {
    for (const key of ["officers", "chiefs"]) {
      expect(Object.hasOwn(roles, key)).toBe(false);
      expect(isBindableRitualMappingRole(key)).toBe(true);
      expect(isRitualMappingOffice(key)).toBe(true);
    }
  });
});
