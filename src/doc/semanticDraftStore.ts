"use client";

import Dexie, { type Table } from "dexie";
import {
  parseRitualPublicationRequest,
  type RitualPublicationRequestV1,
} from "../offline/ritualPublicationContract";

/** Fields needed for atomic draft/receipt/publication recovery, independent of document format. */
export interface SemanticDraftRecord {
  ownerId: string;
  ritualId: string;
  baseRevisionId: string;
  baseVersion: number;
  pending: { operationId: string } | null;
}

/** A newer recovery record remains untouched; callers must retain/export their local edits. */
export class UnsupportedSemanticDraftError extends Error {
  constructor() {
    super("Unsupported draft is retained for recovery");
    this.name = "UnsupportedSemanticDraftError";
  }
}

/** Unknown publication recovery must not be replaced by a later local save. */
export class UnsupportedSemanticPublicationError extends Error {
  constructor() {
    super("Unsupported publication is retained for recovery");
    this.name = "UnsupportedSemanticPublicationError";
  }
}

class SemanticDraftDatabase<Draft extends SemanticDraftRecord> extends Dexie {
  drafts!: Table<Draft, [string, string]>;
  publications!: Table<RitualPublicationRequestV1, [string, string]>;
  confirmations!: Table<RitualPublicationRequestV1, [string, string]>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({ drafts: "[ownerId+ritualId]" });
    this.version(2).stores({
      drafts: "[ownerId+ritualId]",
      publications: "[expectedActorId+ritualId]",
    });
    this.version(3).stores({
      drafts: "[ownerId+ritualId]",
      publications: "[expectedActorId+ritualId]",
      confirmations: "[expectedActorId+ritualId]",
    });
  }
}

/** V2-only opt-ins; omitted policies retain legacy storage behavior. */
export interface SemanticDraftStorePolicy<Draft> {
  /** Pure synchronous predicate. Throwing aborts confirmation; omit it for legacy behavior. */
  retainOnConfirm?(stored: Draft): boolean;
  /** Guard confirmation/base boundaries. Same-base writes remain last-writer-wins; host must serialize captures. */
  readonly rejectStaleSaves?: boolean;
  /** Keep future/malformed publication rows in V2; legacy behavior stays unchanged. */
  readonly preserveUnsupportedPublications?: boolean;
}
/** A queued snapshot must not cross a confirmation/base watermark. This is not same-base edit CAS. */
export class StaleSemanticDraftError extends Error {
  constructor() {
    super("Stale draft snapshot was not stored");
    this.name = "StaleSemanticDraftError";
  }
}

