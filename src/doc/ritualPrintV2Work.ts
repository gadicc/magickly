import type { RitualPrintV2Result } from "./ritualPrintV2Protocol";
import { printRitualPugV2 } from "./ritualPugV2";
import { isBoundedRitualSourceV2 } from "./ritualSourceIdentityContract";
import { parseRitualSemanticV2Json } from "./semanticV2";
/** No context/persistence/network. Pretty JSON is valid at this input boundary. */
export function processRitualPrintV2Work(input: unknown): RitualPrintV2Result {
  let id = 0,
    json: unknown;
  try {
    if (!input || typeof input !== "object" || Array.isArray(input))
      return { id, ok: false, code: "invalid-document" };
    const token = Object.getOwnPropertyDescriptor(input, "id")?.value;
    if (!Number.isSafeInteger(token) || token < 1)
      return { id, ok: false, code: "invalid-document" };
    id = token;
    json = Object.getOwnPropertyDescriptor(input, "documentJson")?.value;
  } catch {
    return { id, ok: false, code: "invalid-document" };
  }
  if (typeof json !== "string")
    return { id, ok: false, code: "invalid-document" };
  let document: ReturnType<typeof parseRitualSemanticV2Json>;
  try {
    document = parseRitualSemanticV2Json(json);
  } catch {
    return { id, ok: false, code: "unavailable" };
  }
  if (!document) return { id, ok: false, code: "invalid-document" };
  try {
    const source = printRitualPugV2(document);
    return isBoundedRitualSourceV2(source)
      ? { id, ok: true, documentJson: json, source }
      : { id, ok: false, code: "output-limit" };
  } catch {
    return { id, ok: false, code: "unavailable" };
  }
}
