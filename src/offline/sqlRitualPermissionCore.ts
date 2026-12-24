import "server-only";
import { getRitualAccess, parseRitualScope } from "../doc/access";
import {
  loadSqlRitualParent,
  loadSqlRitualPrincipal,
  type SqlRitualParentRow,
  type SqlRitualSelectDatabase,
  sqlRitualPolicy,
} from "../doc/sqlPolicy";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import { createUuidV7, isUuidV7 } from "../lib/ids";
import { OFFLINE_AUTHORIZATION_WINDOW_MS, type PermissionReply } from "./lease";
import type { RitualRenderDescriptorAnyV } from "./ritualReadContractV2";

/** Internal binding copied by a strict protocol wrapper, never a raw request. */
export interface SqlRitualPermissionBinding {
  requestId: string;
  expectedActorId: string;
  ritualId: string;
}

/** Authorized reply body; its wrapper alone owns the wire-envelope version. */
export type BoundRitualPermission<D> =
  | (Extract<PermissionReply, { kind: "granted" }> & {
      rendered:
        | { kind: "available"; descriptor: D }
        | { kind: "temporarily-unavailable" };
      editor: { currentRevisionId: string; parentVersion: number } | null;
    })
  | Exclude<PermissionReply, { kind: "granted" }>;

const instant = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0);

/**
 * Shared internal authorization/lease state machine. Only the supported output
 * descriptor varies; the trusted selector runs after read authorization in the
 * same read-only repeatable-read snapshot. Bindings must already be owned and
 * validated by a protocol wrapper. No wire value selects this callback.
 * getVerifiedActorId must verify the session, never trust request identity claims.
 * Missing/deleted rituals are explicit denials, so installed clients purge them.
 * Revocation after the snapshot affects the next check; every issued grant ends
 * at most fourteen days after this check started. No bundle or source is issued.
 */
export function createSqlRitualPermissionCore<
  D extends RitualRenderDescriptorAnyV,
>(
  db: SqlRitualReadDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: { now?: () => number; leaseDurationMs?: number },
  selectRendered: (
    tx: SqlRitualSelectDatabase,
    parent: Readonly<SqlRitualParentRow>,
  ) => Promise<D | null>,
) {
  const now = options.now ?? Date.now;
  const duration = options.leaseDurationMs ?? OFFLINE_AUTHORIZATION_WINDOW_MS;
  if (
    !instant(duration) ||
    duration === 0 ||
    duration > OFFLINE_AUTHORIZATION_WINDOW_MS
  )
    throw new RangeError("Invalid offline permission duration");
  return async (
    binding: SqlRitualPermissionBinding,
  ): Promise<BoundRitualPermission<D>> => {
    const { requestId, expectedActorId, ritualId } = binding;
    const base = { requestId, ownerId: expectedActorId, ritualId };
    const temporary = { ...base, kind: "temporarily-unavailable" as const };
    const authentication = {
      ...base,
      kind: "authentication-required" as const,
    };
    try {
      const actorId = await getVerifiedActorId();
      if (!isUuidV7(actorId) || actorId !== expectedActorId)
        return authentication;
      // Preparation consumes the existing lease; it never extends its deadline.
      const checkedAtMs = now();
      if (!instant(checkedAtMs) || !instant(checkedAtMs + duration))
        return temporary;
      const result = await db.transaction(
        async (tx): Promise<BoundRitualPermission<D>> => {
          const principal = await loadSqlRitualPrincipal(tx, actorId);
          if (!principal) return authentication;
          const row = await loadSqlRitualParent(tx, ritualId);
          if (!row) return { ...base, kind: "denied" };
          const policy = sqlRitualPolicy(row);
          if (!policy || !parseRitualScope(policy.scope)) return temporary;
          const access = getRitualAccess(policy, principal);
          if (!access.read) return { ...base, kind: "denied" };
          // A selector can vary rendering only, never grant/editor identity.
          const grantedRitualId = row.id;
          const sourceEdit = access.edit;
          const editor =
            sourceEdit && row.currentRevisionId !== null
              ? {
                  currentRevisionId: row.currentRevisionId,
                  parentVersion: row.version,
                }
              : null;
          const descriptor = await selectRendered(tx, row);
          return {
            ...base,
            kind: "granted",
            rendered: descriptor
              ? { kind: "available", descriptor }
              : { kind: "temporarily-unavailable" },
            editor,
            grant: {
              version: 1,
              leaseId: createUuidV7(),
              ownerId: expectedActorId,
              ritualId: grantedRitualId,
              checkedAtMs,
              expiresAtMs: checkedAtMs + duration,
              respondedAtMs: checkedAtMs,
              sourceEdit,
            },
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
      if (result.kind !== "granted") return result;
      const respondedAtMs = now();
      if (
        !instant(respondedAtMs) ||
        respondedAtMs < checkedAtMs ||
        respondedAtMs >= result.grant.expiresAtMs
      )
        return temporary;
      return { ...result, grant: { ...result.grant, respondedAtMs } };
    } catch {
      return temporary;
    }
  };
}