/** Create a lazy, independently named draft store with atomic save-confirmation recovery. */
export function createSemanticDraftStore<Draft extends SemanticDraftRecord>(
  name: string,
  prepareDraft?: (draft: Draft) => Draft | null,
  policy: SemanticDraftStorePolicy<Draft> = {},
) {
  let database: SemanticDraftDatabase<Draft> | null = null;
  const db = () => (database ??= new SemanticDraftDatabase<Draft>(name));
  const snapshot = (draft: Draft) => {
    const owned = prepareDraft ? prepareDraft(draft) : structuredClone(draft);
    if (!owned) throw new TypeError("Invalid draft");
    return owned;
  };

  /** Recover only the current verified account's ritual draft. */
  function loadSemanticDraft(ownerId: string, ritualId: string) {
    return db().drafts.get([ownerId, ritualId]);
  }

  /** Store a semantic draft without changing the existing Pug draft schema. */
  function saveSemanticDraft(draft: Draft) {
    const owned = snapshot(draft);
    if (
      !prepareDraft &&
      !policy.rejectStaleSaves &&
      !policy.preserveUnsupportedPublications
    )
      return db().drafts.put(owned);
    const database = db();
    const tables = policy.rejectStaleSaves
      ? [
          database.drafts,
          database.confirmations,
          ...(policy.preserveUnsupportedPublications
            ? [database.publications]
            : []),
        ]
      : [
          database.drafts,
          ...(policy.preserveUnsupportedPublications
            ? [database.publications]
            : []),
        ];
    return database.transaction("rw", tables, async () => {
      if (policy.preserveUnsupportedPublications) {
        const publication = await database.publications.get([
          owned.ownerId,
          owned.ritualId,
        ]);
        if (
          publication !== undefined &&
          !parseRitualPublicationRequest(publication)
        )
          throw new UnsupportedSemanticPublicationError();
      }
      if (policy.rejectStaleSaves) {
        const confirmed = await database.confirmations.get([
          owned.ownerId,
          owned.ritualId,
        ]);
        if (
          confirmed &&
          (confirmed.expectedVersion > owned.baseVersion ||
            (confirmed.expectedVersion === owned.baseVersion &&
              confirmed.expectedRevisionId !== owned.baseRevisionId) ||
            owned.pending?.operationId === confirmed.operationId)
        )
          throw new StaleSemanticDraftError();
      }
      const stored = await database.drafts.get([owned.ownerId, owned.ritualId]);
      if (stored && prepareDraft && !prepareDraft(stored))
        throw new UnsupportedSemanticDraftError();
      if (
        stored &&
        policy.rejectStaleSaves &&
        stored.baseVersion > owned.baseVersion
      )
        throw new StaleSemanticDraftError();
      return database.drafts.put(owned);
    });
  }

  /** Read both independent recovery slots from one consistent local snapshot. */
  async function loadSemanticRecovery(ownerId: string, ritualId: string) {
    const database = db();
    return database.transaction(
      "r",
      database.drafts,
      database.publications,
      async () => ({
        draft: await database.drafts.get([ownerId, ritualId]),
        publication: await database.publications.get([ownerId, ritualId]),
      }),
    );
  }

  /** Legacy key-only cleanup. Versioned recovery callers use the exact-row method. */
  function clearSemanticDraft(ownerId: string, ritualId: string) {
    if (!prepareDraft) return db().drafts.delete([ownerId, ritualId]);
    const database = db();
    return database.transaction("rw", database.drafts, async () => {
      const stored = await database.drafts.get([ownerId, ritualId]);
      if (stored && !prepareDraft(stored))
        throw new UnsupportedSemanticDraftError();
      return database.drafts.delete([ownerId, ritualId]);
    });
  }

  /**
   * Delete only the exact supported row the caller loaded and reviewed. Capture
   * before the first await; a newer edit or pending request makes cleanup decline.
   * Compare the strict reader's supported representation on both sides, retaining
   * exact source/recovery strings. On false, reload and re-review. The host must
   * resolve or export an unknown pending operation before explicit discard.
   */
  async function clearSemanticDraftIfUnchanged(
    expected: Draft,
  ): Promise<boolean> {
    const owned = snapshot(expected);
    const database = db();
    return database.transaction("rw", database.drafts, async () => {
      const key: [string, string] = [owned.ownerId, owned.ritualId];
      const stored = await database.drafts.get(key);
      if (!stored) return false;
      const current = prepareDraft ? prepareDraft(stored) : stored;
      if (!current) throw new UnsupportedSemanticDraftError();
      if (JSON.stringify(current) !== JSON.stringify(owned)) return false;
      await database.drafts.delete(key);
      return true;
    });
  }

  /**
   * Confirm atomically, retaining optional recovered edits against the saved revision.
   * On `retained-unsupported`, followUp was not stored: callers must retain/export it.
   * A policy guard returns `retained-recovery` after rebasing durable recovery,
   * or `retained-unrebased` if the receipt was recorded but the original row
   * could not be rebased (including an older base with an unmatched pending
   * operation). Neither result confirms newer in-memory edits. A false replay
   * result also cannot establish whether an earlier follow-up was stored:
   * reload and reconcile before retrying or clearing recovery.
   */
  async function confirmSemanticSave(
    request: RitualPublicationRequestV1,
    followUp?: Draft,
  ) {
    const valid = parseRitualPublicationRequest(request);
    if (!valid) throw new TypeError("Invalid publication");
    if (followUp) followUp = snapshot(followUp);
    if (
      followUp &&
      (followUp.ownerId !== valid.expectedActorId ||
        followUp.ritualId !== valid.ritualId ||
        followUp.baseRevisionId !== valid.expectedRevisionId ||
        followUp.baseVersion !== valid.expectedVersion ||
        followUp.pending)
    )
      throw new TypeError("Invalid follow-up draft");
    const database = db();
    return database.transaction(
      "rw",
      database.drafts,
      database.publications,
      database.confirmations,
      async () => {
        const key: [string, string] = [valid.expectedActorId, valid.ritualId];
        const confirmed = await database.confirmations.get(key);
        const pending = await database.publications.get(key);
        if (
          policy.preserveUnsupportedPublications &&
          pending !== undefined &&
          !parseRitualPublicationRequest(pending)
        )
          throw new UnsupportedSemanticPublicationError();
        const stored = await database.drafts.get(key);
        const unsupported = stored && prepareDraft && !prepareDraft(stored);
        // Record a monotonic server confirmation, but never delete/replace a
        // recovery record whose format this client cannot interpret.
        const draft = unsupported ? undefined : stored;
        // A delayed acknowledgement from another tab must not roll back recovery.
        // A follow-up can replace only the exact pending slot that it resolves.
        if (
          !unsupported &&
          followUp &&
          draft?.pending?.operationId !== valid.operationId
        )
          return false;
        const replay =
          !followUp &&
          confirmed &&
          confirmed.operationId === valid.operationId &&
          confirmed.expectedVersion === valid.expectedVersion &&
          confirmed.expectedRevisionId === valid.expectedRevisionId &&
          draft &&
          draft.pending === null &&
          draft.baseVersion === valid.expectedVersion &&
          draft.baseRevisionId === valid.expectedRevisionId &&
          policy.retainOnConfirm?.(draft);
        if (
          (confirmed && confirmed.expectedVersion > valid.expectedVersion) ||
          (pending &&
            (pending.expectedVersion > valid.expectedVersion ||
              (pending.expectedVersion === valid.expectedVersion &&
                pending.operationId !== valid.operationId))) ||
          (draft &&
            !replay &&
            draft.baseVersion >= valid.expectedVersion &&
            draft.pending?.operationId !== valid.operationId)
        )
          return false;
        if (replay) return "retained-recovery" as const;
        await database.confirmations.put(valid);
        await database.publications.put(valid);
        if (draft?.pending?.operationId === valid.operationId) {
          if (followUp) await database.drafts.put(followUp);
          else if (policy.retainOnConfirm?.(draft)) {
            let rebased: Draft | undefined;
            try {
              rebased = snapshot({
                ...draft,
                baseRevisionId: valid.expectedRevisionId,
                baseVersion: valid.expectedVersion,
                pending: null,
              });
            } catch {}
            if (rebased) {
              await database.drafts.put(rebased);
              return "retained-recovery" as const;
            }
            return "retained-unrebased" as const;
          } else await database.drafts.delete(key);
        }
        if (unsupported) return "retained-unsupported" as const;
        if (
          policy.rejectStaleSaves &&
          draft &&
          draft.baseVersion < valid.expectedVersion &&
          draft.pending?.operationId !== valid.operationId
        )
          return "retained-unrebased" as const;
        return true;
      },
    );
  }

  /** Owner-scoped online publication recovery is independent of authoring drafts. */
  function loadSemanticPublication(ownerId: string, ritualId: string) {
    return db().publications.get([ownerId, ritualId]);
  }
  /** Finish an accepted local confirmation and read its draft atomically.
   * This is local persistence only; it never grants editor/source authority. */
  async function confirmSemanticSaveAndRead(
    request: RitualPublicationRequestV1,
  ) {
    const valid = parseRitualPublicationRequest(request);
    if (!valid) throw new TypeError("Invalid publication");
    const database = db();
    return database.transaction(
      "rw",
      database.drafts,
      database.publications,
      database.confirmations,
      async () => ({
        status: await confirmSemanticSave(valid),
        raw: await database.drafts.get([valid.expectedActorId, valid.ritualId]),
      }),
    );
  }

  async function saveSemanticPublication(
    request: RitualPublicationRequestV1,
    replacesOperationId?: string,
  ) {
    const valid = parseRitualPublicationRequest(request);
    if (!valid) throw new TypeError("Invalid publication");
    const database = db();
    await database.transaction(
      "rw",
      database.publications,
      database.confirmations,
      async () => {
        const key: [string, string] = [valid.expectedActorId, valid.ritualId];
        const confirmed = await database.confirmations.get(key);
        const current = await database.publications.get(key);
        if (
          policy.preserveUnsupportedPublications &&
          current !== undefined &&
          !parseRitualPublicationRequest(current)
        )
          throw new UnsupportedSemanticPublicationError();
        if (
          (confirmed && confirmed.expectedVersion > valid.expectedVersion) ||
          (current &&
            (current.expectedVersion > valid.expectedVersion ||
              (current.expectedVersion === valid.expectedVersion &&
                current.operationId !== valid.operationId &&
                replacesOperationId !== current.operationId)))
        )
          throw new Error("Publication was superseded");
        await database.publications.put(valid);
      },
    );
  }
  /** A delayed acknowledgement must never remove a newer saved version's request. */
  async function clearSemanticPublication(request: RitualPublicationRequestV1) {
    const database = db();
    await database.transaction("rw", database.publications, async () => {
      const key: [string, string] = [request.expectedActorId, request.ritualId];
      const current = await database.publications.get(key);
      if (JSON.stringify(current) === JSON.stringify(request))
        await database.publications.delete(key);
    });
  }

  return {
    loadSemanticDraft,
    loadSemanticRecovery,
    saveSemanticDraft,
    clearSemanticDraft,
    clearSemanticDraftIfUnchanged,
    confirmSemanticSave,
    confirmSemanticSaveAndRead,
    loadSemanticPublication,
    saveSemanticPublication,
    clearSemanticPublication,
  };
}
