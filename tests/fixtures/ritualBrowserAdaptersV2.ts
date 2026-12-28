import {
  bindRitualBrowserAdaptersV2,
  type RitualBrowserScopeV2,
  type RitualBrowserStoresV2,
} from "../../src/doc/ritualBrowserAdaptersV2Factory";
import {
  createRitualUpgradeOperationV2Store,
  RITUAL_UPGRADE_OPERATION_DATABASE_V2,
} from "../../src/doc/ritualUpgradeOperationV2Store";
import type { SemanticDraft } from "../../src/doc/semanticDraft";
import { createSemanticDraftStore } from "../../src/doc/semanticDraftStore";
import {
  createSemanticDraftV2Store,
  SEMANTIC_DRAFT_V2_NAMESPACE,
} from "../../src/doc/semanticDraftV2";

/** Explicitly synthetic entry: one nonce derives every store and writer namespace.
 * Production factory never accepts a suffix or caller-supplied store pairing. */
export function ritualBrowserAdaptersV2Fixture(
  suffix: string,
  scope: RitualBrowserScopeV2,
  authorized: () => boolean,
  fetcher: typeof fetch = fetch,
) {
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(suffix))
    throw new TypeError("Invalid fixture namespace");
  const names = {
    v1: `magickli-semantic-editor-v1:${suffix}`,
    v2: `${SEMANTIC_DRAFT_V2_NAMESPACE}:${suffix}`,
    upgrade: `${RITUAL_UPGRADE_OPERATION_DATABASE_V2}:${suffix}`,
  };
  const v1 = createSemanticDraftStore<SemanticDraft>(names.v1),
    v2 = createSemanticDraftV2Store(names.v2),
    operations = createRitualUpgradeOperationV2Store(names.upgrade);
  const stores: RitualBrowserStoresV2 = {
    legacy: {
      recovery: v1.loadSemanticRecovery,
    },
    drafts: {
      namespace: names.v2,
      recovery: v2.loadSemanticRecovery,
      save: v2.saveSemanticDraft,
      confirm: v2.confirmSemanticSave,
      confirmAndRead: v2.confirmSemanticSaveAndRead,
      clear: v2.clearSemanticDraftIfUnchanged,
    },
    publications: {
      load: v2.loadSemanticPublication,
      save: v2.saveSemanticPublication,
      clear: v2.clearSemanticPublication,
    },
    operations,
  };
  return {
    names,
    v1,
    v2,
    operations,
    stores,
    adapters: bindRitualBrowserAdaptersV2(scope, stores, authorized, fetcher),
  };
}
