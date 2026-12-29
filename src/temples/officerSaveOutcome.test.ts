import { describe, expect, it } from "vitest";
import { officerSaveDisposition } from "./officerSaveOutcome";
import type { OfficerWriteResult } from "./officerWrite";

describe("officer publication confirmation", () => {
  it.each([
    "UNAVAILABLE",
    "NOT_AUTHENTICATED",
    "ACCOUNT_CHANGED",
    "NOT_FOUND",
  ] as const)("keeps %s unknown after an earlier uncertain attempt", (code) => {
    expect(officerSaveDisposition({ ok: false, code })).toBe("unknown");
  });
  it("never suggests re-keying an operation conflict", () =>
    expect(
      officerSaveDisposition({ ok: false, code: "OPERATION_CONFLICT" }),
    ).toBe("conflict"));
  it.each([
    "INVALID_REQUEST",
    "REVISION_CHANGED",
    "REVISION_EXHAUSTED",
    "INVALID_CHANGE",
    "TARGET_NOT_FOUND",
    "TARGET_EXISTS",
    "CONFLICTING_OPERATIONS",
  ] as const)("treats %s as a conclusive refusal", (code) =>
    expect(officerSaveDisposition({ ok: false, code })).toBe("refused"),
  );
  it.each([false, true])(
    "confirms saved receipts including replay=%s",
    (replayed) =>
      expect(
        officerSaveDisposition({
          ok: true,
          templeId: "synthetic",
          eventId: "synthetic",
          beforeRevision: 1,
          afterRevision: 2,
          replayed,
        } satisfies OfficerWriteResult),
      ).toBe("saved"),
  );
});

it("keeps an unreadable existing receipt inconclusive without a new operation ID", () =>
  expect(officerSaveDisposition({ ok: false, code: "INVALID_HISTORY" })).toBe(
    "conflict",
  ));
