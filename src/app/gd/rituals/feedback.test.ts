import { setupI18n } from "@lingui/core";
import { expect, it } from "vitest";
import { SQL_RITUAL_WRITE_MESSAGES } from "@/doc/sqlWriteContract";
import { messages as hebrew } from "@/locales/he/messages.js";
import { ritualFailure } from "./feedback";

const he = setupI18n({ locale: "he", messages: { he: hebrew } });

it("translates creation failure contracts without changing transport copy", () => {
  for (const message of Object.values(SQL_RITUAL_WRITE_MESSAGES)) {
    expect(ritualFailure(message)).toBe(message);
    expect(he._(ritualFailure(message))).toMatch(/[א-ת]/);
  }
});

it("recognizes access and lifecycle refusals, keeping unknown server details out of the UI", () => {
  for (const message of [
    "You do not have permission to change who can read this ritual.",
    "It is being removed and can no longer be restored.",
    "Its removal can no longer be cancelled: it was requested, or has begun deleting.",
  ]) {
    expect(ritualFailure(message)).toBe(message);
    expect(he._(ritualFailure(message))).toMatch(/[א-ת]/);
  }
  const message = ritualFailure("unexpected private provider detail");
  expect(message).toContain("unrecognized result");
  expect(he._(message)).toContain("תוצאה לא מוכרת");
});
