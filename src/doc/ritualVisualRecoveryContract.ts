import { RITUAL_V2_LIMITS } from "./semanticV2";
/**
 * Opaque, non-authoritative recovery beside a last-valid semantic document.
 * Version 1 pins the ritualVisualV2Schema names/attributes and shared visual JSON
 * limits. A vocabulary/meaning change needs a new envelope version.
 * A failed restore blocks autosave until explicit recovery export/discard; never
 * replace this field by stale bytes paired with newer semantic content. Export
 * the JSON envelope, not a Blob/TextEncoder of editorJson alone: JSON escaping
 * preserves any retained lone UTF16 surrogate.
 */
export interface RitualVisualRecovery {
  readonly format: "magickli-ritual-visual-recovery";
  readonly version: 1;
  /** Do not render or submit this string without a separate restore boundary. */
  readonly editorJson: string;
}
export const RITUAL_VISUAL_RECOVERY_MAX_BYTES = RITUAL_V2_LIMITS.sourceBytes;
const fields = ["format", "version", "editorJson"];
const encoder = new TextEncoder();

/** Own only the envelope. Even malformed inner bytes are preserved for export. */
export function readRitualVisualRecovery(
  value: unknown,
): RitualVisualRecovery | null {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (
      keys.length !== fields.length ||
      keys.some((key) => typeof key !== "string" || !fields.includes(key))
    )
      return null;
    const record: Record<string, unknown> = {};
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, "value"))
        return null;
      record[key as string] = descriptor.value;
    }
    if (
      record.format !== "magickli-ritual-visual-recovery" ||
      record.version !== 1 ||
      typeof record.editorJson !== "string" ||
      record.editorJson.length > RITUAL_VISUAL_RECOVERY_MAX_BYTES ||
      encoder.encode(record.editorJson).byteLength >
        RITUAL_VISUAL_RECOVERY_MAX_BYTES
    )
      return null;
    return Object.freeze({
      format: "magickli-ritual-visual-recovery",
      version: 1,
      editorJson: record.editorJson,
    });
  } catch {
    return null;
  }
}
