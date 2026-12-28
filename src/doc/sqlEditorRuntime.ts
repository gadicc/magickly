import "server-only";

import { getCurrentSqlUserId } from "../auth/session";
import { db } from "../db/neonFull";
import { createSqlRitualEditorRuntime } from "./sqlEditorRuntimeFactory";

// Do not enable before verified-wrapper/native, app-role and actual provider
// response-size gates pass, with explicit activation approval. No env/query override.
export const SEMANTIC_SOURCE_V2_ENABLED = false;
let runtime: ReturnType<typeof createSqlRitualEditorRuntime> | undefined;

export function getSqlRitualEditorRuntime() {
  return (runtime ??= createSqlRitualEditorRuntime(db, getCurrentSqlUserId, {
    semanticSourceV2Enabled: SEMANTIC_SOURCE_V2_ENABLED,
    semanticWriteV2Enabled: SEMANTIC_SOURCE_V2_ENABLED,
  }));
}
