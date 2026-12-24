"use client";

import type { LockedRecoveryQueue } from "../offline/recovery";
import { RetiredRitualEditorsV2 } from "./ritualRetiredRecoveryV2";

/** App-lived retention paired with the existing offline runtime's queue. These
 * trusted client services still require a verified action transport; they are not
 * a boundary against hostile JavaScript already executing on this origin. */
export interface RitualEditorRecoveryV2 {
  readonly queue: LockedRecoveryQueue;
  readonly retired: RetiredRitualEditorsV2;
}
// Queue-owned identity survives module re-evaluation and duplicate client chunks.
// No account or source data is added to generic queue metadata/enumeration.
const key = Symbol.for("magickli.ritual-editor-recovery.v2");

/** Check canonical identity without getters, construction or IO. Production
 * callers must obtain the queue from the existing app-lived browser runtime. */
export function isRitualEditorRecoveryV2(
  value: unknown,
): value is RitualEditorRecoveryV2 {
  try {
    if (!value || typeof value !== "object") return false;
    const queue = Object.getOwnPropertyDescriptor(value, "queue")?.value;
    return (
      !!queue && Object.getOwnPropertyDescriptor(queue, key)?.value === value
    );
  } catch {
    return false;
  }
}
/** Inspect an existing canonical slot without subscribing or claiming a queue. */
export function peekRitualEditorRecoveryV2(
  queue: LockedRecoveryQueue,
): RitualEditorRecoveryV2 | null {
  const value = Object.getOwnPropertyDescriptor(queue, key)?.value;
  return isRitualEditorRecoveryV2(value) ? value : null;
}
/** Reuse across route/load/account changes. Pass the existing browser runtime's
 * app-lived queue, never allocate a replacement queue for each editor load.
 * Construction subscribes only to text-free queue metadata; it starts no IO. */
export function getRitualEditorRecoveryV2(
  queue: LockedRecoveryQueue,
): RitualEditorRecoveryV2 {
  const present = Object.getOwnPropertyDescriptor(queue, key);
  if (present) {
    if (!isRitualEditorRecoveryV2(present.value))
      throw new TypeError("Invalid editor recovery bundle");
    return present.value;
  }
  const bundle = Object.freeze({
    queue,
    retired: new RetiredRitualEditorsV2(queue),
  });
  Object.defineProperty(queue, key, { value: bundle });
  return bundle;
}
