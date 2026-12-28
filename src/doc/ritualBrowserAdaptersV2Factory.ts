"use client";

import { createElement } from "react";
import { createUuidV7, isUuidV7 } from "../lib/ids";
import { parseRitualPublicationRequest } from "../offline/ritualPublicationContract";
import {
  RitualEditorHostV2,
  type RitualEditorHostV2Props,
} from "./RitualEditorHostV2";
import {
  type RitualDraftLockManager,
  RitualDraftWriterV2,
} from "./ritualDraftWriterV2";
import {
  isRitualEditorRecoveryV2,
  type RitualEditorRecoveryV2,
} from "./ritualEditorRecoveryV2";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import { printRitualSourceV2 } from "./ritualPrintV2Client";
import type { RitualRecoveryDownloadsV2 } from "./ritualRecoveryDownloadsV2";
import type { RitualSourceHostStoreV2 } from "./ritualSourceHostV2Contract";
import { createRitualSourceV2Client } from "./ritualSourceV2Client";
import { isWellFormedRitualText } from "./ritualUnicode";
import { createRitualUpgradeAdmissionV2 } from "./ritualUpgradeAdmissionV2";
import {
  type RitualUpgradeCoordinatorPortsV2,
  RitualUpgradeCoordinatorV2,
} from "./ritualUpgradeCoordinatorV2";
import type { SemanticPublicationStore } from "./SemanticPublication";
import { isSemanticDraftV2Namespace } from "./semanticDraftV2Namespace";
import {
  fetchSqlSemanticSourceV2,
  sendRitualPublication,
  sendSqlRitualWrite,
} from "./sqlEditorClient";
import {
  type AcceptedSqlSemanticSourceV2,
  captureSqlSemanticSourceV2,
} from "./sqlSemanticSourceV2Contract";
import { SQL_RITUAL_WRITE_MESSAGES } from "./sqlWriteContract";

/** Client load expected by the separately verified wrapper. IDs confer no access. */
export interface RitualBrowserScopeV2 {
  readonly ownerId: string;
  readonly ritualId: string;
  readonly generation: string;
}
/** Internal paired capabilities. Production callers cannot select their namespaces. */
export interface RitualBrowserStoresV2 {
  readonly legacy: {
    recovery(
      ownerId: string,
      ritualId: string,
    ): Promise<{ draft: unknown; publication: unknown }>;
  };
  readonly drafts: Omit<RitualSourceHostStoreV2, "load"> & {
    recovery(
      ownerId: string,
      ritualId: string,
    ): Promise<{ draft: unknown; publication: unknown }>;
  };
  readonly publications: Omit<SemanticPublicationStore, "send">;
  readonly operations: RitualUpgradeCoordinatorPortsV2["store"] &
    Parameters<typeof createRitualUpgradeAdmissionV2>[1];
}

/** Internal composition shared by the fixed production entry and test support.
 * This creates capabilities only; Core/coordinator own writers and workers.
 * Stores are lazy/app-lived. No new local I/O starts on a retired authority. */
