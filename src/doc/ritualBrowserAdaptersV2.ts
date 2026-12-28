"use client";

import {
  bindRitualBrowserAdaptersV2,
  type RitualBrowserScopeV2,
} from "./ritualBrowserAdaptersV2Factory";
import { createRitualUpgradeOperationV2Store } from "./ritualUpgradeOperationV2Store";
import { loadSemanticRecovery } from "./semanticDraft";
import {
  clearSemanticDraftV2,
  clearSemanticPublicationV2,
  confirmSemanticSaveAndReadV2,
  confirmSemanticSaveV2,
  loadSemanticPublicationV2,
  loadSemanticRecoveryV2,
  SEMANTIC_DRAFT_V2_NAMESPACE,
  saveSemanticDraftV2,
  saveSemanticPublicationV2,
} from "./semanticDraftV2";

const operations = createRitualUpgradeOperationV2Store();
/** Fixed production pairing; importing/constructing this bundle opens no database,
 * writer, worker or network request. */
export function createRitualBrowserAdaptersV2(
  scope: RitualBrowserScopeV2,
  authorized: () => boolean,
) {
  const adapters = bindRitualBrowserAdaptersV2(
    scope,
    {
      legacy: { recovery: loadSemanticRecovery },
      drafts: {
        namespace: SEMANTIC_DRAFT_V2_NAMESPACE,
        recovery: loadSemanticRecoveryV2,
        save: saveSemanticDraftV2,
        confirm: confirmSemanticSaveV2,
        confirmAndRead: confirmSemanticSaveAndReadV2,
        clear: clearSemanticDraftV2,
      },
      publications: {
        load: loadSemanticPublicationV2,
        save: saveSemanticPublicationV2,
        clear: clearSemanticPublicationV2,
      },
      operations,
    },
    authorized,
  );
  return Object.freeze({
    createCoordinator: adapters.createCoordinator,
    normalHost: adapters.normalHost,
    inspectLocalRecovery: adapters.inspectLocalRecovery,
  });
}
