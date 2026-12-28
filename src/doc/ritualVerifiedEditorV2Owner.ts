"use client";

import type { ReactElement } from "react";
import { createUuidV7, isUuidV7 } from "../lib/ids";
import {
  type BrowserOfflineRuntime,
  getBrowserOfflineRuntime,
} from "../offline/browserRuntime";
import type { OfflineLifecycleState } from "../offline/lifecycle";
import {
  parseRitualPermissionResponse,
  type RitualPermissionResponseV1,
} from "../offline/permissionContract";
import { retainsOnlineEditorIdentity } from "./onlineEditorIdentity";
import { RitualEditorProtectionV2 } from "./RitualEditorProtectedViewV2";
import type { RitualHeldRecoveryPanelV2Props } from "./RitualHeldRecoveryPanelV2";
import { createRitualBrowserAdaptersV2 } from "./ritualBrowserAdaptersV2";
import type { RitualBrowserScopeV2 } from "./ritualBrowserAdaptersV2Factory";
import {
  getRitualEditorRecoveryV2,
  type RitualEditorRecoveryV2,
} from "./ritualEditorRecoveryV2";
import { createRitualHeldRecoveryAccessV2 } from "./ritualHeldRecoveryAccessV2";
import {
  getRitualRecoveryDownloadsV2,
  type RitualRecoveryDownloadKindV2,
  type RitualRecoveryDownloadsV2,
} from "./ritualRecoveryDownloadsV2";
import { isWellFormedRitualText } from "./ritualUnicode";
import type {
  RitualUpgradeCoordinatorV2,
  RitualUpgradeCoordinatorViewV2,
  RitualUpgradeLocalRecoveryV2,
} from "./ritualUpgradeCoordinatorV2";
import type { AcceptedSqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";

/** Client-only presentation owned by one account/ritual/load. Never serialize
 * it into server props, persistence or diagnostics. Source-bearing fields belong
 * only inside the protected enclosure; metadata UI uses counts/action furniture. */
export interface RitualVerifiedEditorSnapshotV2 {
  readonly version: number;
  readonly phase:
    | "idle"
    | "verifying"
    | "held"
    | "upgrade"
    | "normal"
    | "unavailable"
    | "retired"
    | "disposed";
  readonly heldCount: number;
  readonly host: ReactElement | null;
  readonly upgrade: RitualUpgradeCoordinatorViewV2 | null;
  readonly recoveryGeneration: string | null;
  readonly heldPanel: HeldPanel | null;
  readonly controller: RitualUpgradeCoordinatorV2 | null;
  readonly reopenBlocked: boolean;
  readonly unavailableReason: "browser" | "ownership" | "discarded" | null;
}

type HeldPanel = Pick<
  RitualHeldRecoveryPanelV2Props,
  "generation" | "ownerId" | "ritualId" | "registry" | "access" | "download"
>;

/** A body-free terminal load can close/reopen without evicting a mounted Core
 * or an active Save/recovery action. Healthy upgrade review stays in its flow. */
export function canReopenVerifiedEditorV2(
  snapshot: RitualVerifiedEditorSnapshotV2,
): boolean {
  if (
    snapshot.host ||
    snapshot.upgrade?.busy ||
    snapshot.recoveryGeneration ||
    snapshot.reopenBlocked ||
    snapshot.unavailableReason === "browser" ||
    (snapshot.phase === "held" && snapshot.heldCount > 0)
  )
    return false;
  if (["held", "unavailable", "retired"].includes(snapshot.phase)) return true;
  return (
    snapshot.phase === "upgrade" &&
    (["read-only", "handoff"].includes(snapshot.upgrade?.phase ?? "") ||
      (snapshot.upgrade?.phase === "recovery" &&
        snapshot.upgrade.issue === "local"))
  );
}

/** Bound ignored shared-runtime work too: AbortSignal alone cannot stop a
 * refresh that is queued elsewhere or a fetch implementation ignoring abort. */
async function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let stop = () => {};
  const deadline = new Promise<never>((_, reject) => {
    stop = () => reject(new DOMException("Editor check stopped", "AbortError"));
    signal.addEventListener("abort", stop, { once: true });
  });
  const timer = setTimeout(stop, 10_000);
  try {
    if (signal.aborted) stop();
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
const denies = (permission: RitualPermissionResponseV1 | null) =>
  permission?.kind === "denied" ||
  permission?.kind === "authentication-required" ||
  (permission?.kind === "granted" && !permission.grant.sourceEdit);

/** One committed load's verified lifetime. Fixed runtime/transport/store entry
 * points only; scope IDs are expectations, never authority. Activity hide keeps
 * background account observation alive. Actual detach and hard authority loss
 * close new IO synchronously, then remove the protected enclosure. Existing
 * Host/queue owners still perform final physical capture and accepted writes. */
export class RitualVerifiedEditorV2Owner {
  readonly protection = new RitualEditorProtectionV2();
  private readonly scope: Readonly<RitualBrowserScopeV2>;
  private root: HTMLElement | null = null;
  private visible = false;
  private layout: symbol | null = null;
  private passive: symbol | null = null;
  private boot = 0;
  private started = false;
  private disposed = false;
  private normalClosed = false;
  private verified = false;
  private identity: { ownerId: string; epoch: string } | null = null;
  private runtime: BrowserOfflineRuntime | null = null;
  private previousState: OfflineLifecycleState | null = null;
  private recovery: RitualEditorRecoveryV2 | null = null;
  private downloads: RitualRecoveryDownloadsV2 | null = null;
  private adapters: ReturnType<typeof createRitualBrowserAdaptersV2> | null =
    null;
  private controller: RitualUpgradeCoordinatorV2 | null = null;
  private readonly normalAbort = new AbortController();
  private observer: MutationObserver | null = null;
  private removers: Array<() => void> = [];
  private stopChecks: (() => void) | null = null;
  private checking = false;
  private closing: Promise<void> | null = null;
  private controllerClosing: Promise<boolean> | null = null;
  private recoveryAction: { abort: AbortController; panel: HeldPanel } | null =
    null;
  private readonly listeners = new Set<() => void>();
  private snapshot: RitualVerifiedEditorSnapshotV2 = Object.freeze({
    version: 0,
    phase: "idle",
    heldCount: 0,
    host: null,
    upgrade: null,
    recoveryGeneration: null,
    heldPanel: null,
    controller: null,
    reopenBlocked: false,
    unavailableReason: null,
  });

  /** Pure allocation, including speculative/StrictMode instances. */
  constructor(
    scope: RitualBrowserScopeV2,
    private readonly reveal: () => void,
  ) {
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
      throw new TypeError("Invalid verified editor load");
    this.scope = Object.freeze({
      ownerId: scope.ownerId,
      ritualId: scope.ritualId,
      generation: scope.generation,
    });
  }

  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private publish(patch: Partial<RitualVerifiedEditorSnapshotV2>) {
    this.snapshot = Object.freeze({
      ...this.snapshot,
      ...patch,
      version: this.snapshot.version + 1,
    });
    this.notify();
  }
  private notify() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Presentation cannot restore retired authority or unwind cleanup.
      }
    }
  }
  private connected = () => !this.disposed && !!this.root?.isConnected;
  /** Visibility is an extra action fence, never a grant. */
  readonly actionCurrent = () => this.visible && this.normalCurrent();
  private normalCurrent = () =>
    this.connected() &&
    !this.normalClosed &&
    this.verified &&
    this.protection.connected &&
    !!this.runtime &&
    !!this.identity &&
    retainsOnlineEditorIdentity(this.runtime.coordinator.state, this.identity);

  /** Stable layout owner; the root is the wrapper's, not a child editor's node. */
  connect(root: HTMLElement): () => void {
    if (this.disposed) return () => {};
    if (!root.isConnected || root.getRootNode() !== root.ownerDocument)
      throw new Error("Verified editor needs a connected light-DOM root");
    if (this.root && this.root !== root)
      throw new Error("Verified editor load cannot be reparented");
    this.root = root;
    this.visible = true;
    const token = Symbol("verified editor layout");
    this.layout = token;
    this.observer?.disconnect();
    this.observer = null;
    if (this.passive) this.scheduleStart();
    return () => {
      if (this.layout !== token) return;
      this.layout = null;
      this.visible = false;
      this.closeRecovery();
      ++this.boot;
      this.observer = new MutationObserver(() => {
        if (!root.isConnected) void this.dispose();
      });
      this.observer.observe(root.ownerDocument, {
        childList: true,
        subtree: true,
      });
      if (!root.isConnected) void this.dispose();
    };
  }
  /** Call only from the committed wrapper passive effect. */
  start(): () => void {
    const token = Symbol("verified editor passive");
    this.passive = token;
    this.scheduleStart();
    return () => {
      if (this.passive !== token) return;
      this.passive = null;
      ++this.boot;
      if (this.root && !this.root.isConnected) void this.dispose();
    };
  }
  private scheduleStart() {
    const boot = ++this.boot;
    queueMicrotask(() => {
      if (
        boot !== this.boot ||
        this.started ||
        !this.passive ||
        !this.visible ||
        !this.connected() ||
        !this.protection.connected
      )
        return;
      this.started = true;
      void this.initialize().catch(() => this.retire("unavailable"));
    });
  }

  private async permission(
    current: () => boolean,
    signal = this.normalAbort.signal,
  ) {
    const request = {
      version: 1 as const,
      requestId: createUuidV7(),
      expectedActorId: this.scope.ownerId,
      ritualId: this.scope.ritualId,
    };
    const result = await createRitualHeldRecoveryAccessV2(current).verify(
      request,
      signal,
    );
    return current()
      ? parseRitualPermissionResponse(request, result, {
          status: 200,
          sameOrigin: true,
          uncached: true,
        })
      : null;
  }
  private async initialize() {
    if (!this.connected() || this.normalClosed) return;
    this.publish({ phase: "verifying" });
    if (!this.connected() || this.normalClosed) return;
    const runtime = getBrowserOfflineRuntime();
    this.runtime = runtime;
    this.previousState = runtime.coordinator.state;
    if (
      this.previousState.phase === "disposed" ||
      this.previousState.lockReason === "dispose"
    )
      return this.retire("unavailable");
    this.recovery = getRitualEditorRecoveryV2(runtime.recovery);
    this.downloads = getRitualRecoveryDownloadsV2(runtime);
    this.removers.push(
      runtime.subscribeState((state) => this.runtimeState(state)),
    );
    this.removers.push(runtime.recovery.subscribe(() => this.refreshHeld()));
    await bounded(runtime.start(), this.normalAbort.signal);
    if (!this.connected() || this.normalClosed) return;
    const refreshed = await bounded(
      runtime.refreshVerifiedAccount(),
      this.normalAbort.signal,
    );
    if (!this.connected() || this.normalClosed) return;
    const state = runtime.coordinator.state;
    if (
      !refreshed ||
      state.phase !== "ready" ||
      state.cleanupPending ||
      state.account?.ownerId !== this.scope.ownerId
    )
      return this.retire("unavailable");
    this.identity = Object.freeze({
      ownerId: state.account.ownerId,
      epoch: state.account.epoch,
    });
    const initialCurrent = () =>
      this.connected() &&
      !this.normalClosed &&
      !!this.identity &&
      retainsOnlineEditorIdentity(runtime.coordinator.state, this.identity);
    const permission = await this.permission(initialCurrent);
    if (!initialCurrent()) return;
    if (permission?.kind !== "granted" || !permission.grant.sourceEdit)
      return this.retire(denies(permission) ? "retired" : "unavailable");
    this.verified = true;
    if (!this.normalCurrent()) return this.retire("unavailable");
    this.installChecks();
    this.refreshHeld();
    if (this.snapshot.heldCount) {
      this.publish({ phase: "held" });
      return;
    }
    if (typeof navigator.locks?.request !== "function")
      return this.retire("unavailable", "browser");
    this.adapters = createRitualBrowserAdaptersV2(
      this.scope,
      this.normalCurrent,
    );
    const controller = this.adapters.createCoordinator(() =>
      this.coordinatorChanged(),
    );
    this.controller = controller;
    this.publish({ upgrade: controller.view, controller });
    await controller.start();
    if (!this.normalCurrent()) return;
    this.refreshHeld();
    if (!this.normalCurrent()) return;
    if (this.snapshot.heldCount) {
      this.publish({ phase: "held", upgrade: null, controller: null });
      this.closeController();
      return;
    }
    if (["saved", "confirmed"].includes(controller.view.phase)) {
      const delivery = await controller.handoff();
      if (delivery) {
        this.acceptHandoff(delivery);
        return;
      }
    }
    if (this.normalCurrent() && this.snapshot.phase !== "unavailable")
      this.publish({ phase: "upgrade", upgrade: controller.view });
  }
  private refreshHeld() {
    if (this.disposed || !this.recovery) return;
    const count = this.recovery.retired.has(
      this.scope.ownerId,
      this.scope.ritualId,
    ).length;
    // Queue status can change without changing the number of held copies.
    this.publish({ heldCount: count });
  }
  /** Metadata/actions survive a permanently closed normal lane. Each registry
   * operation still obtains its own fresh server nonce; this never refreshes or
   * unfences the normal browser runtime. */
  get heldPanel(): HeldPanel | null {
    return this.snapshot.heldPanel;
  }
  openRecovery(): boolean {
    if (
      !this.connected() ||
      !this.visible ||
      !this.recovery ||
      !this.downloads ||
      !this.runtime
    )
      return false;
    const state = this.runtime.coordinator.state;
    if (
      state.phase === "disposed" ||
      (state.account && state.account.ownerId !== this.scope.ownerId)
    )
      return false;
    this.closeRecovery(false);
    const abort = new AbortController(),
      generation = createUuidV7();
    const current = () =>
      this.connected() &&
      this.visible &&
      !abort.signal.aborted &&
      this.recoveryAction?.panel.generation === generation &&
      this.runtime?.coordinator.state.phase !== "disposed" &&
      (!this.runtime?.coordinator.state.account ||
        this.runtime.coordinator.state.account.ownerId === this.scope.ownerId);
    const transport = createRitualHeldRecoveryAccessV2(current);
    const panel: HeldPanel = Object.freeze({
      generation,
      ownerId: this.scope.ownerId,
      ritualId: this.scope.ritualId,
      registry: this.recovery.retired,
      access: Object.freeze({
        current,
        verify: async (request, signal) => {
          if (
            !current() ||
            signal.aborted ||
            request.expectedActorId !== this.scope.ownerId ||
            request.ritualId !== this.scope.ritualId
          )
            return null;
          const controller = new AbortController();
          const stop = () => controller.abort();
          signal.addEventListener("abort", stop, { once: true });
          abort.signal.addEventListener("abort", stop, { once: true });
          try {
            const result = await transport.verify(request, controller.signal);
            if (!current() || signal.aborted) return null;
            const permission = parseRitualPermissionResponse(request, result, {
              status: 200,
              sameOrigin: true,
              uncached: true,
            });
            if (denies(permission)) {
              if (!this.normalClosed) this.retire("retired");
              else {
                this.downloads?.invalidate();
                this.closeRecovery();
              }
              return null;
            }
            return permission;
          } catch {
            return null;
          } finally {
            signal.removeEventListener("abort", stop);
            abort.signal.removeEventListener("abort", stop);
            controller.abort();
          }
        },
      }),
      download: (json, uiCurrent) => {
        const available = () => current() && uiCurrent();
        return (
          available() &&
          this.downloads!.download(json, "held", available) &&
          available()
        );
      },
    });
    this.recoveryAction = { abort, panel };
    this.publish({ recoveryGeneration: generation, heldPanel: panel });
    return true;
  }
  closeRecovery(notify = true): void {
    if (!this.recoveryAction) return;
    const action = this.recoveryAction;
    this.recoveryAction = null;
    action.abort.abort();
    if (notify) this.publish({ recoveryGeneration: null, heldPanel: null });
  }
  /** Reopen only a body-free load. Drain its existing coordinator before the
   * caller bumps the React key; held Core memory keeps its original queue/key.
   * A stalled drain leaves metadata recovery available instead of hanging UI. */
  async prepareReopen(signal: AbortSignal): Promise<boolean> {
    if (
      signal.aborted ||
      !this.connected() ||
      !this.visible ||
      !canReopenVerifiedEditorV2(this.snapshot)
    )
      return false;
    this.retire("unavailable");
    try {
      const closed = await bounded(this.closeController(), signal);
      return closed && this.connected() && this.visible && !signal.aborted;
    } catch {
      return false;
    }
  }
  /** Read-only export access to persistent copies after coordinator handoff.
   * Existing app stores own schema/connection lifecycle; this never deletes,
   * acknowledges, imports or retries a row. Fresh permission per action. */
  async readStoredRecovery(
    signal: AbortSignal,
    uiCurrent: () => boolean,
  ): Promise<RitualUpgradeLocalRecoveryV2 | null> {
    const current = () =>
      !signal.aborted &&
      this.actionCurrent() &&
      this.snapshot.phase === "normal" &&
      uiCurrent();
    if (!current() || !this.adapters) return null;
    // Firefox111 has no AbortSignal.any. Either lifetime stops the UI wait.
    const abort = new AbortController();
    const stop = () => abort.abort();
    signal.addEventListener("abort", stop, { once: true });
    this.normalAbort.signal.addEventListener("abort", stop, { once: true });
    try {
      // Observe received denial under authority even if the UI stopped waiting.
      // A cancelled transport without a valid reply remains unknown.
      // A started authority check may finish after ordinary dialog closure;
      // normal retirement still cancels it. Late grants never authorize UI IO.
      const permissionWork = this.permission(
        this.normalCurrent,
        this.normalAbort.signal,
      ).then((permission) => {
        if (this.normalCurrent() && denies(permission)) this.retire("retired");
        return permission;
      });
      const permission = await bounded(permissionWork, abort.signal);
      if (!current()) return null;
      if (permission?.kind !== "granted" || !permission.grant.sourceEdit)
        return null;
      const local = await bounded(
        this.adapters.inspectLocalRecovery(),
        abort.signal,
      );
      return current() ? local : null;
    } catch {
      return null;
    } finally {
      signal.removeEventListener("abort", stop);
      this.normalAbort.signal.removeEventListener("abort", stop);
      abort.abort();
    }
  }

  /** Mandatory upgrade supplier; forward both committed UI and verified scope. */
  downloadUpgrade(
    text: string,
    kind: RitualRecoveryDownloadKindV2,
    uiCurrent: () => boolean,
  ): boolean {
    const current = () => this.actionCurrent() && uiCurrent();
    return (
      current() && !!this.downloads?.download(text, kind, current) && current()
    );
  }
  get upgradeController(): RitualUpgradeCoordinatorV2 | null {
    return this.snapshot.controller;
  }
  private coordinatorChanged() {
    if (
      !this.normalCurrent() ||
      !this.controller ||
      this.snapshot.controller !== this.controller
    )
      return;
    if (this.controller.view.phase === "access-changed")
      return this.retire("retired");
    this.publish({ upgrade: this.controller.view });
  }
  /** Only the controller's actual fresh-source handoff can supply this value. */
  acceptHandoff(delivery: AcceptedSqlSemanticSourceV2): boolean {
    if (
      !this.normalCurrent() ||
      this.snapshot.host !== null ||
      this.snapshot.phase === "normal" ||
      this.controller?.view.phase !== "handoff" ||
      !this.adapters ||
      !this.recovery ||
      !this.downloads
    )
      return false;
    this.refreshHeld();
    if (!this.normalCurrent()) return false;
    if (this.snapshot.heldCount) {
      this.publish({ phase: "held", upgrade: null, controller: null });
      this.closeController();
      return false;
    }
    const host = this.adapters.normalHost(
      delivery,
      this.reveal,
      this.recovery,
      this.downloads,
      () => {
        if (this.normalCurrent() && this.snapshot.phase === "normal")
          this.retire("unavailable", "ownership");
      },
      () => {
        if (this.normalCurrent() && this.snapshot.phase === "normal")
          this.retire("unavailable", "discarded");
      },
    );
    if (!host) {
      this.retire("unavailable");
      return false;
    }
    this.publish({ phase: "normal", host, upgrade: null, controller: null });
    this.closeController();
    return true;
  }
  private runtimeState(state: OfflineLifecycleState) {
    if (this.disposed) return;
    const previous = this.previousState;
    this.previousState = state;
    const hadAccount = !!previous?.account;
    const hard =
      !!previous &&
      ((hadAccount &&
        (previous.account?.ownerId !== state.account?.ownerId ||
          previous.account?.epoch !== state.account?.epoch)) ||
        state.phase === "disposed" ||
        (state.generation > previous.generation &&
          (["signout", "dispose"].includes(state.lockReason ?? "") ||
            (hadAccount &&
              state.lockReason === "account" &&
              !state.revalidating))));
    if (
      !this.normalClosed &&
      this.identity &&
      !retainsOnlineEditorIdentity(state, this.identity)
    )
      this.retire("retired");
    else if (hard) {
      this.downloads?.invalidate();
      this.closeRecovery();
    } else if (
      this.recoveryAction &&
      state.account &&
      state.account.ownerId !== this.scope.ownerId
    ) {
      this.closeRecovery();
    }
  }
  private installChecks() {
    const check = () => {
      if (document.visibilityState !== "hidden") void this.recheck();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 60_000);
    this.stopChecks = () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }
  private async recheck() {
    if (this.checking || !this.normalCurrent() || !this.runtime) return;
    this.checking = true;
    try {
      await bounded(
        this.runtime.refreshVerifiedAccount(),
        this.normalAbort.signal,
      );
      if (!this.normalCurrent()) return;
      const permission = await this.permission(this.normalCurrent);
      if (this.normalCurrent() && denies(permission)) this.retire("retired");
    } catch {
      // Temporary failure cannot revoke an already verified online identity.
    } finally {
      this.checking = false;
    }
  }
  private retire(
    phase: "retired" | "unavailable" | "disposed",
    reason: RitualVerifiedEditorSnapshotV2["unavailableReason"] = null,
  ) {
    if (this.normalClosed) return;
    this.normalClosed = true;
    this.verified = false;
    this.closeRecovery(false);
    this.normalAbort.abort();
    this.stopChecks?.();
    this.stopChecks = null;
    this.snapshot = Object.freeze({
      ...this.snapshot,
      version: this.snapshot.version + 1,
      phase,
      host: null,
      upgrade: null,
      recoveryGeneration: null,
      heldPanel: null,
      controller: null,
      unavailableReason: reason,
    });
    // Close new IO above BEFORE disconnecting any native editor DOM.
    if (phase === "retired") this.downloads?.invalidate();
    this.protection.retire();
    this.notify();
    this.closeController();
  }
  private closeController(): Promise<boolean> {
    if (this.controllerClosing) return this.controllerClosing;
    try {
      const closed = this.controller
        ? this.controller.dispose().then(
            () => true,
            () => false,
          )
        : Promise.resolve(true);
      this.controllerClosing = closed.then((success) => {
        if (!success && !this.disposed) this.publish({ reopenBlocked: true });
        return success;
      });
    } catch {
      this.controllerClosing = Promise.resolve(false);
      if (!this.disposed) this.publish({ reopenBlocked: true });
    }
    return this.controllerClosing;
  }
  /** Actual load detachment only, never ordinary connected Activity cleanup. */
  dispose(): Promise<void> {
    if (this.closing) return this.closing;
    this.disposed = true;
    this.visible = false;
    this.layout = null;
    this.passive = null;
    this.closeRecovery(false);
    ++this.boot;
    if (this.normalClosed)
      this.publish({
        phase: "disposed",
        host: null,
        upgrade: null,
        recoveryGeneration: null,
        heldPanel: null,
        controller: null,
      });
    else this.retire("disposed");
    this.observer?.disconnect();
    this.observer = null;
    for (const remove of this.removers.splice(0)) remove();
    this.adapters = null;
    this.closing = this.closeController().then(() => {});
    return this.closing;
  }
}