export function bindRitualBrowserAdaptersV2(
  expected: RitualBrowserScopeV2,
  stores: RitualBrowserStoresV2,
  authorized: () => boolean,
  fetcher: typeof fetch = fetch,
) {
  const scope = Object.freeze({ ...expected });
  if (!isSemanticDraftV2Namespace(stores.drafts.namespace))
    throw new TypeError("Invalid V2 draft namespace");
  if (
    ![scope.ownerId, scope.ritualId].every(
      (id) => isUuidV7(id) && id === id.toLowerCase(),
    ) ||
    typeof scope.generation !== "string" ||
    !scope.generation ||
    scope.generation.length > 128 ||
    scope.generation.includes("\0") ||
    !isWellFormedRitualText(scope.generation)
  )
    throw new TypeError("Invalid browser editor scope");
  const permitted = () => {
    try {
      return authorized() === true;
    } catch {
      return false;
    }
  };
  const writerName = ritualEditorWriterNameV2(
    stores.drafts.namespace,
    scope.ownerId,
    scope.ritualId,
  );
  const createWriter = (name: string) => {
    if (name !== writerName)
      throw new TypeError("Invalid editor writer identity");
    const native = permitted() ? (navigator.locks ?? null) : null;
    const manager: RitualDraftLockManager | null = native && {
      async request(name, options, callback) {
        if (!permitted())
          throw new DOMException("Editor retired", "AbortError");
        return native.request(name, options, async (lock) => {
          // Native grants are asynchronous. A retired grant releases immediately
          // and settles unavailable, never occupied/takeover or writer.
          if (!permitted())
            throw new DOMException("Editor retired", "AbortError");
          return callback(lock);
        });
      },
    };
    return new RitualDraftWriterV2(name, manager);
  };
  const unavailable = () => ({
    ok: false as const,
    code: "UNAVAILABLE" as const,
    message: SQL_RITUAL_WRITE_MESSAGES.UNAVAILABLE,
    retryable: true,
  });
  const upgrade: RitualUpgradeCoordinatorPortsV2 = {
    store: stores.operations,
    locals: {
      namespace: stores.drafts.namespace,
      async inspect(ownerId, ritualId) {
        if (
          !permitted() ||
          ownerId !== scope.ownerId ||
          ritualId !== scope.ritualId
        )
          throw new Error("Retired editor scope");
        const [legacy, current] = await Promise.all([
          stores.legacy.recovery(ownerId, ritualId),
          stores.drafts.recovery(ownerId, ritualId),
        ]);
        if (!permitted()) throw new Error("Retired editor scope");
        return {
          v1Draft: legacy.draft,
          v1Publication: legacy.publication,
          v2Draft: current.draft,
          v2Publication: current.publication,
        };
      },
    },
    createWriter,
    // Outcomes deliberately reach the owner after await; its generation fence
    // decides acceptance, while a server commit must remain recoverable.
    source: (request, signal) =>
      permitted() &&
      request.expectedActorId === scope.ownerId &&
      request.ritualId === scope.ritualId
        ? fetchSqlSemanticSourceV2(request, signal, fetcher)
        : Promise.resolve(null),
    save: (request, signal) =>
      permitted() &&
      request.expectedActorId === scope.ownerId &&
      request.ritualId === scope.ritualId
        ? sendSqlRitualWrite(request, signal, fetcher)
        : Promise.resolve(null),
    id: createUuidV7,
    now: Date.now,
  };
  /** Produce the guarded element only for this verified load. Render beneath
   * the existing reader DocContext; no temple context is inferred here. */
  function normalHost(
    delivery: AcceptedSqlSemanticSourceV2,
    revealForRecovery: () => void,
    recovery: RitualEditorRecoveryV2,
    downloads: RitualRecoveryDownloadsV2,
    onInitialReadOnly?: () => void,
    onDraftDiscarded?: () => void,
  ) {
    // Shape check only; actual runtime-owner provenance is a wrapper gate.
    if (
      !permitted() ||
      !isRitualEditorRecoveryV2(recovery) ||
      typeof downloads?.download !== "function"
    )
      return null;
    try {
      const permission = structuredClone(delivery.permission);
      const source = captureSqlSemanticSourceV2(delivery.source);
      if (
        !source ||
        permission.ownerId !== scope.ownerId ||
        permission.ritualId !== scope.ritualId ||
        permission.kind !== "granted" ||
        permission.grant.sourceEdit !== true
      )
        return null;
      const participantStore: SemanticPublicationStore = {
        ...stores.publications,
        send: (request, signal) =>
          permitted() &&
          request.expectedActorId === scope.ownerId &&
          request.ritualId === scope.ritualId
            ? sendRitualPublication(request, signal, fetcher)
            : Promise.resolve(null),
      };
      const admission = createRitualUpgradeAdmissionV2(
        { permission, source },
        {
          loadRaw: stores.operations.loadRaw,
          async clearConfirmedExact(operation) {
            // A conversion has a separate recovery slot. Queue the exact accepted
            // head before dropping that slot, even if the tab closes in between.
            if (!permitted()) return false;
            if (operation.outcome.version === source.parentVersion) {
              await participantStore.save({
                version: 1,
                operationId: operation.request.operationId,
                expectedActorId: scope.ownerId,
                ritualId: scope.ritualId,
                expectedRevisionId: source.revisionId,
                expectedVersion: source.parentVersion,
              });
            }
            return (
              permitted() && stores.operations.clearConfirmedExact(operation)
            );
          },
        },
      );
      let startupOccupied = false;
      const props: RitualEditorHostV2Props = {
        onDraftDiscarded,
        participantStore,
        recovery,
        onInitialReadOnly: () => {
          if (permitted() && startupOccupied) onInitialReadOnly?.();
        },
        downloadRecovery: (json, uiCurrent) => {
          const current = () => permitted() && uiCurrent();
          return (
            current() && downloads.download(json, "local", current) && current()
          );
        },
        generation: `${scope.generation}:${source.revisionId}`,
        base: {
          ownerId: scope.ownerId,
          ritualId: scope.ritualId,
          baseRevisionId: source.revisionId,
          baseVersion: source.parentVersion,
          title: source.title!,
          documentJson: source.source,
        },
        admit: async (context) =>
          permitted() && (await admission(context)) && permitted(),
        ports: {
          store: {
            namespace: stores.drafts.namespace,
            save(draft) {
              if (
                draft.ownerId !== scope.ownerId ||
                draft.ritualId !== scope.ritualId
              )
                throw new Error("Foreign editor scope");
              return stores.drafts.save(draft);
            },
            confirm(receipt) {
              if (
                receipt.expectedActorId !== scope.ownerId ||
                receipt.ritualId !== scope.ritualId
              )
                throw new Error("Foreign editor scope");
              return stores.drafts.confirm(receipt);
            },
            ...(stores.drafts.confirmAndRead
              ? {
                  confirmAndRead(
                    receipt: Parameters<
                      NonNullable<RitualSourceHostStoreV2["confirmAndRead"]>
                    >[0],
                  ) {
                    if (
                      receipt.expectedActorId !== scope.ownerId ||
                      receipt.ritualId !== scope.ritualId
                    )
                      throw new Error("Foreign editor scope");
                    // Accepted local confirmation drains after retirement. No remote
                    // read or source/UI capability is granted by this raw local row.
                    return stores.drafts.confirmAndRead!(receipt);
                  },
                }
              : {}),
            clear(draft) {
              if (
                !permitted() ||
                draft.ownerId !== scope.ownerId ||
                draft.ritualId !== scope.ritualId
              )
                throw new Error("Foreign editor scope");
              return stores.drafts.clear(draft);
            },
            async load(ownerId, ritualId) {
              if (
                !permitted() ||
                ownerId !== scope.ownerId ||
                ritualId !== scope.ritualId
              )
                throw new Error("Retired editor scope");
              const { draft, publication } = await stores.drafts.recovery(
                ownerId,
                ritualId,
              );
              if (!permitted()) throw new Error("Retired editor scope");
              const receipt = parseRitualPublicationRequest(publication);
              // Confirmed source saves leave a cache-publication receipt here.
              // A known receipt at/before this actual head does not block editing;
              // unknown/conflicting/future values retain both independent rows.
              const compatible =
                receipt &&
                receipt.expectedActorId === ownerId &&
                receipt.ritualId === ritualId &&
                (receipt.expectedVersion < source.parentVersion ||
                  (receipt.expectedVersion === source.parentVersion &&
                    receipt.expectedRevisionId === source.revisionId));
              return publication === undefined || compatible
                ? draft
                : {
                    format: "magickli-v2-publication-recovery",
                    ...(draft === undefined ? {} : { draft }),
                    publication,
                  };
            },
          },
          transport: {
            async save(request, signal) {
              if (
                !permitted() ||
                request.expectedActorId !== scope.ownerId ||
                request.ritualId !== scope.ritualId
              )
                return unavailable();
              return (
                (await sendSqlRitualWrite(request, signal, fetcher)) ??
                unavailable()
              );
            },
          },
          createWriter(name) {
            const writer = createWriter(name);
            // Register before Core awaits ready: initial read-only is emitted
            // only after that outcome. Unsupported/unavailable is not occupancy.
            // The concrete writer resolves ready on every outcome, including
            // native request errors; contain a defensive adapter rejection too.
            void writer.ready.then(
              (outcome) => {
                startupOccupied = outcome === "occupied";
              },
              () => {},
            );
            return writer;
          },
          createParser: () => {
            if (!permitted()) throw new Error("Retired editor scope");
            return createRitualSourceV2Client();
          },
          print: (json, signal) =>
            permitted()
              ? printRitualSourceV2(json, { signal })
              : Promise.reject(
                  new DOMException("Editor retired", "AbortError"),
                ),
          operationId: createUuidV7,
          now: Date.now,
        },
        revealForRecovery,
      };
      return createElement(RitualEditorHostV2, props);
    } catch {
      return null;
    }
  }
  const createCoordinator = (changed: () => void) =>
    new RitualUpgradeCoordinatorV2(scope, upgrade, {
      current: permitted,
      changed,
    });
  return Object.freeze({
    upgrade,
    createCoordinator,
    normalHost,
    inspectLocalRecovery: () =>
      upgrade.locals.inspect(scope.ownerId, scope.ritualId),
  });
}
