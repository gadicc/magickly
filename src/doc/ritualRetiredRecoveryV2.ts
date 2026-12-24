"use client";

import { createUuidV7, isUuidV7 } from "../lib/ids";
import {
  parseRitualPermissionResponse,
  type RitualPermissionRequestV1,
  type RitualPermissionResponseV1,
} from "../offline/permissionContract";
import type {
  LockedRecoveryHandle,
  LockedRecoveryQueue,
} from "../offline/recovery";
import type {
  RitualEditorHostSessionV2,
  RitualRetirementInfoV2,
} from "./ritualEditorHostV2Session";

/** Text-free metadata for one held instance, independent of another load. */
export interface RitualHeldRecoveryV2 extends RitualRetirementInfoV2 {
  readonly entryId: string;
}
/** Fresh permission-only verifier. It must use the exact supplied nonce and
 * same-origin/no-store transport; source content is neither needed nor returned.
 * Current binds the committed UI generation, including sign-out and close. */
export interface RitualHeldRecoveryAccessV2 {
  verify(
    request: RitualPermissionRequestV1,
    signal: AbortSignal,
  ): Promise<RitualPermissionResponseV1 | null>;
  current(): boolean;
}
interface Entry {
  readonly core: RitualEditorHostSessionV2;
  readonly handle: LockedRecoveryHandle;
}
const canonical = (value: string) =>
  isUuidV7(value) && value === value.toLowerCase();

/** App-lived private references, paired with the existing opaque recovery queue.
 * Nothing restores editor authority or exposes a Core. Active UI wiring remains
 * separately gated; every action performs its own fresh server verification. */
