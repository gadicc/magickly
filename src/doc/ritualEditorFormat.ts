import {
  parseRitualPugV2,
  printRitualPugV2,
  RITUAL_PUG_V2_HEADER,
} from "./ritualPugV2";
import {
  detectRitualSourceDialect,
  parseRitualSource,
  printRitualSource,
  type RitualSourceDialect,
} from "./ritualSource";
import { isWellFormedRitualText } from "./ritualUnicode";
import { type RitualSemanticNode, validateRitualSemantic } from "./semantic";
import { parseRitualSemanticV2Json, RITUAL_V2_LIMITS } from "./semanticV2";

/** Mutable editor state; serialization must pass its explicit version's validator. */
export interface RitualEditorDocument {
  format: "magickli-ritual";
  version: 1 | 2;
  nodes: RitualSemanticNode[];
}

/** A version-2 projection never travels through the legacy dialect entrypoints. */
export type RitualEditorSourceDialect = RitualSourceDialect | "pug-v2";

/** Identify explicit source headers without guessing the meaning of a broken buffer. */
export function detectRitualEditorDialect(
  source: string,
): RitualEditorSourceDialect | null {
  if (source.split(/\r\n?|\n/, 1)[0] === RITUAL_PUG_V2_HEADER) return "pug-v2";
  return detectRitualSourceDialect(source);
}

/**
 * Read owned mutable editor JSON only for the requested format. This does not
 * migrate documents or recover/retag pending requests. Both formats have the
 * bounded editor input limit; v1 then retains its existing semantic validator.
 */
export function readRitualEditorDocument(
  source: unknown,
  version: 1 | 2,
): RitualEditorDocument | null {
  if (version === 2) {
    const document = parseRitualSemanticV2Json(source);
    return document
      ? (JSON.parse(JSON.stringify(document)) as RitualEditorDocument)
      : null;
  }
  if (
    version !== 1 ||
    typeof source !== "string" ||
    source.length > RITUAL_V2_LIMITS.sourceBytes ||
    !isWellFormedRitualText(source) ||
    new TextEncoder().encode(source).byteLength > RITUAL_V2_LIMITS.sourceBytes
  )
    return null;
  try {
    const value: unknown = JSON.parse(source);
    return validateRitualSemantic(value).length
      ? null
      : (value as RitualEditorDocument);
  } catch {
    return null;
  }
}

/** Parse a selected dialect; errors never fall back to another document version. */
export function parseRitualEditorSource(
  source: string,
  dialect: RitualEditorSourceDialect,
): RitualEditorDocument {
  if (dialect === "pug-v2")
    return JSON.parse(
      JSON.stringify(parseRitualPugV2(source)),
    ) as RitualEditorDocument;
  if (dialect === "pug" || dialect === "ritual-text")
    return parseRitualSource(source, dialect);
  throw new TypeError("Unsupported ritual source dialect");
}

/** Print only a matching version/dialect pair, revalidating mutable editor state. */
export function printRitualEditorSource(
  document: RitualEditorDocument,
  dialect: RitualEditorSourceDialect = document.version === 2
    ? "pug-v2"
    : "pug",
): string {
  if (document.version === 2 && dialect === "pug-v2") {
    const valid = parseRitualSemanticV2Json(JSON.stringify(document));
    if (!valid) throw new TypeError("Invalid version-2 ritual editor document");
    return printRitualPugV2(valid);
  }
  if (
    document.version === 1 &&
    (dialect === "pug" || dialect === "ritual-text")
  )
    return printRitualSource({ ...document, version: 1 }, dialect);
  throw new TypeError("Ritual document and source dialect do not match");
}
