import "server-only";
import { createHash } from "node:crypto";
import { decodeSelectedRitualV2Bytes } from "./selectedRitualV2Bytes";

/** Verified original public output, without prepared profiles or source history. */
export interface PublicReadingV2Bytes {
  readonly contentJson: string;
  readonly contentSha256: string;
}

/**
 * Validate exact stored UTF-8 before public presentation. Never normalize JSON
 * or retain the prepared profile; callers separately authorize its selected row.
 */
export function decodePublicV2(
  contentJson: unknown,
  contentSha256: unknown,
): PublicReadingV2Bytes | null {
  return decodeSelectedRitualV2Bytes(contentJson, contentSha256);
}

/** Already-authorized selected identity; this digest never grants access. */
export interface PublicReadingIdentity {
  readonly ritualId: string;
  readonly artifactId: string;
  readonly contentSha256: string;
}

/** Opaque remount key; timestamp-bearing database identities stay server-side. */
export function publicReadingGeneration({
  ritualId,
  artifactId,
  contentSha256,
}: PublicReadingIdentity): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "magickli/public-reading-generation",
        1,
        "profile2",
        ritualId,
        "artifact",
        artifactId,
        contentSha256,
      ]),
      "utf8",
    )
    .digest("hex");
}