export class RetiredRitualEditorsV2 {
  private readonly entries = new Map<string, Entry>();
  private readonly ids = new WeakMap<RitualEditorHostSessionV2, string>();
  constructor(private readonly queue: LockedRecoveryQueue) {
    queue.subscribe(() => this.prune());
  }
  /** Keep owner registration and later resolution on the same app-lived queue. */
  ownsQueue(queue: LockedRecoveryQueue): boolean {
    return this.queue === queue;
  }
  private prune() {
    for (const [entryId, entry] of this.entries) {
      const info = entry.core.retirementInfo(entry.handle);
      if (info?.status === "complete" || info?.status === "resolved") {
        this.entries.delete(entryId);
        this.ids.delete(entry.core);
      }
    }
  }
  /** Register only the actual Core's immutable obligation, deduplicating identity.
   * The owner registers in the queue first; this also makes registration idempotent. */
  retain(core: RitualEditorHostSessionV2, handle: LockedRecoveryHandle): void {
    const info = core.retirementInfo(handle);
    if (!info) throw new TypeError("Foreign recovery handle");
    if (info.status === "complete" || info.status === "resolved") return;
    if (this.ids.has(core)) return;
    const entryId = createUuidV7();
    this.entries.set(entryId, { core, handle });
    this.ids.set(core, entryId);
    this.queue.add(handle);
  }
  /** No title/source is disclosed, including to an unauthenticated presentation. */
  has(ownerId: string, ritualId: string): readonly RitualHeldRecoveryV2[] {
    this.prune();
    if (!canonical(ownerId) || !canonical(ritualId)) return [];
    const result: RitualHeldRecoveryV2[] = [];
    for (const [entryId, { core, handle }] of this.entries) {
      if (
        core.recoveryIdentity.ownerId !== ownerId ||
        core.recoveryIdentity.ritualId !== ritualId
      )
        continue;
      const info = core.retirementInfo(handle);
      if (info) result.push(Object.freeze({ entryId, ...info }));
    }
    return result;
  }
  /** Construct scoped actions without I/O. A stale DTO cannot substitute for
   * verify(): each invocation receives a new nonce bound to the held Core's IDs. */
  open(ownerId: string, ritualId: string, access: RitualHeldRecoveryAccessV2) {
    const exported = new Map<string, number>();
    const current = (signal: AbortSignal) => {
      try {
        return access.current() === true && !signal.aborted;
      } catch {
        return false;
      }
    };
    const authorized = async (
      entryId: string,
      signal: AbortSignal,
    ): Promise<Entry | null> => {
      this.prune();
      const entry = this.entries.get(entryId);
      if (
        !entry ||
        !canonical(ownerId) ||
        !canonical(ritualId) ||
        !current(signal) ||
        entry.core.recoveryIdentity.ownerId !== ownerId ||
        entry.core.recoveryIdentity.ritualId !== ritualId
      )
        return null;
      const request: RitualPermissionRequestV1 = {
        version: 1,
        requestId: createUuidV7(),
        expectedActorId: entry.core.recoveryIdentity.ownerId,
        ritualId: entry.core.recoveryIdentity.ritualId,
      };
      let cancel = () => {};
      const aborted = new Promise<null>((resolve) => {
        cancel = () => resolve(null);
        signal.addEventListener("abort", cancel, { once: true });
      });
      try {
        const reply = await Promise.race([
          Promise.resolve().then(() =>
            current(signal) ? access.verify(request, signal) : null,
          ),
          aborted,
        ]);
        if (!current(signal) || this.entries.get(entryId) !== entry)
          return null;
        const permission = parseRitualPermissionResponse(request, reply, {
          status: 200,
          sameOrigin: true,
          uncached: true,
        });
        return permission?.kind === "granted" &&
          permission.grant.sourceEdit === true &&
          permission.ownerId === entry.core.recoveryIdentity.ownerId &&
          permission.ritualId === entry.core.recoveryIdentity.ritualId &&
          permission.grant.ownerId === permission.ownerId &&
          permission.grant.ritualId === permission.ritualId
          ? entry
          : null;
      } catch {
        return null;
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    };
    const release = async (
      entryId: string,
      signal: AbortSignal,
      saved: boolean,
    ): Promise<boolean> => {
      const entry = await authorized(entryId, signal);
      if (
        !entry ||
        !current(signal) ||
        (saved &&
          (!exported.has(entryId) ||
            !entry.core.retirementInfo(entry.handle)?.exportable))
      )
        return false;
      // Teardown can deliver newer physical data while fresh verification is
      // pending. An earlier complete download cannot acknowledge a partial copy.
      // This binds captured content/physical data; late receipt evidence may still
      // settle independently in the durable slot without changing that content.
      if (saved) {
        try {
          const file = entry.core.exportRetirementJson(entry.handle);
          if (!file.complete || exported.get(entryId) !== file.revision)
            return false;
        } catch {
          return false;
        }
      }
      // Consent + fresh verification bind the start. Completion remains local
      // after presentation retirement; a stale presentation gets no result grant.
      try {
        await entry.core.resolveRetirementRecovery(entry.handle);
        if (!(await this.queue.recheckResolved(entry.handle))) return false;
      } catch {
        return false;
      }
      this.prune();
      return current(signal);
    };
    return Object.freeze({
      exportJson: async (
        entryId: string,
        signal: AbortSignal,
      ): Promise<string | null> => {
        const entry = await authorized(entryId, signal);
        if (
          !entry ||
          !current(signal) ||
          !entry.core.retirementInfo(entry.handle)?.exportable
        )
          return null;
        try {
          const file = entry.core.exportRetirementJson(entry.handle),
            json = file.json;
          if (
            !current(signal) ||
            !entry.core.retirementInfo(entry.handle)?.exportable
          )
            return null;
          if (file.complete) exported.set(entryId, file.revision);
          else exported.delete(entryId);
          return json;
        } catch {
          return null;
        }
      },
      /** Explicit discard confirmation is required at the trusted UI boundary. */
      discard: (entryId: string, signal: AbortSignal) =>
        release(entryId, signal, false),
      /** Explicit saved-file acknowledgement; a prior scoped export is required. */
      confirmSavedAndRelease: (entryId: string, signal: AbortSignal) =>
        release(entryId, signal, true),
    });
  }
}
