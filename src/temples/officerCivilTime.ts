import { DateTime, IANAZone } from "luxon";
import { isOfficerTimeZone } from "./officerCommands";

/** Exact command-compatible UTC instant and an integer historical UTC offset. */
export interface OfficerCivilChoice {
  instant: string;
  offsetSeconds: number;
}

type Refusal = {
  ok: false;
  code:
    | "INVALID_ZONE"
    | "INVALID_CIVIL_TIME"
    | "INVALID_CHOICE"
    | "NONEXISTENT_TIME"
    | "UNSUPPORTED_INSTANT";
};
/** Repeated local times require one of the returned exact UTC strings. */
export type OfficerCivilTimeResult =
  | { ok: true; value: OfficerCivilChoice }
  | Refusal
  | {
      ok: false;
      code: "AMBIGUOUS_TIME";
      choices: readonly OfficerCivilChoice[];
    };
/** An existing instant's input retains milliseconds and its side of a repeated time. */
export type OfficerCivilInputResult =
  | { ok: true; civil: string; chosenInstant?: string }
  | Refusal;

const civilPattern =
  /^(?!0000)([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]{1,3}))?)?$/;
const instantPattern =
  /^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const units = [
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "second",
  "millisecond",
] as const;
type CivilFields = Record<(typeof units)[number], number>;
const refuse = (code: Refusal["code"]): Refusal => ({ ok: false, code });
const options = {
  locale: "en",
  numberingSystem: "latn",
  outputCalendar: "gregory",
};
const matches = (time: DateTime, fields: CivilFields) =>
  time.isValid && units.every((unit) => time[unit] === fields[unit]);
function commandInstant(milliseconds: number): string | null {
  if (!Number.isSafeInteger(milliseconds)) return null;
  const date = new Date(milliseconds);
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? date.toISOString() : null;
}
function namedZone(value: unknown): IANAZone | null {
  if (!isOfficerTimeZone(value)) return null;
  // Pass a Zone object: Luxon must not interpret a name as its device/default zone.
  const zone = IANAZone.create(value);
  return zone.isValid ? zone : null;
}

/**
 * Resolve exact local fields in an explicit named zone, never the device zone.
 * Refuse DST gaps and require a canonical UTC choice for folds. A stale choice
 * is refused even after the edited local time becomes unambiguous. The caller
 * must clear it on a civil/zone edit and revalidate on the server before saving.
 * This supplies no authorization, interval ordering or roster expiry decision.
 */
export function resolveOfficerCivilTime(input: {
  civil: unknown;
  timeZone: unknown;
  chosenInstant?: unknown;
}): OfficerCivilTimeResult {
  const zone = namedZone(input.timeZone);
  if (!zone) return refuse("INVALID_ZONE");
  const match =
    typeof input.civil === "string" && civilPattern.exec(input.civil);
  if (!match) return refuse("INVALID_CIVIL_TIME");
  const fields: CivilFields = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6] ?? 0),
    millisecond: Number((match[7] ?? "0").padEnd(3, "0")),
  };
  // Construct a UTC anchor without Date.UTC's special handling of years 0–99,
  // or Luxon's current-clock defaults. Round-trip to reject normalized overflow.
  const anchor = new Date(0);
  anchor.setUTCFullYear(fields.year, fields.month - 1, fields.day);
  anchor.setUTCHours(
    fields.hour,
    fields.minute,
    fields.second,
    fields.millisecond,
  );
  const localAsUtcMs = anchor.getTime();
  try {
    const utc = DateTime.fromMillis(localAsUtcMs, { ...options, zone: "UTC" });
    if (!matches(utc, fields)) return refuse("INVALID_CIVIL_TIME");
    const chosen = input.chosenInstant;
    if (
      chosen !== undefined &&
      (typeof chosen !== "string" ||
        !instantPattern.test(chosen) ||
        commandInstant(Date.parse(chosen)) !== chosen)
    )
      return refuse("INVALID_CHOICE");
    const local = utc.setZone(zone, { keepLocalTime: true });
    if (!Number.isSafeInteger(local.toMillis()))
      return refuse("UNSUPPORTED_INSTANT");
    // Include the date: some zones have skipped a whole day.
    if (!matches(local, fields)) return refuse("NONEXISTENT_TIME");
    const candidates = local.getPossibleOffsets();
    const choices: OfficerCivilChoice[] = [];
    for (const candidate of candidates) {
      if (!matches(candidate, fields)) return refuse("UNSUPPORTED_INSTANT");
      const milliseconds = candidate.toMillis();
      const instant = commandInstant(milliseconds);
      const offsetSeconds = (localAsUtcMs - milliseconds) / 1000;
      if (!instant || !Number.isSafeInteger(offsetSeconds))
        return refuse("UNSUPPORTED_INSTANT");
      if (!choices.some((choice) => choice.instant === instant))
        choices.push({ instant, offsetSeconds });
    }
    choices.sort((a, b) =>
      a.instant < b.instant ? -1 : a.instant > b.instant ? 1 : 0,
    );
    if (!choices.length) return refuse("UNSUPPORTED_INSTANT");
    if (chosen !== undefined) {
      const value = choices.find((choice) => choice.instant === chosen);
      return value ? { ok: true, value } : refuse("INVALID_CHOICE");
    }
    return choices.length === 1
      ? { ok: true, value: choices[0] }
      : { ok: false, code: "AMBIGUOUS_TIME", choices };
  } catch {
    // Luxon's global throwOnInvalid must not turn invalid form input into a throw.
    return refuse("INVALID_CIVIL_TIME");
  }
}

/** Format without rounding; return a selection token only for a repeated local time. */
export function officerCivilInputForInstant(
  instantMs: unknown,
  timeZone: unknown,
): OfficerCivilInputResult {
  const zone = namedZone(timeZone);
  if (!zone) return refuse("INVALID_ZONE");
  if (typeof instantMs !== "number" || !commandInstant(instantMs))
    return refuse("UNSUPPORTED_INSTANT");
  try {
    const local = DateTime.fromMillis(instantMs, { ...options, zone });
    if (!local.isValid || local.year < 1 || local.year > 9999)
      return refuse("UNSUPPORTED_INSTANT");
    const civil = local.toISO({
      includeOffset: false,
      suppressSeconds: false,
      suppressMilliseconds: false,
    });
    if (!civil) return refuse("UNSUPPORTED_INSTANT");
    const result = resolveOfficerCivilTime({ civil, timeZone });
    const original = commandInstant(instantMs)!;
    if (result.ok)
      return result.value.instant === original
        ? { ok: true, civil }
        : refuse("UNSUPPORTED_INSTANT");
    if (result.code === "AMBIGUOUS_TIME")
      return result.choices.some((choice) => choice.instant === original)
        ? { ok: true, civil, chosenInstant: original }
        : refuse("UNSUPPORTED_INSTANT");
    return refuse("UNSUPPORTED_INSTANT");
  } catch {
    return refuse("UNSUPPORTED_INSTANT");
  }
}
