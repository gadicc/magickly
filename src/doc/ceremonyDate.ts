/** Display-only date text. UTC fallback never changes the immutable ceremony zone or selection. */
export interface CeremonyDateText {
  readonly text: string | null;
  readonly usedUtc: boolean;
}
/** New IANA zones may be unknown to an older browser. Formatting must never trigger reader recovery. */
export function formatCeremonyDate(
  instantMs: number,
  timeZone: string,
  locale: string,
): CeremonyDateText {
  try {
    const date = new Date(instantMs);
    if (!Number.isFinite(date.getTime())) return { text: null, usedUtc: false };
    const format = (zone: string) =>
      new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: zone,
      }).format(date);
    try {
      return { text: format(timeZone), usedUtc: false };
    } catch {
      try {
        return { text: format("UTC"), usedUtc: true };
      } catch {
        const iso = date.toISOString().replace("T", " ");
        return {
          text: iso.endsWith(":00.000Z")
            ? iso.replace(/:00\.000Z$/, " UTC")
            : iso.replace(/Z$/, " UTC"),
          usedUtc: true,
        };
      }
    }
  } catch {
    return { text: null, usedUtc: false };
  }
}
