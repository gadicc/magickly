import "server-only";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readRitualReaderV2 } from "./ritualReaderV2";
import { isWellFormedRitualText } from "./ritualUnicode";
import { RITUAL_V2_LIMITS } from "./semanticV2";

/** Exact verified stored bytes; neither prepared reading state nor authorization. */
export interface SelectedRitualV2Bytes {
  readonly contentJson: string;
  readonly contentSha256: string;
}

/** Validate original UTF-8 and grammar; the caller must authorize the selected row. */
export function decodeSelectedRitualV2Bytes(
  contentJson: unknown,
  contentSha256: unknown,
): SelectedRitualV2Bytes | null {
  if (
    typeof contentJson !== "string" ||
    typeof contentSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(contentSha256) ||
    contentJson.length > RITUAL_V2_LIMITS.sourceBytes ||
    !isWellFormedRitualText(contentJson) ||
    Buffer.byteLength(contentJson, "utf8") > RITUAL_V2_LIMITS.sourceBytes
  )
    return null;
  const actual = createHash("sha256").update(contentJson, "utf8").digest("hex");
  if (actual !== contentSha256 || !readRitualReaderV2(contentJson)) return null;
  return { contentJson, contentSha256 };
}
