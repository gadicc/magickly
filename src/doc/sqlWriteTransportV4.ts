import { isWellFormedRitualText } from "./ritualUnicode";
import {
  SQL_RITUAL_WRITE_SOURCE_UTF8_BYTES,
  SQL_RITUAL_WRITE_TITLE_UTF16_UNITS,
  type SqlRitualWriteRequest,
} from "./sqlWriteContract";

/** Explicit same-origin transport negotiation, never permission to write. */
export const SQL_V4_WRITE_HEADER = "X-Magickli-Sql-Write-Version";
export const SQL_V4_SOURCE_UTF8_BYTES = SQL_RITUAL_WRITE_SOURCE_UTF8_BYTES;
export const SQL_V4_TITLE_UTF16_UNITS = SQL_RITUAL_WRITE_TITLE_UTF16_UNITS;
// Valid JSON source has no raw C0 except TAB/LF/CR. Those and quotes/backslashes
// expand at most 2x in its outer JSON string; well-formed Unicode stays UTF8.
// A title can expand 6x per UTF16 unit. Fixed keys, canonical UUIDs, scope and
// safe-integer fields fit below the final 1024-byte structural allowance.
export const SQL_V4_WRITE_REQUEST_BYTES =
  2 * SQL_V4_SOURCE_UTF8_BYTES + 6 * SQL_V4_TITLE_UTF16_UNITS + 1024;

/** Measure the exact immutable envelope without altering its request. Call
 * before first persistence and on every send, including stored retries. Current
 * candidate validation supplies the valid-JSON source invariant; frozen readers
 * remain independent of current transport/compiler rules. Never lower these live
 * limits below record-v1 source budgets or record-v2's 500-unit title budget
 * while those retained requests remain supported. */
export function serializeSqlWriteV4(
  request: SqlRitualWriteRequest,
): string | null {
  try {
    if (
      request.version !== 4 ||
      typeof request.source !== "string" ||
      !isWellFormedRitualText(request.source) ||
      request.source.includes("\0") ||
      new TextEncoder().encode(request.source).byteLength >
        SQL_V4_SOURCE_UTF8_BYTES ||
      (request.title !== undefined &&
        (typeof request.title !== "string" ||
          !isWellFormedRitualText(request.title) ||
          request.title.includes("\0") ||
          request.title.length > SQL_V4_TITLE_UTF16_UNITS))
    )
      return null;
    const body = JSON.stringify(request);
    return new TextEncoder().encode(body).byteLength <=
      SQL_V4_WRITE_REQUEST_BYTES
      ? body
      : null;
  } catch {
    return null;
  }
}
