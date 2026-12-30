// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ceremonyCreatedMetadata } from "./ceremonyAdminMetadata";

const snapshot = (role: string) => ({
  ok: true as const,
  replayed: false,
  snapshot: {
    ceremonyId: "ceremony",
    templeId: "temple",
    ritualId: "ritual",
    headVersion: 1,
    latestRevision: 0,
    label: null,
    draft: {
      contentSha256: "a".repeat(64),
      performanceInstantMs: 0,
      timeZone: "UTC",
      bindings: [{ role, kind: "fallback" }],
    },
    enteredForms: "SYNTHETIC_PRIVATE_VALUE",
  },
});
describe("bounded trusted Create metadata projection", () => {
  it("strips all role pointers and private additions regardless of role size", () => {
    const small = ceremonyCreatedMetadata(snapshot("role")),
      large = ceremonyCreatedMetadata(snapshot("r".repeat(2_000_000)));
    expect(large).toEqual(small);
    expect(JSON.stringify(large).length).toBeLessThan(500);
    if (!large.ok) throw new Error("Expected metadata");
    expect(Object.keys(large.snapshot).sort()).toEqual(
      [
        "ceremonyId",
        "templeId",
        "ritualId",
        "headVersion",
        "latestRevision",
        "label",
        "draft",
      ].sort(),
    );
    expect(Object.keys(large.snapshot.draft).sort()).toEqual(
      ["contentSha256", "performanceInstantMs", "timeZone"].sort(),
    );
    expect(JSON.stringify(large)).not.toContain("SYNTHETIC_PRIVATE_VALUE");
  });
  it("owns/freeze metadata and clones only the safe failure code", () => {
    const input = snapshot("role"),
      result = ceremonyCreatedMetadata(input);
    input.snapshot.draft.timeZone = "Etc/GMT";
    expect(result.ok && result.snapshot.draft.timeZone).toBe("UTC");
    expect(Object.isFrozen(result.ok && result.snapshot.draft)).toBe(true);
    const failure = {
      ok: false as const,
      code: "NOT_FOUND" as const,
      detail: "SYNTHETIC_PRIVATE_VALUE",
    };
    expect(ceremonyCreatedMetadata(failure)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});
