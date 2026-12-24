import { isUuidV7 } from "../lib/ids";
import { isBoundedRitualSourceV2 } from "./ritualSourceIdentityContract";
import { isWellFormedRitualText } from "./ritualUnicode";

/** Saved TEXT-column value, delivered unchanged, with a caller-owned access load.
 * This snapshot confers no access and excludes unsaved drafts/pending requests.
 * Title is display metadata; viewerId is the viewing account, not ritual owner.
 */
export interface RitualUpgradePreviewInputV2 {
  readonly viewerId: string;
  /** Reset when the caller replaces or retires its authorized access/load owner. */
  readonly accessGeneration: string;
  readonly ritualId: string;
  readonly baseRevisionId: string;
  readonly baseVersion: number;
  readonly title: string;
  readonly storedSemanticV1Json: string;
}

function canonicalId(value: unknown): value is string {
  return isUuidV7(value) && value === value.toLowerCase();
}

/** Validate local identity/display data without implying authorization. */
export function isRitualUpgradePreviewScopeV2(
  input: RitualUpgradePreviewInputV2,
): boolean {
  return (
    canonicalId(input.viewerId) &&
    canonicalId(input.ritualId) &&
    canonicalId(input.baseRevisionId) &&
    Number.isSafeInteger(input.baseVersion) &&
    input.baseVersion >= 0 &&
    !Object.is(input.baseVersion, -0) &&
    typeof input.accessGeneration === "string" &&
    input.accessGeneration.length > 0 &&
    input.accessGeneration.length <= 128 &&
    !input.accessGeneration.includes("\0") &&
    isWellFormedRitualText(input.accessGeneration) &&
    typeof input.title === "string" &&
    input.title.length <= 500 &&
    !input.title.includes("\0") &&
    isWellFormedRitualText(input.title)
  );
}

/** Original export and preparation share the existing 4 MiB source envelope.
 * Well-formedness prevents Blob silently replacing lone surrogate code units.
 */
export function ritualUpgradePreviewSourceStatusV2(
  source: unknown,
): "ready" | "source-limit" | "invalid-text" {
  if (!isBoundedRitualSourceV2(source)) return "source-limit";
  return isWellFormedRitualText(source) ? "ready" : "invalid-text";
}

/** Capture primitives only; strings remain exact, immutable supplied values. */
export function captureRitualUpgradePreviewInputV2(
  input: RitualUpgradePreviewInputV2,
): RitualUpgradePreviewInputV2 {
  return Object.freeze({
    viewerId: input.viewerId,
    accessGeneration: input.accessGeneration,
    ritualId: input.ritualId,
    baseRevisionId: input.baseRevisionId,
    baseVersion: input.baseVersion,
    title: input.title,
    storedSemanticV1Json: input.storedSemanticV1Json,
  });
}

/** Render/export gate, including same-parent changes to the exact source/title. */
export function sameRitualUpgradePreviewInputV2(
  left: RitualUpgradePreviewInputV2,
  right: RitualUpgradePreviewInputV2,
): boolean {
  return (
    left.viewerId === right.viewerId &&
    left.accessGeneration === right.accessGeneration &&
    left.ritualId === right.ritualId &&
    left.baseRevisionId === right.baseRevisionId &&
    left.baseVersion === right.baseVersion &&
    left.title === right.title &&
    left.storedSemanticV1Json === right.storedSemanticV1Json
  );
}

/** A bounded, non-authoritative text view; never split a surrogate pair. */
export function ritualUpgradeProjectionPreviewV2(source: string): {
  text: string;
  truncated: boolean;
  bytes: number;
} {
  let end = Math.min(source.length, 32 * 1024);
  const last = source.charCodeAt(end - 1);
  if (end < source.length && last >= 0xd800 && last <= 0xdbff) end--;
  return {
    text: source.slice(0, end),
    truncated: end < source.length,
    bytes: new TextEncoder().encode(source).byteLength,
  };
}
