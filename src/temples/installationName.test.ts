import { Seasons } from "astronomy-engine";
import { expect, it, vi } from "vitest";
import { suggestInstallationName } from "./installationName";
import { nextEquinox } from "./nextEquinox";
import type { TempleOfficerTerm } from "./officerTerms";

vi.mock("server-only", () => ({}));
const { mar_equinox, sep_equinox } = Seasons(2026);
const march = mar_equinox.date.getTime();
const september = sep_equinox.date.getTime();
const term = (label: string): TempleOfficerTerm => ({
  id: "1",
  templeId: "t",
  label,
  timeZone: "UTC",
  startsAtMs: march,
  endsAtMs: null,
});
function name(
  hemisphere: "north" | "south",
  serverTimeMs: number,
  ...terms: TempleOfficerTerm[]
) {
  return suggestInstallationName(
    { history: { terms, appointments: [] }, serverTimeMs },
    { hemisphere, upcoming: nextEquinox(serverTimeMs) },
  );
}
it("suggests the next equinox across both boundaries, even for custom labels", () => {
  expect(name("north", march - 1)).toBe("2026 Spring Equinox");
  expect(name("south", march - 1)).toBe("2026 Autumn Equinox");
  expect(name("north", march)).toBe("2026 Autumn Equinox");
  expect(name("south", september - 1, term("First term"))).toBe(
    "2026 Spring Equinox",
  );
  expect(name("north", september)).toBe("2027 Spring Equinox");
  expect(name("south", september)).toBe("2027 Autumn Equinox");
});
it("follows a current term even when the ceremony and equinox dates differ", () => {
  expect(name("north", september, term("2026 Spring Equinox"))).toBe(
    "2026 Autumn Equinox",
  );
  expect(name("north", march, term("2026 Fall Equinox"))).toBe(
    "2027 Spring Equinox",
  );
  expect(name("south", september, term("2026 autumn equinox"))).toBe(
    "2026 Spring Equinox",
  );
  expect(name("south", march, term("2026 Spring Equinox"))).toBe(
    "2027 Autumn Equinox",
  );
});
it("ignores void, future and closed terms and avoids reusing an existing suggestion", () => {
  const old = term("2026 Spring Equinox");
  expect(name("north", september, { ...old, endsAtMs: september })).toBe(
    "2027 Spring Equinox",
  );
  expect(name("north", september, { ...old, voidedAtMs: september })).toBe(
    "2027 Spring Equinox",
  );
  expect(name("north", september, { ...old, startsAtMs: september + 1 })).toBe(
    "2027 Spring Equinox",
  );
  expect(
    name("north", march, old, {
      ...term("2026 Autumn Equinox"),
      startsAtMs: september,
    }),
  ).toBe("");
});

it("treats an existing Fall label as Autumn", () => {
  expect(
    name("north", march, term("2026 Spring Equinox"), {
      ...term(" 2026 Fall  Equinox "),
      startsAtMs: september,
    }),
  ).toBe("");
});
it("uses the upcoming equinox if a long-running term would suggest a date more than one equinox ago", () => {
  const spring = term("2026 Spring Equinox");
  expect(name("north", Seasons(2027).mar_equinox.date.getTime(), spring)).toBe(
    "2027 Autumn Equinox",
  );
  expect(name("south", september, term("2024 Autumn Equinox"))).toBe(
    "2027 Autumn Equinox",
  );
});
