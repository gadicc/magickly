import { parseUniqueRitualJson } from "./ritualJson";
import { parseRitualPugV2, printRitualPugV2 } from "./ritualPugV2";
import { readRitualReaderV2 } from "./ritualReaderV2";
import { isBoundedRitualSourceV2 } from "./ritualSourceIdentityContract";
import { isWellFormedRitualText } from "./ritualUnicode";
import type { RitualSemanticDocument } from "./semantic";
import {
  parseRitualSemanticV2Json,
  RITUAL_V2_LIMITS,
  semanticV2ToJrt,
} from "./semanticV2";
import {
  semanticV2BaseToJrt,
  validateRitualSemanticV2Base,
} from "./semanticV2Base";

/** Bounded preparation failures; source text and compiler diagnostics never escape. */
export type RitualUpgradeV2Failure =
  | "invalid-input"
  | "source-limit"
  | "invalid-json"
  | "json-budget"
  | "invalid-v1"
  | "not-representable"
  | "save-limit"
  | "preview-limit"
  | "preview-unavailable";

/** Strings only: the caller owns revision binding, review and all draft/pending gates. */
export type RitualUpgradeV2Result =
  | Readonly<{
      status: "prepared";
      documentJson: string;
      sourcePreview: string;
    }>
  | Readonly<{ status: RitualUpgradeV2Failure }>;

// SQL-v4 persists semantic JSON, not the Pug projection. Match sqlWrites and
// RitualEditorHostSessionV2.publishCapture without importing the server graph.
const savedSourceBytes = 1024 * 1024;
const encoder = new TextEncoder();
const refuse = (status: RitualUpgradeV2Failure): RitualUpgradeV2Result =>
  Object.freeze({ status });

/** Same value/depth counting as the private V2 walker, before recursive work. */
function withinJsonBudget(value: unknown): boolean {
  const pending = [{ value, depth: 0 }];
  let visited = 0;
  while (pending.length) {
    const next = pending.pop()!;
    if (
      ++visited > RITUAL_V2_LIMITS.jsonNodes ||
      next.depth > RITUAL_V2_LIMITS.jsonDepth
    )
      return false;
    if (next.value && typeof next.value === "object") {
      if (
        Array.isArray(next.value) &&
        visited + pending.length + next.value.length >
          RITUAL_V2_LIMITS.jsonNodes
      )
        return false;
      const children = Object.values(next.value);
      if (
        visited + pending.length + children.length >
        RITUAL_V2_LIMITS.jsonNodes
      )
        return false;
      for (const child of children)
        pending.push({ value: child, depth: next.depth + 1 });
    }
  }
  return true;
}

/** Ordered arrays/exact own keys; unlike JSON bytes, this distinguishes -0. */
function sameData(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    !left ||
    !right ||
    typeof left !== "object" ||
    typeof right !== "object" ||
    Array.isArray(left) !== Array.isArray(right)
  )
    return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) =>
        Object.hasOwn(right, key) &&
        sameData(
          (left as Record<string, unknown>)[key],
          (right as Record<string, unknown>)[key],
        ),
    )
  );
}

/** Only validated JSON data reaches this serializer; no callable toJSON/getters. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}

/**
 * Prepare a literal, lossless format upgrade for explicit review. The owned
 * base adapter intentionally consumes version ONE only; never change that check.
 * SQL-v4's authority is documentJson; sourcePreview is only an editor projection.
 * No phrases, pronouns, IDs, fallbacks, revisions or recovery rows are rewritten.
 * A caller must pin the exact original source/revision and resolve/preserve its
 * old drafts and pending requests before committing the reviewed new document.
 */
export function prepareRitualUpgradeV2(source: unknown): RitualUpgradeV2Result {
  if (typeof source !== "string") return refuse("invalid-input");
  if (!isBoundedRitualSourceV2(source)) return refuse("source-limit");
  if (!isWellFormedRitualText(source)) return refuse("invalid-json");
  let parsed: unknown;
  try {
    parsed = parseUniqueRitualJson(source);
  } catch (error) {
    return refuse(error instanceof RangeError ? "json-budget" : "invalid-json");
  }
  if (!withinJsonBudget(parsed)) return refuse("json-budget");
  if (validateRitualSemanticV2Base(parsed).length) return refuse("invalid-v1");
  const original = parsed as RitualSemanticDocument;
  let documentJson: string;
  try {
    // Spread/FromEntries define own data properties; neither invokes __proto__.
    // Base validation has already refused forbidden keys in the original JSON.
    documentJson = canonical({ ...original, version: 2 });
  } catch {
    return refuse("json-budget");
  }
  if (!isBoundedRitualSourceV2(documentJson)) return refuse("json-budget");
  const candidate = parseRitualSemanticV2Json(documentJson);
  if (!candidate || !sameData(original, { ...candidate, version: 1 }))
    return refuse("not-representable");
  try {
    const oldReader = semanticV2BaseToJrt(original);
    const profile = semanticV2ToJrt(candidate);
    const { version, locale, participantFallbacks, ...reader } = profile;
    // Compare whole roots, removing only these exact empty/default V2 fields.
    // Structural equality retains nested undefined keys and distinguishes -0.
    if (
      version !== 2 ||
      locale !== "en" ||
      Object.keys(participantFallbacks).length ||
      !sameData(oldReader, reader)
    )
      return refuse("not-representable");
    // Opaque legacy JRT can contain more reader nodes than its one semantic atom.
    // Equal old/new bytes alone do not prove the stricter V2 reader can use them.
    const serializedProfile = canonical(profile);
    if (
      !sameData(
        readRitualReaderV2(serializedProfile),
        JSON.parse(serializedProfile),
      )
    )
      return refuse("not-representable");
  } catch {
    return refuse("not-representable");
  }
  if (
    documentJson.length > savedSourceBytes ||
    encoder.encode(documentJson).byteLength > savedSourceBytes
  )
    return refuse("save-limit");
  try {
    const sourcePreview = printRitualPugV2(candidate);
    if (!isBoundedRitualSourceV2(sourcePreview)) return refuse("preview-limit");
    if (!sameData(candidate, parseRitualPugV2(sourcePreview)))
      return refuse("preview-unavailable");
    return Object.freeze({ status: "prepared", documentJson, sourcePreview });
  } catch {
    return refuse("preview-unavailable");
  }
}
