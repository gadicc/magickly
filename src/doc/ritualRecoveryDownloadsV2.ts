"use client";

import type { BrowserOfflineRuntime } from "../offline/browserRuntime";
import type { OfflineLifecycleState } from "../offline/lifecycle";
import { isWellFormedRitualText } from "./ritualUnicode";

/** Scheduled URL cleanup, not an authority lease. Shared with native lifetime
 * diagnostics so their early-revocation margin follows the actual timer. */
export const RITUAL_RECOVERY_URL_LIFETIME_MS = 30_000;

const filenames = {
  held: "ritual-held-recovery.json",
  local: "ritual-editor-recovery.json",
  original: "ritual-upgrade-original.json",
  candidate: "ritual-upgrade-candidate.json",
  operation: "ritual-upgrade-operation.json",
  v1Draft: "ritual-upgrade-v1-draft.json",
  v1Publication: "ritual-upgrade-v1-publication.json",
  v2Draft: "ritual-upgrade-v2-draft.json",
  v2Publication: "ritual-upgrade-v2-publication.json",
} as const;
/** Fixed generic filenames; callers never put ritual/member identifiers in them. */
export type RitualRecoveryDownloadKindV2 = keyof typeof filenames;
type Runtime = Pick<BrowserOfflineRuntime, "subscribeState"> & {
  readonly coordinator: { readonly state: OfflineLifecycleState };
};
/** URL ownership only, never permission authority. Revocation prevents future URL
 * reads; it cannot retract a file or cancel a read the browser already started. */
export interface RitualRecoveryDownloadsV2 {
  /** True means click dispatched, not a completed/saved file. False means initiation
   * was unreliable: a file may still exist. current is checked synchronously and
   * never retained. Exact text is neither parsed nor stored in this owner. */
  download(
    text: string,
    kind: RitualRecoveryDownloadKindV2,
    current: () => boolean,
  ): boolean;
  /** Runtime-wide conservative revocation for definitive account/access loss.
   * It also revokes other rituals' live URLs. Ordinary close/load/route churn
   * only retires current callbacks, so initiated downloads keep their timers. */
  invalidate(): void;
}
class DownloadOwner implements RitualRecoveryDownloadsV2 {
  private readonly urls = new Map<
    string,
    ReturnType<typeof setTimeout> | null
  >();
  private unsubscribe: (() => void) | null = null;
  private serial = 0;
  private dead: boolean;
  constructor(private readonly runtime: Runtime) {
    this.dead =
      runtime.coordinator.state.phase === "disposed" ||
      runtime.coordinator.state.lockReason === "dispose";
  }
  private stopObserving() {
    const stop = this.unsubscribe;
    this.unsubscribe = null;
    try {
      stop?.();
    } catch {
      /* Metadata cleanup cannot retain URLs. */
    }
  }
  private revoke(url: string) {
    if (!this.urls.has(url)) return;
    const timer = this.urls.get(url);
    this.urls.delete(url);
    if (timer !== null && timer !== undefined) clearTimeout(timer);
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* Valid browser Blob URLs have a nonthrowing revoke operation. */
    } finally {
      if (this.urls.size === 0) this.stopObserving();
    }
  }
  invalidate() {
    this.serial++;
    for (const url of [...this.urls.keys()]) {
      try {
        this.revoke(url);
      } catch {
        /* Attempt every owned URL. */
      }
    }
  }
  private dispose() {
    this.dead = true;
    this.invalidate();
    this.stopObserving();
  }
  private observe(): boolean {
    if (this.unsubscribe) return !this.dead;
    let previous = this.runtime.coordinator.state;
    const stop = this.runtime.subscribeState((state) => {
      try {
        if (state.generation < previous.generation) return;
        if (state.phase === "disposed" || state.lockReason === "dispose") {
          this.dispose();
          return;
        }
        const identityChanged =
          state.account?.ownerId !== previous.account?.ownerId ||
          state.account?.epoch !== previous.account?.epoch;
        // General lifecycle generation also changes for visibility/cache checks.
        // Only a new hard identity fence supplements actual owner/epoch changes.
        // Expiry/clock/storage deliberately do not revoke; the timer is scheduled
        // cleanup, not a wall-clock authority lease.
        const hardFence =
          state.generation > previous.generation &&
          (state.lockReason === "signout" ||
            (state.lockReason === "account" && !state.revalidating));
        const missed = state.generation > previous.generation + 1;
        previous = state;
        if (identityChanged || hardFence || missed) this.invalidate();
      } catch {
        // State listeners must never interrupt the runtime's signout fan-out.
        this.invalidate();
      }
    });
    // subscribeState delivers synchronously, including an already disposed state.
    if (this.dead) stop();
    else this.unsubscribe = stop;
    return !this.dead;
  }
  download(
    text: string,
    kind: RitualRecoveryDownloadKindV2,
    current: () => boolean,
  ): boolean {
    const available = () => {
      try {
        return !this.dead && current() === true;
      } catch {
        return false;
      }
    };
    if (
      this.runtime.coordinator.state.phase === "disposed" ||
      this.runtime.coordinator.state.lockReason === "dispose"
    )
      this.dispose();
    if (
      !available() ||
      typeof text !== "string" ||
      !Object.hasOwn(filenames, kind) ||
      !isWellFormedRitualText(text)
    )
      return false;
    let url: string | null = null;
    let link: HTMLAnchorElement | null = null;
    try {
      const serial = this.serial;
      if (!this.observe() || !available() || this.serial !== serial)
        return false;
      url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const ownedUrl = url;
      this.urls.set(ownedUrl, null);
      this.urls.set(
        ownedUrl,
        setTimeout(
          () => this.revoke(ownedUrl),
          RITUAL_RECOVERY_URL_LIFETIME_MS,
        ),
      );
      if (!available() || this.serial !== serial) return false;
      link = document.createElement("a");
      link.href = url;
      link.download = filenames[kind];
      document.body.append(link);
      if (!available() || this.serial !== serial) return false;
      link.click();
      if (!available() || this.serial !== serial) return false;
      url = null; // The bounded URL owner, not this presentation, now owns it.
      return true;
    } catch {
      return false;
    } finally {
      try {
        link?.remove();
      } finally {
        if (url !== null) this.revoke(url);
        if (this.urls.size === 0) this.stopObserving();
      }
    }
  }
}
const owners = new WeakMap<Runtime, DownloadOwner>();
/** Side-effect-free lookup for the actual app-lived browser runtime. Old module
 * copies independently retain their live URL timers/subscriptions until empty;
 * unlike held recovery, URLs never need discovery from a replacement owner. */
export function getRitualRecoveryDownloadsV2(
  runtime: BrowserOfflineRuntime,
): RitualRecoveryDownloadsV2 {
  let owner = owners.get(runtime);
  if (!owner) {
    owner = new DownloadOwner(runtime);
    owners.set(runtime, owner);
  }
  return owner;
}
