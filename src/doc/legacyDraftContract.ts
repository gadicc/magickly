import type { RitualScope } from "./access";

/** Wire shapes retained for pre-SQL drafts in browser storage. */
interface RequestBase {
  version: 1;
  operationId: string;
  /** Account-switch precondition only; authorship always comes from server authentication. */
  expectedActorId: string;
}
/** Both tokens protect source and metadata changes; null means absent legacy data. */
interface ExpectedState {
  docId: string;
  expectedRevisionId: string | null;
  expectedUpdatedAt: number | null;
}
export type RitualWriteRequest =
  | (RequestBase &
      ExpectedState & { kind: "save"; source: string; title?: string })
  | (RequestBase & {
      kind: "create";
      scope: RitualScope;
      title: string;
      source: string;
    })
  | (RequestBase & ExpectedState & { kind: "publish" });

/** Safe transport result; errors never echo source, database errors or stack traces. */
export type RitualWriteResult =
  | {
      ok: true;
      docId: string;
      revisionId: string | null;
      updatedAt: number;
      replayed: boolean;
    }
  | {
      ok: false;
      code:
        | "UPGRADE_REQUIRED"
        | "INVALID_REQUEST"
        | "INVALID_SOURCE"
        | "NOT_AUTHENTICATED"
        | "ACCOUNT_CHANGED"
        | "FORBIDDEN"
        | "NOT_FOUND"
        | "INVALID_STATE"
        | "CONFLICT"
        | "IDEMPOTENCY_KEY_REUSED"
        | "TRANSACTIONS_REQUIRED"
        | "UNAVAILABLE";
      message: string;
    };
