import { describe, expect, it } from "vitest";
import { canonicalOfficeForRole } from "./canonicalOfficeMapping";

describe("closed canonical officer defaults", () => {
  it.each([
    ["stolistes", "stolistes"],
    ["hiero", "hierophant"],
    ["pastHiero", "pastHierophant"],
    ["phylax", "sentinel"],
    ["chiefAdept", "chiefAdept"],
    ["psaltis", "psaltis"],
  ])("maps machine role %s to %s", (role, office) =>
    expect(canonicalOfficeForRole(role)).toBe(office),
  );
  it.each([
    "all",
    "officers",
    "chiefs",
    "candidate",
    "aspirant",
    "member",
    "all-officers",
    "customSpeaker",
    "Stolistes",
    "Soror Stolistes",
    "",
  ])("never infers a single officer for %s", (role) =>
    expect(canonicalOfficeForRole(role)).toBeNull(),
  );
});
