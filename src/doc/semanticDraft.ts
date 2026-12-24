"use client";

import type { RitualPublicationRequestV1 } from "../offline/ritualPublicationContract";
import type { RitualSourceDialect } from "./ritualSource";
import { createSemanticDraftStore } from "./semanticDraftStore";
import type { SqlRitualWriteRequest } from "./sqlWriteContract";

export interface SemanticDraft {
  ownerId: string;
  ritualId: string;
  baseRevisionId: string;
  baseVersion: number;
  title: string;
  /** Last valid semantic document, independent of an invalid source buffer. */
  documentJson: string;
  sourceBuffer: string;
  /** Missing on pre-Pug drafts; their explicit header identifies Ritual Text. */
  sourceDialect?: RitualSourceDialect;
  sourceDirty: boolean;
  sourceConflict: boolean;
  pending:
    | (Extract<SqlRitualWriteRequest, { kind: "save" }> & { version: 2 | 3 })
    | null;
  updatedAt: number;
}

const store = createSemanticDraftStore<SemanticDraft>(
  "magickli-semantic-editor-v1",
);

export const {
  loadSemanticDraft,
  loadSemanticRecovery,
  saveSemanticDraft,
  clearSemanticDraft,
  loadSemanticPublication,
  saveSemanticPublication,
  clearSemanticPublication,
} = store;

/** Keep the v1 confirmation result boolean; its store has no future-format callback. */
export async function confirmSemanticSave(
  request: RitualPublicationRequestV1,
  followUp?: SemanticDraft,
) {
  const result = await store.confirmSemanticSave(request, followUp);
  return result === true;
}
