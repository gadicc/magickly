import { canonicalRole } from "./ritualRoles";
import { parseVisualV2Json } from "./ritualVisualV2Json";
import type { JsonValue } from "./semantic";
import { RITUAL_V2_LIMITS } from "./semanticV2";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const token = (value: unknown) =>
  `\u2068${typeof value === "string" ? value : ""}\u2069`;
const blockTags = new Set([
  "note",
  "task",
  "title",
  "summary",
  "li",
  "todo",
  "footnote",
  "footnotes",
  "ul",
  "ol",
]);

/** Authored fallback words, never the source editor's decoration or instructions. */
export function ritualVisualV2InlineFallback(
  tag: string,
  attrs: Record<string, JsonValue>,
): string | undefined {
  if (tag === "message")
    return record(attrs.message) && typeof attrs.message.fallback === "string"
      ? attrs.message.fallback
      : "";
  if (tag === "person")
    return token(
      typeof attrs.role === "string" ? canonicalRole(attrs.role) : "",
    );
  if (tag === "var") return token(attrs.name);
  if (tag === "grade")
    return typeof attrs.grade === "string" ? attrs.grade : "";
  if (tag === "br") return "\n";
  if (tag === "emptyText") return "";
  return undefined;
}

/**
 * Flatten a preserved semantic block to plain authored wording for foreign
 * clipboard clients. This is not runtime materialization or migration: roles
 * stay neutral tokens and messages use their authored fallback. Hall/legacy
 * subtrees and non-rendering declarations/comments are deliberately opaque.
 */
function sourceOnlyFallback(raw: unknown): string {
  try {
    const input: unknown = parseVisualV2Json(raw);
    let count = 0;
    const text = (value: unknown, depth: number): string => {
      if (
        ++count > RITUAL_V2_LIMITS.semanticNodes ||
        depth > RITUAL_V2_LIMITS.semanticDepth
      )
        throw Error("Fallback envelope exceeded");
      if (!record(value)) return "";
      if (value.kind === "text")
        return typeof value.text === "string" ? value.text : "";
      if (value.kind !== "element" || typeof value.tag !== "string") return "";
      const attrs = record(value.attrs) ? value.attrs : {};
      if (
        ["gdHall", "declareParticipant", "declareVar", "option"].includes(
          value.tag,
        )
      )
        return "";
      const inline = ritualVisualV2InlineFallback(
        value.tag,
        attrs as Record<string, JsonValue>,
      );
      if (inline !== undefined) return inline;
      if (value.tag === "img")
        return typeof attrs.alt === "string" ? attrs.alt : "";
      if (value.tag === "hr") return "\n";
      const content = Array.isArray(value.children)
        ? value.children.map((child) => text(child, depth + 1)).join("")
        : value.tag === "title" && typeof attrs.text === "string"
          ? attrs.text
          : "";
      const summary =
        value.tag === "summary" && typeof attrs.summary === "string"
          ? `${attrs.summary}\n`
          : "";
      return summary + content + (blockTags.has(value.tag) ? "\n" : "");
    };
    return text(input, 0).trimEnd();
  } catch {
    return "";
  }
}

/** Non-rendering/configuration atoms contribute no editor label to a flattened paste. */
export function ritualVisualV2AtomFallback(
  tag: string,
  attrs: Record<string, JsonValue>,
  raw: unknown,
): string {
  if (tag === "sourceOnly") return sourceOnlyFallback(raw);
  if (tag === "img") return typeof attrs.alt === "string" ? attrs.alt : "";
  if (tag === "hr") return "\n";
  return "";
}
