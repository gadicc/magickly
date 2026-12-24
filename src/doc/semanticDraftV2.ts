"use client";

import { createSemanticDraftStore } from "./semanticDraftStore";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";

import {
  isSemanticDraftV2Namespace,
  SEMANTIC_DRAFT_V2_NAMESPACE,
} from "./semanticDraftV2Namespace";

export { SEMANTIC_DRAFT_V2_NAMESPACE } from "./semanticDraftV2Namespace";

/** Same validator/confirmation policy for actual and independently owned test stores. */
export function createSemanticDraftV2Store(namespace: string) {
  if (!isSemanticDraftV2Namespace(namespace))
    throw new TypeError("Invalid V2 draft namespace");
  return createSemanticDraftStore<SemanticDraftV2>(
    namespace,
    (draft) => {
      const ownerId = Object.getOwnPropertyDescriptor(draft, "ownerId")?.value;
      const ritualId = Object.getOwnPropertyDescriptor(
        draft,
        "ritualId",
      )?.value;
      return typeof ownerId === "string" && typeof ritualId === "string"
        ? readSemanticDraftV2(draft, ownerId, ritualId)
        : null;
    },
    {
      // Retain the newest durable copy even when a host omits its follow-up.
      // Cleanup requires an explicit action after reconciling live edit ownership.
      retainOnConfirm: () => true,
      rejectStaleSaves: true,
      preserveUnsupportedPublications: true,
    },
  );
}
const store = createSemanticDraftV2Store(SEMANTIC_DRAFT_V2_NAMESPACE);

/** Return raw recovery data, including unsupported records, without touching the v1 slot. */
export async function loadSemanticDraftV2(
  ownerId: string,
  ritualId: string,
): Promise<unknown> {
  return store.loadSemanticDraft(ownerId, ritualId);
}

/**
 * Keep incomplete source or visual recovery beside the last valid document.
 * Same-base writes remain last-writer-wins: the host must serialize snapshots
 * and hold single-writer ownership. In particular, autosave cannot drop an
 * unresolved pending operation; confirmation or explicit resolution owns it.
 * Failed visual restoration locks writes until explicit export/discard.
 */
export function saveSemanticDraftV2(draft: SemanticDraftV2) {
  return store.saveSemanticDraft(draft);
}

export const {
  loadSemanticRecovery: loadSemanticRecoveryV2,
  clearSemanticDraftIfUnchanged: clearSemanticDraftV2,
  confirmSemanticSave: confirmSemanticSaveV2,
  confirmSemanticSaveAndRead: confirmSemanticSaveAndReadV2,
  loadSemanticPublication: loadSemanticPublicationV2,
  saveSemanticPublication: saveSemanticPublicationV2,
  clearSemanticPublication: clearSemanticPublicationV2,
} = store;
