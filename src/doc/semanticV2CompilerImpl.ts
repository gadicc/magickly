import { createHash } from "node:crypto";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";

/** Exact submitted UTF-8 bytes compile only as the explicitly versioned reader profile. */
export function compileSemanticV2Content(source: string) {
  const document = parseRitualSemanticV2Json(source);
  if (!document) return null;
  const contentJson = JSON.stringify(semanticV2ToJrt(document));
  const sha256 = (value: string) =>
    createHash("sha256").update(value, "utf8").digest("hex");
  return {
    sourceSha256: sha256(source),
    contentJson,
    contentSha256: sha256(contentJson),
  };
}
