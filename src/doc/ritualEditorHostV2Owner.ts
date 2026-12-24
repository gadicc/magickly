import type { LockedRecoveryQueue } from "../offline/recovery";
import type {
  RitualEditorHostSessionV2,
  RitualEditorHostViewV2,
  RitualSourceHostOptionsV2,
} from "./ritualEditorHostV2Session";
import { peekRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";
import type { RetiredRitualEditorsV2 } from "./ritualRetiredRecoveryV2";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

/** Cached UI presentation; Core remains the sole content/protocol authority. */
export interface RitualEditorOwnerSnapshotV2 {
  /** UI delivery version, independent of Core content sequence. */
  readonly version: number;
  readonly core: RitualEditorHostSessionV2 | null;
  readonly view: RitualEditorHostViewV2 | null;
  readonly document: RitualSemanticDocumentV2 | null;
  readonly issue: "construction" | "capture" | null;
}

/** Client-only factories, stable for one load. Construction has no I/O; Core
 * starts only after the host commits in a connected light-DOM document.
 */
export interface RitualEditorOwnerPortsV2 {
  /** App-lived opaque persistence queue; supply before enabling verified sessions. */
  readonly recovery?: LockedRecoveryQueue;
  /** Same app-lived queue pairing; production supplies this with recovery. */
  readonly retiredRecovery?: RetiredRitualEditorsV2;
  create(
    options: Pick<RitualSourceHostOptionsV2, "current" | "changed">,
  ): RitualEditorHostSessionV2;
  /** Keep protection alive during Activity hide, until accepted writes drain.
   * The caller must flush/export before external replacement or eviction.
   */
  installDeparture(core: RitualEditorHostSessionV2): () => void;
  /** Capture/retire the actual PM view while Core still owns callbacks. Source
   * layout cleanup has already captured its final synchronous input.
   */
  beforeDispose?(core: RitualEditorHostSessionV2): void;
}

// Client DOM ownership only: no request/account data or server-side registry.
const roots = new WeakMap<HTMLElement, RitualEditorHostOwnerV2>();

/** One React root's resource lifetime, not another draft coordinator.
 * Hidden Activity keeps Core, memory-only work and departure protection alive.
 * True root detachment disposes Core and drains its accepted writes. The owner
 * must not be reparented or placed in a detached/shadow container. Use a fresh
 * instance per load, and only one host per account/ritual, including hidden trees.
 */
export class RitualEditorHostOwnerV2 {
  private coreValue: RitualEditorHostSessionV2 | null = null;
  private node: HTMLElement | null = null;
  private captureAlive = true;
  private uiActive = false;
  private layoutToken: symbol | null = null;
  private passiveToken: symbol | null = null;
  private bootEpoch = 0;
  private observer: MutationObserver | null = null;
  private releaseGuard: (() => void) | null = null;
  private delivering = false;
  private publish: ((value: RitualEditorOwnerSnapshotV2) => void) | null = null;
  private closingValue: Promise<void> | null = null;
  private snapshotValue: RitualEditorOwnerSnapshotV2 = Object.freeze({
    version: 0,
    core: null,
    view: null,
    document: null,
    issue: null,
  });

  constructor(private readonly ports: RitualEditorOwnerPortsV2) {
    if (
      ports.retiredRecovery &&
      (!ports.recovery ||
        peekRitualEditorRecoveryV2(ports.recovery)?.retired !==
          ports.retiredRecovery)
    )
      throw new TypeError("Held recovery queue mismatch");
  }

  get snapshot(): RitualEditorOwnerSnapshotV2 {
    return this.snapshotValue;
  }
  get core(): RitualEditorHostSessionV2 | null {
    return this.coreValue;
  }
  /** Visibility gates user interactions, never final capture or autosave. */
  get active(): boolean {
    return this.uiActive && this.captureAlive;
  }
  /** Resource closure only; an injected recovery queue separately owns durability
   * and writer release. Await outside writer jobs. Null means no detach yet. */
  get closing(): Promise<void> | null {
    return this.closingValue;
  }
  /** Surface diagnostics never grant semantic authority or change protocol.
   * The UI freezes editing and offers recovery for this load.
   */
  reportCaptureIssue(): void {
    if (this.captureAlive && !this.snapshotValue.issue) this.update("capture");
  }
  private update(issue = this.snapshotValue.issue) {
    this.snapshotValue = Object.freeze({
      version: this.snapshotValue.version + 1,
      core: this.coreValue,
      view: this.coreValue?.view ?? null,
      document: this.coreValue?.document ?? null,
      issue,
    });
    this.deliver();
  }
  private deliver() {
    if (this.delivering) return;
    this.delivering = true;
    try {
      let sent: RitualEditorOwnerSnapshotV2 | null = null;
      while (sent !== this.snapshotValue) {
        sent = this.snapshotValue;
        try {
          this.publish?.(sent);
        } catch {
          // UI delivery cannot unwind capture or resource cleanup.
        }
      }
    } finally {
      this.delivering = false;
    }
  }

  /** Call from a dependency-stable layout effect. Keep delivery registered on
   * hide: React merges those queued updates into its reveal render. The version
   * backstop also refreshes a reused render synchronously before paint.
   */
  connect(
    node: HTMLElement,
    renderedVersion: number,
    publish: (value: RitualEditorOwnerSnapshotV2) => void,
  ): () => void {
    if (
      !this.captureAlive ||
      !node.isConnected ||
      node.getRootNode() !== node.ownerDocument
    )
      throw new Error("Editor root must be connected and owned");
    if (this.node && this.node !== node)
      throw new Error("A new editor root requires a fresh owner");
    const holder = roots.get(node);
    if (holder && holder !== this) throw new Error("Editor root already owned");
    roots.set(node, this);
    const token = Symbol("editor layout");
    this.node = node;
    this.layoutToken = token;
    this.uiActive = true;
    this.publish = publish;
    this.observer?.disconnect();
    this.observer = null;
    if (renderedVersion !== this.snapshotValue.version) this.deliver();
    // A Suspense fallback can disconnect layout effects while retaining passive
    // effects, including a startup whose earlier microtask was cancelled.
    if (this.passiveToken && !this.coreValue) this.scheduleBoot();
    return () => {
      if (this.layoutToken !== token) return;
      this.layoutToken = null;
      this.uiActive = false;
      ++this.bootEpoch;
      try {
        this.cancelTransfers();
      } finally {
        this.watchDetach(node);
      }
    };
  }

  /** Call from a dependency-stable passive effect. Defer initial construction
   * until predecessor cleanup/observation has begun releasing the same-key writer.
   */
  start(): () => void {
    const token = Symbol("editor passive");
    this.passiveToken = token;
    this.scheduleBoot();
    return () => {
      if (this.passiveToken !== token) return;
      this.passiveToken = null;
      ++this.bootEpoch;
      if (this.node && !this.node.isConnected) this.close();
    };
  }
  private scheduleBoot() {
    const epoch = ++this.bootEpoch;
    queueMicrotask(() => {
      if (
        epoch !== this.bootEpoch ||
        !this.captureAlive ||
        !this.uiActive ||
        !this.passiveToken ||
        !this.node?.isConnected ||
        this.coreValue ||
        this.snapshotValue.issue === "construction"
      )
        return;
      try {
        this.coreValue = this.ports.create({
          current: () => this.captureAlive,
          changed: () => {
            if (this.captureAlive) this.update();
          },
        });
        this.releaseGuard = this.ports.installDeparture(this.coreValue);
        this.update();
        void this.coreValue.start().catch(() => {
          if (this.captureAlive) this.update("construction");
        });
      } catch {
        this.update("construction");
      }
    });
  }
  private watchDetach(node: HTMLElement) {
    if (!this.captureAlive || this.observer) return;
    this.observer = new MutationObserver(() => {
      if (!node.isConnected) this.close();
    });
    this.observer.observe(node.ownerDocument, {
      childList: true,
      subtree: true,
    });
    // Layout cleanup can run after removal for a nonstandard caller; deletion
    // normally removes the DOM later in the same mutation traversal.
    if (!node.isConnected) this.close();
  }
  private cancelTransfers() {
    try {
      this.coreValue?.cancelSourceToVisual();
    } finally {
      this.coreValue?.cancelVisualToSource();
    }
  }
  private close() {
    if (!this.captureAlive) return;
    this.uiActive = false;
    ++this.bootEpoch;
    try {
      this.cancelTransfers();
    } catch {
      // A faulty cancellation adapter cannot skip physical capture/disposal.
    }
    try {
      if (this.coreValue) this.ports.beforeDispose?.(this.coreValue);
    } catch {
      this.update("capture");
    }
    try {
      if (this.coreValue && this.ports.recovery) {
        const handle = this.coreValue.captureRetirementRecovery({
          captureFailed: this.snapshotValue.issue === "capture",
        });
        if (handle) {
          this.ports.recovery.add(handle);
          this.ports.retiredRecovery?.retain(this.coreValue, handle);
        }
      }
    } finally {
      this.captureAlive = false;
      if (this.node && roots.get(this.node) === this) roots.delete(this.node);
      this.observer?.disconnect();
      this.observer = null;
      const core = this.coreValue;
      let closing: Promise<void>;
      try {
        closing = core?.dispose() ?? Promise.resolve();
      } catch {
        closing = Promise.reject(new Error("Editor cleanup failed"));
      }
      this.update();
      this.closingValue = closing
        .catch(() => {})
        .finally(() => {
          try {
            this.releaseGuard?.();
          } catch {
            // A guard's own cleanup cannot leave an unhandled close promise.
          } finally {
            this.releaseGuard = null;
            this.publish = null;
          }
        });
    }
  }
}
