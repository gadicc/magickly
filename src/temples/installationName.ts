import type { nextEquinox } from "./nextEquinox";
import type { OfficerAdminSnapshot } from "./officerRead";
import type { Hemisphere } from "./sql";

export interface InstallationNaming {
  hemisphere: Hemisphere;
  upcoming: ReturnType<typeof nextEquinox>;
}

function normalizedLabel(label: string) {
  return label
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(" fall equinox", " autumn equinox");
}

/** Follow the active term's naming sequence even when the installation
 * took place on a different day. Never edit a saved label or set dates. */
export function suggestInstallationName(
  {
    history,
    serverTimeMs,
  }: Pick<OfficerAdminSnapshot, "history" | "serverTimeMs">,
  { hemisphere, upcoming }: InstallationNaming,
) {
  const north = hemisphere === "north";
  const current = history.terms.find(
    (term) =>
      term.voidedAtMs === undefined &&
      term.startsAtMs <= serverTimeMs &&
      (term.endsAtMs === null || serverTimeMs < term.endsAtMs),
  );
  const named =
    current &&
    normalizedLabel(current.label).match(/^(\d{4}) (spring|autumn) equinox$/);
  let { year, march } = upcoming;
  if (named) {
    const spring = named[2] === "spring";
    // A September term is followed by March in the next calendar year.
    march = spring !== north;
    year = Number(named[1]) + (march ? 1 : 0);
    // Allow a late installation at the most recent equinox. If even
    // that equinox has passed the suggestion, use the upcoming one.
    const previousYear = upcoming.year - (upcoming.march ? 1 : 0);
    if (
      year < previousYear ||
      (year === previousYear && march && upcoming.march)
    ) {
      ({ year, march } = upcoming);
    }
  }
  const season = march === north ? "Spring" : "Autumn";
  const label = `${year} ${season} Equinox`;
  return history.terms.some(
    (term) =>
      term.voidedAtMs === undefined &&
      normalizedLabel(term.label) === label.toLowerCase(),
  )
    ? ""
    : label;
}
