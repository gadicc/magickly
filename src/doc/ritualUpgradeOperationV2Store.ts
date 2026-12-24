"use client";

import Dexie, { type Table } from "dexie";
import { isUuidV7 } from "../lib/ids";
import {
  type ConfirmedRitualUpgradeV2,
  confirmRitualUpgradeOperationV2,
  prepareRitualUpgradeOperationV2,
  type RitualUpgradeOperationInputV2,
  type RitualUpgradeOperationV2,
  readRitualUpgradeOperationV2,
} from "./ritualUpgradeOperationV2";

export const RITUAL_UPGRADE_OPERATION_DATABASE_V2 =
  "magickli-ritual-upgrade-operations-v1";

class UpgradeDatabase extends Dexie {
  operations!: Table<RitualUpgradeOperationV2, [string, string]>;
  constructor(name: string) {
    super(name, { chromeTransactionDurability: "strict" });
    // Keep this database schema at 1. Future record formats version their rows;
    // bumping Dexie's version prevents older connections inspecting recovery.
    this.version(1).stores({ operations: "[ownerId+ritualId]" });
  }
}

function key(ownerId: string, ritualId: string): [string, string] {
  for (const value of [ownerId, ritualId])
    if (!isUuidV7(value) || value !== value.toLowerCase())
      throw new TypeError("Invalid upgrade operation identity");
  return [ownerId, ritualId];
}
function capture(value: unknown): RitualUpgradeOperationV2 {
  // Read descriptors before the validator so even a malformed caller snapshot
  // cannot invoke getters while discovering its account/ritual identity.
  const ownerId =
    value && typeof value === "object"
      ? Object.getOwnPropertyDescriptor(value, "ownerId")?.value
      : undefined;
  const ritualId =
    value && typeof value === "object"
      ? Object.getOwnPropertyDescriptor(value, "ritualId")?.value
      : undefined;
  const captured = readRitualUpgradeOperationV2(value, ownerId, ritualId);
  if (!captured) throw new TypeError("Invalid upgrade operation");
  return captured;
}

/**
 * Separate, lazy recovery slot. Test/native suffixes share only this database
 * prefix, never a V1/V2 draft database. No HTTP, expiry or automatic cleanup.
 * The coordinator must separately hold the ordinary V2 writer's lock identity;
 * this database name is NOT that writer-lock namespace.
 */
export function createRitualUpgradeOperationV2Store(
  name = RITUAL_UPGRADE_OPERATION_DATABASE_V2,
) {
  if (
    (name !== RITUAL_UPGRADE_OPERATION_DATABASE_V2 &&
      (!name.startsWith(RITUAL_UPGRADE_OPERATION_DATABASE_V2 + ":") ||
        name.length === RITUAL_UPGRADE_OPERATION_DATABASE_V2.length + 1)) ||
    name.length > 128 ||
    name.includes("\0")
  )
    throw new TypeError("Invalid upgrade operation database name");
  let database: UpgradeDatabase | null = null;
  const db = () => (database ??= new UpgradeDatabase(name));

  /** Unsupported rows are returned untouched for recovery, never normalized. */
  async function loadRaw(ownerId: string, ritualId: string): Promise<unknown> {
    return db().operations.get(key(ownerId, ritualId));
  }

  /**
   * Validate/capture the current reviewed conversion before the first await.
   * A supported or unknown occupied slot always wins; never overwrite it.
   * Only the returned committed local request may subsequently be sent. Strict
   * durability is requested; actual storage guarantees remain browser-owned.
   */
  async function insertIfAbsent(input: RitualUpgradeOperationInputV2) {
    const pending = prepareRitualUpgradeOperationV2(input);
    if (!pending) throw new TypeError("Invalid reviewed upgrade candidate");
    const database = db();
    return database.transaction("rw", database.operations, async () => {
      const existing = await database.operations.get(
        key(pending.ownerId, pending.ritualId),
      );
      if (existing !== undefined) return null;
      await database.operations.add(pending);
      return pending;
    });
  }

  /** No negative or malformed response transitions a pending operation. */
  async function markConfirmedExact(
    expected: RitualUpgradeOperationV2,
    result: unknown,
  ): Promise<boolean> {
    const snapshot = capture(expected);
    const confirmed = confirmRitualUpgradeOperationV2(snapshot, result);
    if (!confirmed) return false;
    const database = db();
    return database.transaction("rw", database.operations, async () => {
      const current = readRitualUpgradeOperationV2(
        await database.operations.get(key(snapshot.ownerId, snapshot.ritualId)),
        snapshot.ownerId,
        snapshot.ritualId,
      );
      if (!current || JSON.stringify(current) !== JSON.stringify(snapshot))
        return false;
      if (JSON.stringify(current) !== JSON.stringify(confirmed))
        await database.operations.put(confirmed);
      return true;
    });
  }

  async function remove(snapshot: RitualUpgradeOperationV2): Promise<boolean> {
    const database = db();
    return database.transaction("rw", database.operations, async () => {
      const current = readRitualUpgradeOperationV2(
        await database.operations.get(key(snapshot.ownerId, snapshot.ritualId)),
        snapshot.ownerId,
        snapshot.ritualId,
      );
      if (!current || JSON.stringify(current) !== JSON.stringify(snapshot))
        return false;
      await database.operations.delete(
        key(snapshot.ownerId, snapshot.ritualId),
      );
      return true;
    });
  }

  /** Caller must prove fresh saved-source/host handoff before automatic cleanup. */
  async function clearConfirmedExact(expected: ConfirmedRitualUpgradeV2) {
    const snapshot = capture(expected);
    if (snapshot.state !== "confirmed")
      throw new TypeError("Upgrade is not confirmed");
    return remove(snapshot);
  }

  /**
   * Explicit user Forget only, after offering complete recovery exports. Pending
   * may already have saved or still finish; this cancels no server operation.
   * Unknown/future records refuse deletion, including lossy JSON comparisons.
   */
  async function discardExact(expected: RitualUpgradeOperationV2) {
    return remove(capture(expected));
  }

  return {
    loadRaw,
    insertIfAbsent,
    markConfirmedExact,
    clearConfirmedExact,
    discardExact,
    /** Release this connection only. Never delete persisted recovery on close. */
    close() {
      database?.close();
      database = null;
    },
  };
}
