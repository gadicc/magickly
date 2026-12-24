import { parseUniqueRitualJson } from "./ritualJson";
import { isWellFormedRitualText } from "./ritualUnicode";
import { RITUAL_V2_LIMITS } from "./semanticV2";

/** Own bounded editor JSON before any mutation or JSON reserialization can alter its values. */
export function parseVisualV2Json(source: unknown): unknown {
  if (
    typeof source !== "string" ||
    source.length > RITUAL_V2_LIMITS.sourceBytes ||
    !isWellFormedRitualText(source) ||
    new TextEncoder().encode(source).byteLength > RITUAL_V2_LIMITS.sourceBytes
  )
    throw new TypeError("Invalid visual JSON envelope");
  const value: unknown = parseUniqueRitualJson(source);
  let count = 0;
  const visit = (entry: unknown, depth: number) => {
    if (
      ++count > RITUAL_V2_LIMITS.jsonNodes ||
      depth > RITUAL_V2_LIMITS.jsonDepth ||
      (typeof entry === "number" && !Number.isFinite(entry)) ||
      (typeof entry === "string" && !isWellFormedRitualText(entry))
    )
      throw new TypeError("Invalid visual JSON value");
    if (entry && typeof entry === "object")
      for (const [key, child] of Object.entries(entry)) {
        if (key === "__proto__" || !isWellFormedRitualText(key))
          throw new TypeError("Invalid visual JSON key");
        visit(child, depth + 1);
      }
  };
  visit(value, 0);
  return value;
}

/** JSON.stringify normally changes nonfinite numbers to null; fail before that lossy conversion. */
export function stringifyVisualV2Json(value: unknown): string {
  const source = JSON.stringify(value, (_key, entry) => {
    if (typeof entry === "number" && !Number.isFinite(entry))
      throw new TypeError("Invalid visual JSON number");
    return entry;
  });
  if (typeof source !== "string")
    throw new TypeError("Invalid visual JSON value");
  return source;
}
