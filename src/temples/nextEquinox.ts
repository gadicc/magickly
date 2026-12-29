import "server-only";
import { Seasons } from "astronomy-engine";

/** A name hint for a new term, never an installation date. */
export function nextEquinox(now: number) {
  const year = new Date(now).getUTCFullYear();
  const { mar_equinox, sep_equinox } = Seasons(year);
  if (now < mar_equinox.date.getTime()) return { year, march: true };
  if (now < sep_equinox.date.getTime()) return { year, march: false };
  return { year: year + 1, march: true };
}
