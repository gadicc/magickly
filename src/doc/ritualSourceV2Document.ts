import {
  parseRitualSemanticV2Json,
  type RitualSemanticDocumentV2,
} from "./semanticV2";
/** Adopt compact worker JSON into this module graph's semantic authority; never parses Pug. */
export function readRitualSourceV2Document(
  source: unknown,
): RitualSemanticDocumentV2 | null {
  try {
    const document = parseRitualSemanticV2Json(source);
    return document && JSON.stringify(document) === source ? document : null;
  } catch {
    return null;
  }
}
