import { isWellFormedRitualText } from "./ritualUnicode";

/** SQL-compatible title text, without a size or display policy. Unicode
 * noncharacters are valid text; only NUL and lone surrogates are excluded. */
export function isRitualTitleTextV2(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    isWellFormedRitualText(value)
  );
}

/** Title accepted by a normal V2 Save and fresh upgrade/editor base. Draft
 * recovery intentionally has looser limits so invalid live input is retained.
 * Keep at least record-v2's 500-unit range while its recovery rows are supported. */
export function usableRitualTitleV2(value: unknown): value is string {
  return isRitualTitleTextV2(value) && value.length <= 500;
}
