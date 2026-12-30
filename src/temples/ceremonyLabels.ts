import {
  hasVisibleRitualText,
  isWellFormedRitualText,
} from "../doc/ritualUnicode";

export const CEREMONY_LABEL_MAX_LENGTH = 120;
// Same explicit non-NUL ranges in JavaScript and PostgreSQL ARE; TEXT rejects NUL itself.
export const CEREMONY_LABEL_CONTROL_PATTERN = String.raw`[\u0001-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]`;
const controls = new RegExp(CEREMONY_LABEL_CONTROL_PATTERN, "u");

/** Own a canonical optional event label, never repair or infer human input. */
export function isCeremonyLabel(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === "string" &&
      value.length <= CEREMONY_LABEL_MAX_LENGTH &&
      value === value.trim() &&
      !value.includes("\0") &&
      !controls.test(value) &&
      isWellFormedRitualText(value) &&
      hasVisibleRitualText(value))
  );
}
