import "server-only";
import type { RitualMessageV1 } from "./ritualMessage";
import { readRitualReaderV2 } from "./ritualReaderV2";

declare const publicProjection: unique symbol;
/** Presentation bytes only; never replace an original artifact/hash pair with these. */
export type PublicRitualV2Json = string & {
  readonly [publicProjection]: true;
};

/** Changing identity allocation requires a new public reading session key. */
export const PUBLIC_RITUAL_V2_PROJECTION_VERSION = 1;

/** Audited JRT renderers ignore both row metadata fields; span spreads them instead. */
export const PUBLIC_IGNORED_ROW_ID_TYPES = Object.freeze([
  "cursor",
  "div",
  "h1",
  "p",
  "node",
  "text",
  "a",
  "b",
  "i",
  "br",
  "img",
  "ul",
  "ol",
  "li",
  "hr",
  "stylesheet",
  "note",
  "task",
  "title",
  "todo",
  "var",
  "declareVar",
  "summary",
  "footnote",
  "footnotes",
  "grade",
]);
const ignored = new Set<string>(PUBLIC_IGNORED_ROW_ID_TYPES);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Minimize public page identities after original-byte authorization/verification.
 * Authored DOM attributes, literals, locators and unknown legacy data stay intact.
 * Validate before rewriting so duplicate or invalid original IDs cannot be blessed.
 */
export function projectPublicRitualV2(
  source: unknown,
): PublicRitualV2Json | null {
  const profile = readRitualReaderV2(source);
  if (!profile) return null;
  try {
    const copy = structuredClone(profile);
    let sequence = 0;
    const identity = () => `Public${String(sequence++).padStart(10, "0")}`;
    const visit = (node: unknown, hall = false) => {
      if (!record(node)) return;
      const inHall = hall || node.type === "gdHall";
      if (inHall || (typeof node.type === "string" && ignored.has(node.type))) {
        // HallNode IDs are ignored by the fixed app art and SVG resolver, too.
        delete node.id;
        delete node._id;
      }
      if (!inHall && (node.type === "person" || node.type === "message")) {
        node.referenceId = identity();
        if (node.type === "message") {
          const message = node.message as RitualMessageV1;
          const patterns =
            message.model.type === "message"
              ? [message.model.pattern]
              : message.model.variants.map((variant) => variant.value);
          for (const pattern of patterns)
            for (const part of pattern) {
              if (
                typeof part === "string" ||
                part.type !== "markup" ||
                part.kind === "close"
              )
                continue;
              const id = part.options?.["u:id"];
              if (id?.type !== "literal") return false;
              id.value = identity();
            }
        }
        return true;
      }
      if (Array.isArray(node.children))
        for (const child of node.children)
          if (visit(child, inHall) === false) return false;
      return true;
    };
    for (const child of copy.children) if (visit(child) === false) return null;
    // Canonical serialization can grow exponent-form legacy numbers: keep budgets.
    const json = JSON.stringify(copy);
    return readRitualReaderV2(json) ? (json as PublicRitualV2Json) : null;
  } catch {
    return null;
  }
}
