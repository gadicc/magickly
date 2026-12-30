import { afterEach, expect, it, vi } from "vitest";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
} from "../temples/ceremonyPayload";
import { formatCeremonyDate } from "./ceremonyDate";

afterEach(() => vi.restoreAllMocks());
it.each(["en", "he"])(
  "unknown zones fall back to UTC without changing their meaning in %s",
  (locale) => {
    const instant = Date.UTC(2026, 10, 30, 12, 34),
      known = formatCeremonyDate(instant, "UTC", locale),
      unknown = formatCeremonyDate(instant, "Future/Zone", locale);
    expect(known.text).toBeTruthy();
    expect(known.usedUtc).toBe(false);
    expect(unknown).toEqual({ text: known.text, usedUtc: true });
  },
);
it("formats all accepted ceremony instants and handles missing Intl and invalid dates without throwing", () => {
  for (const instant of [CEREMONY_MIN_INSTANT_MS, 0, CEREMONY_MAX_INSTANT_MS])
    expect(formatCeremonyDate(instant, "UTC", "en").text).toBeTruthy();
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
    throw Error("Synthetic old browser");
  });
  expect(
    formatCeremonyDate(Date.UTC(2026, 10, 30, 12, 34), "UTC", "en"),
  ).toEqual({ text: "2026-11-30 12:34 UTC", usedUtc: true });
  expect(formatCeremonyDate(1001, "UTC", "en")).toEqual({
    text: "1970-01-01 00:00:01.001 UTC",
    usedUtc: true,
  });
  expect(formatCeremonyDate(NaN, "UTC", "en")).toEqual({
    text: null,
    usedUtc: false,
  });
});

it("returns unavailable text rather than throwing for an unexpected runtime date value", () => {
  expect(
    formatCeremonyDate(
      Symbol("invalid date") as unknown as number,
      "UTC",
      "en",
    ),
  ).toEqual({ text: null, usedUtc: false });
});
