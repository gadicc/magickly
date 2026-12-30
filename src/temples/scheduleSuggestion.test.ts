import { expect, it } from "vitest";
import { scheduleSuggestion } from "./scheduleSuggestion";

it("suggests the local zone and hemisphere without passing through the administrator’s location", () => {
  const headers = new Headers({
    "x-vercel-ip-latitude": "-33.9",
    "x-vercel-ip-longitude": "151.2",
    "x-vercel-ip-timezone": "Australia/Sydney",
    "x-vercel-ip-city": "Sydney",
    "x-vercel-ip-country": "AU",
  });
  expect(scheduleSuggestion({ hasSettings: false }, headers)).toEqual({
    hemisphere: "south",
    timeZone: "Australia/Sydney",
  });
  headers.set("x-vercel-ip-latitude", "0");
  headers.set("x-vercel-ip-timezone", "+02:00");
  expect(scheduleSuggestion({ hasSettings: false }, headers)).toEqual({
    hemisphere: "north",
    timeZone: null,
  });
  headers.delete("x-vercel-ip-longitude");
  expect(scheduleSuggestion({ hasSettings: false }, headers)).toBeNull();
  expect(scheduleSuggestion({ hasSettings: false }, new Headers())).toBeNull();
});

it("leaves a saved hemisphere and deliberately blank time zone alone", () => {
  const temple = { hasSettings: true, hemisphere: "north", timeZone: null };
  const headers = new Headers({
    "x-vercel-ip-latitude": "-33.9",
    "x-vercel-ip-longitude": "151.2",
    "x-vercel-ip-timezone": "Australia/Sydney",
  });
  expect(scheduleSuggestion(temple, headers)).toBeNull();
});
