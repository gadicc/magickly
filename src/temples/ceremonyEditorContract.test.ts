// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseSaveCeremonyDraft } from "./ceremonyCommands";
import {
  CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES,
  CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES,
  ceremonyMutationOutcome,
  ceremonySavedMetadata,
  isCeremonyEditorFailureForOperation,
} from "./ceremonyEditorContract";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const metadata = () => ({
  ceremonyId: id(4),
  templeId: id(2),
  ritualId: id(3),
  headVersion: 3,
  latestRevision: 1,
  label: null,
  draft: {
    contentSha256: "a".repeat(64),
    performanceInstantMs: 0,
    timeZone: "UTC",
  },
});

describe("ceremony editor transport contracts", () => {
  it("acknowledges a saved state without reflecting full roles, forms or future private fields", () => {
    const source = {
      ok: true as const,
      unchanged: true,
      snapshot: {
        ...metadata(),
        privateFuture: "synthetic hidden",
        draft: {
          ...metadata().draft,
          bindings: [{ role: "r".repeat(2_000_000), kind: "fallback" }],
          enteredForms: { synthetic: "private wording" },
        },
      },
      enteredForms: { synthetic: "private wording" },
    };
    const output = ceremonySavedMetadata(source);
    expect(output).toEqual({ ok: true, unchanged: true, snapshot: metadata() });
    expect(JSON.stringify(output).length).toBeLessThan(600);
    expect(output.ok && Object.isFrozen(output.snapshot.draft)).toBe(true);
  });
  it("keeps safe failures closed rather than reflecting a driver cause", () => {
    expect(
      ceremonySavedMetadata({
        ok: false,
        code: "UNAVAILABLE",
        cause: "synthetic driver detail",
      } as never),
    ).toEqual({ ok: false, code: "UNAVAILABLE" });
  });
  it("fits maximum canonical command roles and64 complete escaped/Unicode forms without a per-role cap", () => {
    const roles = Array.from({ length: 64 }, (_, i) => `customRole${i}`),
      remaining = roles.slice(2).reduce((n, r) => n + r.length, 0);
    roles[0] = "a" + "A".repeat(1_999_999);
    roles[1] = "b" + "B".repeat(4 * 1024 * 1024 - 2_000_000 - remaining - 1);
    const word = "界".repeat(254) + '\\"';
    const enteredForms = Object.fromEntries(
      roles.map((_, i) => [
        id(i + 10),
        {
          title: word,
          pronouns: {
            subject: word,
            object: word,
            possessiveDeterminer: word,
            possessivePronoun: word,
            reflexive: word,
            verbAgreement: "singular-verb",
          },
        },
      ]),
    );
    const request = parseSaveCeremonyDraft({
      version: 1,
      expectedActorId: id(1),
      ceremonyId: id(4),
      expectedHeadVersion: 1,
      expectedContentSha256: "a".repeat(64),
      performanceInstantMs: 0,
      timeZone: "UTC",
      label: null,
      enteredForms,
      bindings: roles.map((role, i) => ({
        role,
        kind: "entered",
        entryId: id(i + 10),
      })),
    });
    expect(request).not.toBeNull();
    expect(roles.reduce((n, r) => n + r.length, 0)).toBe(4 * 1024 * 1024);
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(
      CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES,
    );
    expect(CEREMONY_EDITOR_SAVE_REQUEST_MAX_BYTES).toBe(
      5 * 1024 * 1024 + 64 * 1024,
    );
    expect(CEREMONY_EDITOR_DRAFT_RESPONSE_MAX_BYTES).toBe(
      13 * 1024 * 1024 + 64 * 1024,
    );
    // This is a command/wire upper bound, not a claim that its whole aggregate
    // also fits a compiled source or a deployed provider's request limit.
  });
});

describe("mutation uncertainty follows operation semantics", () => {
  it.each(["save", "publish"] as const)(
    "treats a well-formed UNAVAILABLE as unknown for %s",
    (operation) => {
      expect(
        ceremonyMutationOutcome(
          operation,
          { ok: false, code: "UNAVAILABLE" },
          false,
        ),
      ).toBe("uncertain");
      expect(ceremonyMutationOutcome(operation, null, false)).toBe("uncertain");
    },
  );
  it.each([
    "CONTENT_CHANGED",
    "STALE_BINDING",
    "REVISION_CHANGED",
    "REVISION_EXHAUSTED",
    "INVALID_REQUEST",
    "INVALID_ORIGIN",
    "INVALID_MEDIA_TYPE",
    "BODY_TOO_LARGE",
  ] as const)("never lets %s settle an earlier unknown Save", (code) => {
    expect(ceremonyMutationOutcome("save", { ok: false, code }, true)).toBe(
      "uncertain",
    );
    expect(ceremonyMutationOutcome("save", { ok: false, code }, false)).toBe(
      "refused",
    );
  });
  it("settles an unknown publication on receipt-first REVISION_CHANGED, never the same code on Save", () => {
    expect(
      ceremonyMutationOutcome(
        "publish",
        { ok: false, code: "REVISION_CHANGED" },
        true,
      ),
    ).toBe("publication-not-committed");
    expect(
      ceremonyMutationOutcome(
        "save",
        { ok: false, code: "REVISION_CHANGED" },
        true,
      ),
    ).toBe("uncertain");
  });
  it.each([
    "CONTENT_CHANGED",
    "STALE_BINDING",
    "REVISION_EXHAUSTED",
    "OPERATION_CONFLICT",
    "INVALID_REQUEST",
    "INVALID_ORIGIN",
    "BODY_TOO_LARGE",
  ] as const)("retains an unknown publication for %s", (code) => {
    expect(ceremonyMutationOutcome("publish", { ok: false, code }, true)).toBe(
      "uncertain",
    );
  });
  it.each(["NOT_FOUND", "NOT_AUTHENTICATED", "ACCOUNT_CHANGED"] as const)(
    "clears private state for %s without claiming the pending mutation failed",
    (code) => {
      for (const operation of ["save", "publish"] as const)
        expect(
          ceremonyMutationOutcome(operation, { ok: false, code }, true),
        ).toBe("access-lost");
    },
  );
  it("treats a surprising Save collision as a protocol failure, not a normal refusal", () => {
    expect(
      isCeremonyEditorFailureForOperation("save", "OPERATION_CONFLICT"),
    ).toBe(false);
    expect(
      ceremonyMutationOutcome(
        "save",
        { ok: false, code: "OPERATION_CONFLICT" },
        false,
      ),
    ).toBe("uncertain");
  });
  it("accepts an acknowledged state after uncertainty", () => {
    expect(ceremonyMutationOutcome("save", { ok: true }, true)).toBe(
      "acknowledged",
    );
    expect(ceremonyMutationOutcome("publish", { ok: true }, true)).toBe(
      "acknowledged",
    );
  });
});
