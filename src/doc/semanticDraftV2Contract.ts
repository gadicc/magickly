import { isUuidV7 } from "../lib/ids";
import {
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";
import { isWellFormedRitualText } from "./ritualUnicode";
import {
  type RitualVisualRecovery,
  readRitualVisualRecovery,
} from "./ritualVisualRecoveryContract";
import type { SemanticDraft } from "./semanticDraft";
import { parseRitualSemanticV2Json } from "./semanticV2";
import type { SqlRitualWriteRequest } from "./sqlWriteContract";

/** Separate v2 recovery payload; the store and dialect select the document format. */
export interface SemanticDraftV2
  extends Omit<SemanticDraft, "sourceDialect" | "pending"> {
  sourceDialect: "pug-v2";
  /** Newest Visual state. Dirty Source coexists only in an explicit surface
   * conflict; reload locks editing until recovery, preserving both forms.
   */
  visualRecovery?: RitualVisualRecovery;
  /** Sorted LF/UTF16 offsets captured atomically with sourceBuffer. Missing and [] both mean no hints. */
  sourceIdentities?: readonly RitualSourceIdentity[];
  pending: Readonly<
    Extract<SqlRitualWriteRequest, { kind: "save" }> & { version: 4 }
  > | null;
}

const draftFields = [
  "ownerId",
  "ritualId",
  "baseRevisionId",
  "baseVersion",
  "title",
  "documentJson",
  "sourceBuffer",
  "sourceDialect",
  "sourceDirty",
  "sourceConflict",
  "pending",
  "updatedAt",
];
const requestFields = [
  "version",
  "operationId",
  "expectedActorId",
  "kind",
  "ritualId",
  "expectedRevisionId",
  "expectedVersion",
  "source",
];
const encoder = new TextEncoder();
function data(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      return (
        typeof key === "string" &&
        descriptor.enumerable &&
        Object.hasOwn(descriptor, "value")
      );
    })
  );
}
function fields(
  value: Record<string, unknown>,
  required: string[],
  optional: string[] = [],
) {
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every(
      (key) => required.includes(key) || optional.includes(key),
    )
  );
}
function id(value: unknown): value is string {
  return isUuidV7(value) && value === value.toLowerCase();
}
function integer(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    !Object.is(value, -0)
  );
}
function bounded(value: unknown, bytes: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= bytes &&
    encoder.encode(value).byteLength <= bytes
  );
}

/**
 * Validate a retained v2 draft without parsing, repairing or replacing its source
 * buffer or pending request. Unsupported payloads remain available for download.
 */
export function readSemanticDraftV2(
  value: unknown,
  ownerId: string,
  ritualId: string,
): SemanticDraftV2 | null {
  try {
    if (
      !data(value) ||
      !fields(value, draftFields, ["sourceIdentities", "visualRecovery"]) ||
      !id(value.ownerId) ||
      value.ownerId !== ownerId ||
      !id(value.ritualId) ||
      value.ritualId !== ritualId ||
      !id(value.baseRevisionId) ||
      !integer(value.baseVersion) ||
      !integer(value.updatedAt) ||
      !bounded(value.title, 40_000) ||
      !bounded(value.sourceBuffer, 4 * 1024 * 1024) ||
      typeof value.sourceDirty !== "boolean" ||
      typeof value.sourceConflict !== "boolean" ||
      value.sourceDialect !== "pug-v2" ||
      !parseRitualSemanticV2Json(value.documentJson)
    )
      return null;
    const hasRecovery = Object.hasOwn(value, "visualRecovery");
    const recovery = hasRecovery
      ? readRitualVisualRecovery(value.visualRecovery)
      : undefined;
    if (
      hasRecovery &&
      (!recovery || (value.sourceDirty && !value.sourceConflict))
    )
      return null;
    const hasIdentities = Object.hasOwn(value, "sourceIdentities");
    const identities = hasIdentities
      ? readRitualSourceIdentities(
          value.sourceIdentities,
          value.sourceBuffer.replace(/\r\n?/g, "\n").length,
        )
      : undefined;
    if (hasIdentities && !identities) return null;
    if (value.pending !== null) {
      const pending = value.pending;
      if (
        !data(pending) ||
        !fields(pending, requestFields, ["title"]) ||
        pending.version !== 4 ||
        pending.kind !== "save" ||
        !id(pending.operationId) ||
        pending.expectedActorId !== ownerId ||
        pending.ritualId !== ritualId ||
        pending.expectedRevisionId !== value.baseRevisionId ||
        pending.expectedVersion !== value.baseVersion ||
        !bounded(pending.source, 1024 * 1024) ||
        !parseRitualSemanticV2Json(pending.source) ||
        (Object.hasOwn(pending, "title") &&
          (typeof pending.title !== "string" ||
            pending.title.length > 500 ||
            pending.title.includes("\0") ||
            !isWellFormedRitualText(pending.title)))
      )
        return null;
    }
    const owned = structuredClone(value) as unknown as SemanticDraftV2;
    if (identities) owned.sourceIdentities = identities;
    if (recovery) owned.visualRecovery = recovery;
    // Save requests contain only primitive fields, including their exact source
    // string. Freeze that snapshot independently of editable recovery fields.
    if (owned.pending) Object.freeze(owned.pending);
    return owned;
  } catch {
    return null;
  }
}
