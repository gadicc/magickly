import { isUuidV7 } from "../lib/ids";
import {
  type LockedRecoveryHandle,
  RecoveryBlockedError,
} from "../offline/recovery";
import type { RitualPublicationRequestV1 } from "../offline/ritualPublicationContract";
import type {
  PreparedRitualEditorReverseV2,
  RitualEditorReversePortsV2,
  RitualEditorReverseResultV2,
  RitualEditorReverseScopeV2,
  RitualEditorReverseSeedV2,
  RitualEditorReverseSourceRecoveryV2,
} from "./ritualEditorHostV2ReverseTransfer";
import type {
  RitualEditorTransferPortsV2,
  RitualEditorTransferResultV2,
  RitualEditorTransferScopeV2,
} from "./ritualEditorHostV2Transfer";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import {
  ownRitualPhysicalSnapshotV2,
  type RitualPhysicalSnapshotV2,
} from "./ritualPhysicalRecoveryV2";
import { exactJsonRecovery } from "./ritualRecoveryJson";
import type {
  RitualSourceHostBaseV2,
  RitualSourceHostCaptureV2,
  RitualSourceHostPendingV2,
  RitualSourceHostPhaseV2,
  RitualSourceHostPortsV2,
  RitualSourceHostWriterV2,
} from "./ritualSourceHostV2Contract";
import {
  isBoundedRitualSourceV2,
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";
import type { RitualSourceV2DestinationSurface } from "./ritualSourceV2Destination";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import type { RitualSourceV2Flush } from "./ritualSourceV2Session";
import { usableRitualTitleV2 } from "./ritualTitleV2";
import { isWellFormedRitualText } from "./ritualUnicode";
import {
  type RitualVisualRecovery,
  readRitualVisualRecovery,
} from "./ritualVisualRecoveryContract";
import type { RitualVisualV2RawCapture } from "./ritualVisualV2Capture";
import type { RitualVisualV2SaveCheck } from "./ritualVisualV2Save";
import {
  readSemanticDraftV2,
  type SemanticDraftV2,
} from "./semanticDraftV2Contract";
import {
  parseRitualSemanticV2Json,
  type RitualSemanticDocumentV2,
} from "./semanticV2";
import type { SqlRitualWriteResult } from "./sqlWriteContract";

/** A physically loaded, exactly proved read-only visual recovery destination.
 * Only its trusted UI adapter creates this port; preparation owns cleanup on
 * abort/error. Initial semantic JSON must describe that same actual PM state.
 */
export interface PreparedRitualEditorVisualV2 {
  readonly restoredAs: "valid" | "invalid";
  readonly documentJson: string | null;
  canActivate(): boolean;
  /** Enable only if the exact prepared proof still holds AFTER enabling.
   * Suppress initial capture echoes; a doc/controller/status change must fail
   * activation and destroy the destination, as the checked Main mount does.
   */
  activate(): boolean;
  /** Idempotently destroy this owned physical destination and remove its child. */
  dispose(): void;
  /** Trusted teardown-only capture; no semantic callback or new authority. */
  capturePhysical?(): void;
}
/** Optional visual-draft adapter; source-only callers never invoke it. */
export interface RitualEditorVisualPortsV2 extends RitualSourceHostPortsV2 {
  /** Must prove the ACTUAL read-only PM load exactly, honoring abort/current.
   * documentJson must be the strict decode of that same proven PM state.
   * The host adapter uses prepareRitualVisualV2Restore; no source projection.
   */
  prepareVisual?(
    recovery: RitualVisualRecovery,
    signal: AbortSignal,
    current: () => boolean,
    retainPhysical: (snapshot: RitualPhysicalSnapshotV2) => boolean,
  ): Promise<PreparedRitualEditorVisualV2 | null>;
}
/** One actual live PM capture, with readiness separate from semantic validity.
 * The UI uses inspectRitualVisualV2Capture; raw JSON/title may exceed row limits.
 * A ready recovery must describe this same raw tree, never an older snapshot.
 */
export interface RitualEditorVisualInputV2 {
  readonly title: string;
  readonly rawJson: string | null;
  readonly durability:
    | "ready"
    | "lag"
    | "capacity"
    | "unrestorable"
    | "unavailable";
  readonly validation:
    | "valid"
    | "invalid"
    | "busy"
    | "needs-repair"
    | "unavailable";
  readonly recovery: RitualVisualRecovery | null;
  readonly documentJson: string | null;
}
type EditorCapture = RitualSourceHostCaptureV2 &
  Partial<Pick<SemanticDraftV2, "visualRecovery" | "sourceConflict">>;
type Parser = ReturnType<RitualSourceHostPortsV2["createParser"]>;
type TransferPin = {
  sequence: number;
  pending: RitualSourceHostPendingV2 | null;
  revision: string;
  version: number;
  phase: RitualSourceHostPhaseV2;
};
type ForwardOperation = {
  readonly kind: "to-visual";
  readonly controller: AbortController;
  readonly owner: object;
  readonly generation: number;
  pin: TransferPin | null;
};
type ReverseOperation = {
  readonly kind: "to-source";
  readonly controller: AbortController;
  readonly visualOwner: object;
  readonly generation: number;
  pin: TransferPin | null;
  requested: boolean;
  retiring: boolean;
  candidate:
    | { readonly state: "pending"; readonly parser: Parser }
    | { readonly state: "adopted" | "released" }
    | null;
  status: RitualSourceHostViewV2["sourceStatus"];
  rejection: "invalid" | "unavailable" | null;
  seed: {
    readonly source: string;
    readonly document: RitualSemanticDocumentV2;
    readonly documentJson: string;
    readonly rawJson: string;
    readonly recovery: RitualVisualRecovery;
    readonly title: string;
    readonly port: RitualEditorReverseSeedV2;
  } | null;
};
/** Visual fields are present only for an explicitly opted-in coordinator. */
export interface RitualEditorHostViewV2 extends RitualSourceHostViewV2 {
  readonly baseRevisionId: string;
  readonly baseVersion: number;
  readonly mode?: "source" | "visual";
  readonly visualRestoring?: boolean;
  readonly visualInput?: RitualEditorVisualInputV2 | null;
  readonly liveTitle?: string;
  readonly switching?: boolean;
  /** Terminal physical cleanup, independent of local persistence safety. */
  readonly surfaceCleanup?: boolean;
  readonly persistenceIssue?: RitualSourceHostIssueV2;
}

const lf = (value: string) => value.replace(/\r\n?/g, "\n");
const sameJson = (a: string, b: string) => {
  const stable = (value: unknown): string =>
    JSON.stringify(value, (_key, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]]),
          )
        : item,
    );
  if (a === b) return true;
  try {
    return stable(JSON.parse(a)) === stable(JSON.parse(b));
  } catch {
    return false;
  }
};
// Unsupported IDB values may contain types JSON silently changes. Refuse a
// misleading export; the untouched row remains available to a compatible editor.

const id = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();

/** Safe UI reasons. No raw source or caught exception text becomes a diagnostic. */
export type RitualSourceHostIssueV2 =
  | "unsupported"
  | "surface-conflict"
  | "base-conflict"
  | "projection"
  | "parser"
  | "draft-limit"
  | "local-write"
  | "ownership"
  | "save-rejected"
  | "upgrade-operation"
  | "handoff"
  | null;
/** One generation's immutable view. The source buffer can be incomplete Unicode. */
export interface RitualSourceHostViewV2 {
  readonly phase: RitualSourceHostPhaseV2;
  readonly issue: RitualSourceHostIssueV2;
  readonly capture: RitualSourceHostCaptureV2 | null;
  readonly pending: RitualSourceHostPendingV2 | null;
  readonly sourceStatus: "checking" | "valid" | "invalid" | "unavailable";
  readonly sourceGeneration: number;
  readonly unsaved: boolean;
  readonly writable: boolean;
  readonly durableSequence: number;
  readonly sequence: number;
}
/** Local-only startup check under the actual editor writer. Restored or unproved
 * loads get reject-only context: they cannot clear a saved-base upgrade handoff. */
export type RitualEditorAdmissionContextV2 =
  | Readonly<{ kind: "fresh"; base: RitualSourceHostBaseV2 }>
  | Readonly<{ kind: "restored"; ownerId: string; ritualId: string }>;

/** Callbacks are generation-bound and must not synchronously dispatch to either
 * CodeMirror or Tiptap. Hosts update their own UI state after the transaction. */
export interface RitualSourceHostOptionsV2 {
  current(): boolean;
  changed(view: RitualSourceHostViewV2): void;
  /** Local recovery reads/conditional writes only, never HTTP. The production
   * factory must always supply this before upgrade routing is activated. Omitted
   * on existing isolated callers, it preserves current bootstrap behavior. */
  admit?(context: RitualEditorAdmissionContextV2): Promise<boolean>;
}

/** One source generation's input authority. Keep the generation current until
 * physical teardown captures final input; each view renews its parser wrapper.
 */
export interface RitualEditorSourceLeaseV2 {
  readonly generation: number;
  current(): boolean;
  /** Teardown-only raw input, accepted for this Main even after capture freezes. */
  retainPhysical(snapshot: RitualPhysicalSnapshotV2): boolean;
  /** Accept memory input; true does not imply local durability. */
  capture(value: Omit<RitualSourceHostCaptureV2, "title">): boolean;
  validated(
    value: Extract<RitualSourceV2Flush, { kind: "valid" }>["value"],
  ): boolean;
  status(value: RitualSourceHostViewV2["sourceStatus"]): boolean;
  /** Call from committed view construction, never rendering. Activity reveal
   * renews this wrapper without revoking the generation's capture authority.
   */
  createParser(): ReturnType<RitualSourceHostPortsV2["createParser"]>;
}

/** Text-free state for a held copy; source access remains separately gated. */
export interface RitualRetirementInfoV2 {
  readonly status:
    | "held"
    | "saving"
    | "failed"
    | "blocked"
    | "resolving"
    | "complete"
    | "resolved";
  readonly exportable: boolean;
}
interface RetirementRecoveryV2 {
  readonly handle: LockedRecoveryHandle;
  capture: EditorCapture | null;
  readonly target: number;
  readonly pendingId: string | null;
  blocked: boolean;
  saved: boolean;
  complete: boolean;
  running: Promise<void> | null;
  resolution: Promise<"released" | "already-saved"> | null;
  resolving: boolean;
  resolved: boolean;
  failed: boolean;
  readonly captureFailed: boolean;
  readonly provisional: boolean;
  releasing: boolean;
}

interface PhysicalRecoveryEntryV2 {
  readonly owner: object | null;
  readonly snapshot: RitualPhysicalSnapshotV2;
}

/**
 * Shared source coordinator with an opt-in visual-draft recovery adapter.
 * Default source-only restore refusals
 * remain authoritative. Visual publication requires a fresh checked PM proof;
 * Source-to-Visual handoff is additive and requires a trusted physical adapter.
 * Construction validates data but has no I/O. Call start() in a committed effect.
 * A coordinator never changes its account/ritual scope; replace it on external load.
 */
export class RitualEditorHostSessionV2 {
  private mode: "source" | "visual" = "source";
  private visualRestoring = false;
  private visualSurface: { dispose(): void; capturePhysical?(): void } | null =
    null;
  private visualOwner: object | null = null;
  private visualController: AbortController | null = null;
  private transfer: ForwardOperation | ReverseOperation | null = null;
  private sourceSurface: RitualSourceV2DestinationSurface | null = null;
  private emitSuppressed = false;
  private surfaceCleanup = false;
  private readonly physicalRecovery = new Map<
    "source" | "visual" | "title",
    PhysicalRecoveryEntryV2
  >();
  // Frozen v1/v2 compatibility view, including handoff candidates that were
  // never a physical Source. It is not authority for the physical map.
  private legacyPhysicalRecovery: Readonly<{
    source: string;
    identities: readonly RitualSourceIdentity[];
  }> | null = null;
  private physicalRevision = 0;
  private readonly sourcePhysicalOwners = new Map<number, object>();
  private mainPhysicalOwner: object | null = null;
  private readonly titlePhysicalOwner = {};
  private visualInput: RitualEditorVisualInputV2 | null = null;
  private alive = true;
  private started = false;
  private closing: Promise<void> | null = null;
  private retirementCaptured = false;
  private confirmUncertain = false;
  private retirement: RetirementRecoveryV2 | null = null;
  private phase: RitualSourceHostPhaseV2 = "loading";
  private issue: RitualSourceHostIssueV2 = null;
  private captureValue: EditorCapture | null = null;
  private sourceStatus: RitualSourceHostViewV2["sourceStatus"] = "checking";
  private sourceGeneration = 0;
  private sequence = 0;
  private durableSequence = 0;
  /** Complete accepted content, never a mixture with newer over-limit memory. */
  private latestFrame: {
    readonly capture: EditorCapture;
    readonly sequence: number;
  } | null = null;
  private retained: unknown;
  private baseRevisionId: string;
  private baseVersion: number;
  private pendingValue: RitualSourceHostPendingV2 | null = null;
  private pendingIntent: RitualSourceHostPendingV2 | null = null;
  private lastReceipt: RitualPublicationRequestV1 | null = null;
  private network: AbortController | null = null;
  private projection: AbortController | null = null;
  private writesPaused = false;
  private writer: RitualSourceHostWriterV2 | null = null;
  private parser: ReturnType<RitualSourceHostPortsV2["createParser"]> | null =
    null;
  private parserLease: symbol | null = null;
  private documentValue: RitualSemanticDocumentV2;
  private base: RitualSourceHostBaseV2;
  /** Immutable metadata only; never an authorization grant. */
  readonly recoveryIdentity: Readonly<{ ownerId: string; ritualId: string }>;
  private readonly admission: RitualSourceHostOptionsV2["admit"];
  private savedDocumentJson: string;
  private savedTitle: string | null;
  private equality: { live: string; saved: string; equal: boolean } | undefined;

  constructor(
    base: RitualSourceHostBaseV2,
    private readonly ports: RitualEditorVisualPortsV2,
    private readonly options: RitualSourceHostOptionsV2,
    private readonly allowVisual = false,
  ) {
    const document = parseRitualSemanticV2Json(base.documentJson);
    if (
      !document ||
      !id(base.ownerId) ||
      !id(base.ritualId) ||
      !id(base.baseRevisionId) ||
      !Number.isSafeInteger(base.baseVersion) ||
      base.baseVersion < 0 ||
      Object.is(base.baseVersion, -0) ||
      typeof base.title !== "string"
    )
      throw new TypeError("Invalid version-2 editor load");
    this.base = Object.freeze({ ...base });
    this.recoveryIdentity = Object.freeze({
      ownerId: base.ownerId,
      ritualId: base.ritualId,
    });
    this.admission = options.admit;
    this.savedDocumentJson = base.documentJson;
    this.savedTitle = base.title;
    this.baseRevisionId = base.baseRevisionId;
    this.baseVersion = base.baseVersion;
    this.documentValue = document;
  }
  get view(): RitualEditorHostViewV2 {
    return Object.freeze({
      baseRevisionId: this.baseRevisionId,
      baseVersion: this.baseVersion,
      phase: this.alive ? this.phase : "disposed",
      issue: this.surfaceCleanup ? "projection" : this.issue,
      capture: this.captureValue,
      pending: this.pendingValue,
      sourceStatus: this.sourceStatus,
      sourceGeneration: this.sourceGeneration,
      unsaved:
        !!this.pendingValue ||
        !!this.pendingIntent ||
        (this.mode === "visual" &&
          !!this.visualInput &&
          (this.visualInput.validation !== "valid" ||
            this.visualInput.durability !== "ready" ||
            this.visualInput.title !== this.savedTitle)) ||
        (!!this.captureValue &&
          (this.captureValue.sourceDirty ||
            this.captureValue.title !== this.savedTitle ||
            !this.matchesSaved())),
      writable:
        this.current() &&
        !!this.writer?.active &&
        !this.writesPaused &&
        ["editing", "flushing", "saving", "pending"].includes(this.phase),
      sequence: this.sequence,
      durableSequence: this.durableSequence,
      ...(this.allowVisual
        ? {
            mode: this.mode,
            switching: !!this.transfer,
            surfaceCleanup: this.surfaceCleanup,
            persistenceIssue: this.surfaceCleanup ? this.issue : null,
            visualRestoring: this.visualRestoring,
            visualInput: this.visualInput,
            liveTitle:
              this.visualInput?.title ??
              this.captureValue?.title ??
              this.base.title,
          }
        : {}),
    });
  }
  private matchesSaved() {
    const live = this.captureValue!.documentJson,
      saved = this.savedDocumentJson;
    if (
      !this.equality ||
      this.equality.live !== live ||
      this.equality.saved !== saved
    )
      this.equality = { live, saved, equal: sameJson(live, saved) };
    return this.equality.equal;
  }
  /** Module-owned last valid document; incomplete source never replaces it. */
  get document() {
    return this.documentValue;
  }
  private current() {
    return this.alive && !this.retirementCaptured && this.options.current();
  }
  private emit() {
    if (!this.emitSuppressed && this.current()) this.options.changed(this.view);
  }
  private setPhase(phase: RitualSourceHostPhaseV2) {
    if (!this.alive) return;
    this.phase =
      this.surfaceCleanup && phase !== "disposed" ? "read-only" : phase;
  }
  private locked(
    phase: RitualSourceHostPhaseV2,
    issue: RitualSourceHostIssueV2,
  ) {
    this.setPhase(phase);
    this.writesPaused = [
      "read-only",
      "reconcile",
      "recovery",
      "local-error",
      "disposed",
    ].includes(phase);
    this.issue = issue;
    if (this.retirement && issue !== "local-write")
      this.retirement.blocked = true;
    if (phase === "recovery" && !this.retirement)
      void this.writer?.dispose().catch(() => {});
    this.notifySafely();
  }
  /** Explicit conflict resolution only. Never infer that a recovery copy is
   * disposable from document equality: source spelling and visual state can
   * differ. A failed compare leaves the current row and all receipts alone. */
  async discardConflictingDraft(sequence: number): Promise<boolean> {
    const writer = this.writer;
    const expected = this.retained;
    const eligible = () =>
      this.current() &&
      writer?.active &&
      this.phase === "reconcile" &&
      (this.issue === "base-conflict" || this.issue === "save-rejected") &&
      this.sequence === sequence &&
      this.durableSequence === sequence &&
      this.retained === expected &&
      !this.physicalDiffers() &&
      !this.confirmUncertain &&
      !this.surfaceCleanup;
    if (!writer || !eligible()) return false;
    const draft = readSemanticDraftV2(
      expected,
      this.base.ownerId,
      this.base.ritualId,
    );
    if (
      !draft ||
      draft.sourceConflict ||
      draft.baseRevisionId !== this.baseRevisionId ||
      draft.baseVersion !== this.baseVersion ||
      draft.pending?.operationId !== this.pendingValue?.operationId ||
      draft.title !== this.captureValue?.title ||
      draft.sourceBuffer !== this.captureValue.sourceBuffer ||
      draft.visualRecovery?.editorJson !==
        this.captureValue.visualRecovery?.editorJson
    )
      return false;
    try {
      return await writer.run(async () => {
        if (!eligible() || !(await this.ports.store.clear(draft))) return false;
        this.retained = undefined;
        return true;
      });
    } catch {
      return false;
    }
  }
  private row(
    capture: EditorCapture,
    pending = this.pendingValue,
  ): SemanticDraftV2 {
    const candidate = {
      ...capture,
      ownerId: this.base.ownerId,
      ritualId: this.base.ritualId,
      baseRevisionId: this.baseRevisionId,
      baseVersion: this.baseVersion,
      sourceDialect: "pug-v2",
      sourceConflict: capture.sourceConflict ?? false,
      pending,
      updatedAt: this.ports.now(),
    };
    const checked = readSemanticDraftV2(
      candidate,
      this.base.ownerId,
      this.base.ritualId,
    );
    if (!checked) throw new TypeError("Invalid version-2 draft capture");
    return checked;
  }
  private own(capture: EditorCapture): EditorCapture {
    const identities =
      capture.sourceIdentities === undefined
        ? undefined
        : readRitualSourceIdentities(
            capture.sourceIdentities,
            lf(capture.sourceBuffer).length,
          );
    if (capture.sourceIdentities !== undefined && !identities)
      throw new TypeError("Invalid source capture identities");
    // Source-only hosts cannot interpret Visual, but an explicit conflict must
    // retain its opaque recovery and marker in the live export too.
    const preserveRecovery =
      this.allowVisual || capture.sourceConflict === true;
    const recovery =
      preserveRecovery && capture.visualRecovery !== undefined
        ? readRitualVisualRecovery(capture.visualRecovery)
        : undefined;
    if (preserveRecovery && capture.visualRecovery !== undefined && !recovery)
      throw new TypeError("Invalid visual capture recovery");
    return Object.freeze({
      title: capture.title,
      documentJson: capture.documentJson,
      sourceBuffer: capture.sourceBuffer,
      sourceDirty: capture.sourceDirty,
      ...(identities ? { sourceIdentities: identities } : {}),
      ...(recovery ? { visualRecovery: recovery } : {}),
      ...(preserveRecovery && capture.sourceConflict !== undefined
        ? { sourceConflict: capture.sourceConflict }
        : {}),
    });
  }
  private async admitLoadedBase(
    context: RitualEditorAdmissionContextV2,
  ): Promise<boolean> {
    const admit = this.admission;
    if (!admit) return true;
    const writer = this.writer!;
    try {
      const accepted = await writer.run(async () => {
        if (!this.current() || !writer.active) return false;
        return admit(context);
      });
      if (!this.current()) return false;
      if (!writer.active) {
        this.locked("read-only", "ownership");
        return false;
      }
      if (accepted !== true) {
        this.locked("recovery", "upgrade-operation");
        return false;
      }
      return true;
    } catch {
      if (this.current())
        this.locked(
          writer.active ? "recovery" : "read-only",
          writer.active ? "handoff" : "ownership",
        );
      return false;
    }
  }

  /** Restore before mounting an editable source surface or allowing autosave. */
  async start(): Promise<void> {
    if (this.started || !this.current()) return;
    this.started = true;
    const name = ritualEditorWriterNameV2(
      this.ports.store.namespace,
      this.base.ownerId,
      this.base.ritualId,
    );
    try {
      this.writer = this.ports.createWriter(name);
      const writer = this.writer;
      void writer.ended.then((result) => {
        if (this.current() && result === "lost" && !this.writesPaused) {
          if (this.transfer?.kind === "to-source")
            this.transfer.controller.abort();
          this.locked("read-only", "ownership");
        }
      });
      const ownership = await writer.ready;
      if (!this.current()) {
        await writer.dispose();
        return;
      }
      const raw = await this.ports.store.load(
        this.base.ownerId,
        this.base.ritualId,
      );
      if (!this.current()) return;
      this.retained = structuredClone(raw);
      const draft =
        raw === undefined
          ? undefined
          : readSemanticDraftV2(raw, this.base.ownerId, this.base.ritualId);
      if (raw !== undefined && !draft) {
        this.locked("recovery", "unsupported");
        await writer.dispose();
        return;
      }
      if (draft) {
        this.baseRevisionId = draft.baseRevisionId;
        this.baseVersion = draft.baseVersion;
        this.pendingValue = draft.pending;
        this.documentValue = parseRitualSemanticV2Json(draft.documentJson)!;
        this.captureValue = this.own(draft);
        if (
          draft.sourceConflict ||
          (draft.visualRecovery && !this.allowVisual)
        ) {
          this.locked("recovery", "surface-conflict");
          await writer.dispose();
          return;
        }
        if (draft.visualRecovery) {
          await this.restoreVisualDraft(draft, ownership === "writer");
          return;
        }
      } else {
        const controller = new AbortController();
        this.projection = controller;
        let source: string;
        try {
          source = await this.ports.print(
            this.base.documentJson,
            controller.signal,
          );
        } finally {
          if (this.projection === controller) this.projection = null;
        }
        if (!this.current()) return;
        this.captureValue = this.own({
          title: this.base.title,
          documentJson: this.base.documentJson,
          sourceBuffer: source,
          sourceDirty: false,
          sourceIdentities: [],
        });
      }
      this.parser = this.ports.createParser();
      const input = this.captureValue;
      const result = await this.parser.request(
        lf(input.sourceBuffer),
        input.sourceIdentities ?? [],
      );
      if (!this.current()) return;
      if (result.ok) {
        const document = readRitualSourceV2Document(
          result.projection.documentJson,
        );
        if (
          !document ||
          (!input.sourceDirty &&
            !sameJson(input.documentJson, result.projection.documentJson))
        ) {
          this.locked("recovery", "projection");
          return;
        }
        this.documentValue = document;
        this.captureValue = this.own({
          ...input,
          documentJson: result.projection.documentJson,
          sourceDirty: false,
          sourceIdentities: result.projection.baseIdentities,
        });
        if (this.sourceStatus !== "unavailable") this.sourceStatus = "valid";
      } else if (input.sourceDirty) {
        if (this.sourceStatus !== "unavailable") this.sourceStatus = "invalid";
      } else {
        this.locked("recovery", "projection");
        return;
      }
      this.sourceGeneration++;
      if (ownership !== "writer" || !writer.active) {
        this.locked("read-only", "ownership");
        return;
      }
      const differs =
        this.baseVersion !== this.base.baseVersion ||
        this.baseRevisionId !== this.base.baseRevisionId;
      if (differs && !this.pendingValue) {
        this.locked("reconcile", "base-conflict");
        return;
      }
      try {
        this.row(this.captureValue);
        this.latestFrame = {
          capture: this.captureValue,
          sequence: this.sequence,
        };
      } catch {
        this.issue = "draft-limit";
      }
      if (this.admission) {
        // A failed fresh proof has only reject-only authority, just like a
        // restored draft. An absent upgrade slot must preserve normal editing
        // and its existing draft-limit/unavailable recovery behavior.
        const proven = !draft && !this.issue && this.sourceStatus === "valid";
        if (
          !(await this.admitLoadedBase(
            Object.freeze(
              proven
                ? { kind: "fresh" as const, base: this.base }
                : {
                    kind: "restored" as const,
                    ownerId: this.base.ownerId,
                    ritualId: this.base.ritualId,
                  },
            ),
          ))
        )
          return;
      }
      this.setPhase(this.pendingValue ? "pending" : "editing");
      this.emit();
    } catch {
      if (this.current()) {
        this.visualRestoring = false;
        if (this.mode === "visual") {
          this.disposeVisualSurface();
          // A failing initial UI notification cannot leave a physical editable
          // destination without capture, or prevent writer cleanup.
          try {
            this.locked("recovery", "projection");
          } catch {}
          return;
        }
        this.locked("recovery", this.captureValue ? "parser" : "projection");
      }
    }
  }
  private async restoreVisualDraft(draft: SemanticDraftV2, owns: boolean) {
    this.mode = "visual";
    this.visualRestoring = true;
    this.emit();
    if (!this.current()) return;
    const controller = new AbortController(),
      owner = {};
    this.projection = controller;
    this.visualOwner = owner;
    this.visualController = controller;
    let loaded: Awaited<
      ReturnType<RitualEditorHostSessionV2["prepareVisualFrom"]>
    > = null;
    try {
      loaded = await this.prepareVisualFrom(
        draft.visualRecovery!,
        owner,
        controller,
      );
    } finally {
      if (this.projection === controller) this.projection = null;
    }
    const prepared = loaded?.prepared ?? null;
    if (!this.current()) {
      prepared?.dispose();
      return;
    }
    this.visualRestoring = false;
    this.visualSurface = prepared;
    if (!prepared || !prepared.canActivate()) {
      this.disposeVisualSurface();
      this.locked("recovery", "projection");
      return;
    }
    const actual = loaded!.actual;
    this.visualSurface = prepared;
    const json = actual ? JSON.stringify(actual) : draft.documentJson,
      modelChanged = !sameJson(json, draft.documentJson);
    this.documentValue = actual ?? this.documentValue;
    this.captureValue = this.own({ ...draft, documentJson: json });
    this.visualInput = Object.freeze({
      title: draft.title,
      rawJson: this.captureValue.visualRecovery!.editorJson,
      recovery: this.captureValue.visualRecovery!,
      durability: "ready",
      validation: prepared.restoredAs,
      documentJson: actual ? json : null,
    });
    if (!owns || !this.writer?.active) {
      this.locked("read-only", "ownership");
      return;
    }
    if (
      (this.baseRevisionId !== this.base.baseRevisionId ||
        this.baseVersion !== this.base.baseVersion) &&
      !this.pendingValue
    ) {
      this.locked("reconcile", "base-conflict");
      return;
    }
    if (
      this.admission &&
      !(await this.admitLoadedBase(
        Object.freeze({
          kind: "restored",
          ownerId: this.base.ownerId,
          ritualId: this.base.ritualId,
        }),
      ))
    ) {
      this.disposeVisualSurface();
      return;
    }
    if (!prepared.activate() || !this.current()) {
      this.disposeVisualSurface();
      if (this.current()) this.locked("recovery", "projection");
      return;
    }
    this.mainPhysicalOwner = owner;
    // Re-deriving a durable row is not user input in a read-only/reconcile
    // load. Only an activated writer creates a new local durability obligation.
    if (modelChanged) this.sequence++;
    try {
      this.row(this.captureValue);
      this.latestFrame = {
        capture: this.captureValue,
        sequence: this.sequence,
      };
      if (modelChanged)
        void this.persist(this.captureValue, this.sequence).catch(() => {});
    } catch {
      this.issue = "draft-limit";
    }
    this.setPhase(this.pendingValue ? "pending" : "editing");
    this.emit();
  }

  /** Compatibility full-frame capture. New content callbacks use
   * captureVisualContent and route titles through captureTitle.
   * Capture actual live PM input independently of fresh Save authority. Ready
   * recovery must echo the complete raw JSON. Never parse its stale source cache.
   * A separate checked Save proof is required before sealing a publication.
   */
  captureVisual(input: RitualEditorVisualInputV2): boolean {
    return this.captureVisualFrame(input);
  }
  private captureVisualFrame(
    input: RitualEditorVisualInputV2,
    notify = true,
  ): boolean {
    if (
      !this.current() ||
      this.mode !== "visual" ||
      !this.captureValue ||
      ![
        "editing",
        "flushing",
        "saving",
        "pending",
        "local-error",
        "read-only",
        "reconcile",
        "recovery",
      ].includes(this.phase)
    )
      return false;
    const previous = this.visualInput;
    if (
      previous &&
      previous.title === input.title &&
      previous.rawJson === input.rawJson &&
      previous.validation === input.validation &&
      previous.durability === input.durability &&
      previous.documentJson === input.documentJson &&
      previous.recovery?.format === input.recovery?.format &&
      previous.recovery?.version === input.recovery?.version &&
      previous.recovery?.editorJson === input.recovery?.editorJson
    )
      return true;
    let owned: RitualEditorVisualInputV2 = Object.freeze({
      title: input.title,
      rawJson: input.rawJson,
      durability: input.durability,
      validation: input.validation,
      recovery: input.recovery,
      documentJson: input.documentJson,
    });
    let actual: RitualSemanticDocumentV2 | null = null;
    if (input.validation === "valid")
      actual = readRitualSourceV2Document(input.documentJson);
    if (input.validation === "valid" && !actual)
      owned = Object.freeze({
        ...owned,
        validation: "unavailable",
        durability:
          input.durability === "ready" ? "unrestorable" : input.durability,
        recovery: null,
      });
    if (actual) this.documentValue = actual;
    let recovery =
      owned.durability === "ready"
        ? readRitualVisualRecovery(owned.recovery)
        : null;
    if (
      owned.durability === "ready" &&
      (!recovery || recovery.editorJson !== owned.rawJson)
    ) {
      recovery = null;
      owned = Object.freeze({
        ...owned,
        durability: "unrestorable",
        recovery: null,
      });
    }
    // Own the checked envelope as well as the containing capture; a caller's
    // mutable object must not change later memory/export without a new stamp.
    owned = Object.freeze({ ...owned, recovery });
    if (owned.rawJson !== null && owned.rawJson !== previous?.rawJson)
      this.supersedeSettledPhysical(
        "visual",
        (snapshot) =>
          snapshot.encoding === "pm-json" &&
          [
            previous?.rawJson,
            owned.rawJson,
            this.captureValue?.visualRecovery?.editorJson,
          ].includes(snapshot.text),
      );
    this.visualInput = owned;
    const sequence = ++this.sequence;
    if (recovery && recovery.editorJson === owned.rawJson) {
      const frame = this.own({
        ...this.captureValue,
        title: owned.title,
        documentJson: JSON.stringify(this.documentValue),
        sourceDirty: false,
        sourceConflict: false,
        visualRecovery: recovery,
      });
      this.captureValue = frame;
      if (this.writer?.active && !this.writesPaused) {
        try {
          this.row(frame, this.pendingValue ?? this.pendingIntent);
          this.latestFrame = { capture: frame, sequence };
          void this.persist(frame, sequence).catch(() => {});
        } catch {
          this.issue = "draft-limit";
        }
      }
    } else if (
      owned.durability === "capacity" &&
      this.writer?.active &&
      !this.writesPaused
    )
      this.issue = "draft-limit";
    if (notify) this.emit();
    return true;
  }
  /** Change the title with the current raw visual capture, preserving lag/capacity. */
  updateVisualTitle(title: string) {
    if (this.visualInput) this.captureVisual({ ...this.visualInput, title });
  }

  /** Merge title input with Core's latest content, independently of the UI's
   * rendered mode or capture. Accepted input can be memory-only when locked.
   */
  captureTitle(title: string): boolean {
    if (!this.current() || !this.captureValue) return false;
    if (this.mode === "visual")
      return (
        !!this.visualInput && this.captureVisual({ ...this.visualInput, title })
      );
    return !!this.captureFrame({ ...this.captureValue, title });
  }

  /** Capture PM content with Core's current title. A callback from an older
   * render cannot roll back a title edit. The host separately binds its surface
   * nonce; existing unscoped captureVisual remains a compatibility boundary.
   */
  captureVisualContent(
    input: Omit<RitualEditorVisualInputV2, "title">,
  ): boolean {
    return this.captureVisualContentFrame(input);
  }
  private captureVisualContentFrame(
    input: Omit<RitualEditorVisualInputV2, "title">,
    notify = true,
  ): boolean {
    if (!this.current() || !this.captureValue || this.mode !== "visual")
      return false;
    return this.captureVisualFrame(
      {
        title: this.visualInput?.title ?? this.captureValue.title,
        rawJson: input.rawJson,
        durability: input.durability,
        validation: input.validation,
        recovery: input.recovery,
        documentJson: input.documentJson,
      },
      notify,
    );
  }

  /** Legacy source-only full-frame capture. New hosts use leaseSource().capture
   * and captureTitle; input remains accepted while read-only props commit.
   */
  capture(value: RitualSourceHostCaptureV2): void {
    if (this.mode !== "source") return;
    this.captureFrame({
      title: value.title,
      documentJson: value.documentJson,
      sourceBuffer: value.sourceBuffer,
      sourceDirty: value.sourceDirty,
      sourceIdentities: value.sourceIdentities,
    });
  }
  /** Records memory input, returning its stamp even when it cannot be stored.
   * Only latestFrame records row acceptance; Save validates its sealed candidate
   * separately before using this stamp as a pending-write fallback.
   */
  private captureFrame(
    value: EditorCapture,
    notify = true,
  ):
    | { readonly capture: RitualSourceHostCaptureV2; readonly sequence: number }
    | undefined {
    if (
      !this.current() ||
      !this.captureValue ||
      ![
        "editing",
        "flushing",
        "saving",
        "pending",
        "local-error",
        "read-only",
        "reconcile",
        "recovery",
      ].includes(this.phase)
    )
      return;
    const before = this.captureValue;
    // An unresolved surface conflict belongs to Core, never a caller's content
    // snapshot. Later Source/title input must not discard the retained Visual.
    const owned = this.own(
      before.sourceConflict
        ? {
            ...value,
            documentJson: before.documentJson,
            sourceDirty:
              before.sourceDirty ||
              value.sourceDirty ||
              value.sourceBuffer !== before.sourceBuffer,
            sourceConflict: true,
            visualRecovery: before.visualRecovery,
          }
        : value,
    );
    if (
      before.title === owned.title &&
      before.documentJson === owned.documentJson &&
      before.sourceBuffer === owned.sourceBuffer &&
      before.sourceDirty === owned.sourceDirty &&
      (before.sourceConflict ?? false) === (owned.sourceConflict ?? false) &&
      before.visualRecovery?.editorJson === owned.visualRecovery?.editorJson &&
      JSON.stringify(before.sourceIdentities ?? []) ===
        JSON.stringify(owned.sourceIdentities ?? [])
    )
      return { capture: before, sequence: this.sequence };
    if (
      owned.sourceBuffer !== before.sourceBuffer ||
      JSON.stringify(owned.sourceIdentities ?? []) !==
        JSON.stringify(before.sourceIdentities ?? [])
    )
      this.supersedeSettledPhysical(
        "source",
        (snapshot) =>
          snapshot.encoding === "pug-v2-source" &&
          [before, owned].some(
            (frame) =>
              snapshot.text === frame.sourceBuffer &&
              JSON.stringify(snapshot.identities) ===
                JSON.stringify(frame.sourceIdentities ?? []),
          ),
      );
    this.captureValue = owned;
    const sequence = ++this.sequence;
    if (
      owned.sourceBuffer !== before.sourceBuffer &&
      this.sourceStatus !== "unavailable"
    )
      this.sourceStatus = "checking";
    let accepted = false;
    if (this.writer?.active && !this.writesPaused) {
      try {
        this.row(owned, this.pendingValue ?? this.pendingIntent);
        this.latestFrame = { capture: owned, sequence };
        accepted = true;
      } catch {
        this.issue = "draft-limit";
      }
    }
    // Every accepted frame owns a queued write before re-entrant notification.
    if (accepted && this.writer?.active && !this.writesPaused)
      void this.persist(owned, sequence).catch(() => {});
    if (notify) this.emit();
    return { capture: owned, sequence };
  }

  private persist(
    capture: RitualSourceHostCaptureV2,
    sequence: number,
  ): Promise<void> {
    const writer = this.writer;
    if (!writer?.active)
      return Promise.reject(new Error("Editor writer is inactive"));
    return writer.run(async () => {
      if (
        this.writesPaused ||
        this.confirmUncertain ||
        sequence < this.durableSequence
      )
        return;
      let draft: SemanticDraftV2;
      try {
        draft = this.row(capture);
      } catch {
        this.issue = "draft-limit";
        this.emit();
        return;
      }
      try {
        await this.ports.store.save(draft);
        this.retained = draft;
        this.durableSequence = sequence;
        if (this.issue === "draft-limit" && sequence === this.sequence)
          this.issue = null;
        // A UI callback failure cannot turn a committed write into an IO error.
        this.notifySafely();
      } catch {
        this.locked("local-error", "local-write");
        throw new Error("Draft could not be preserved locally");
      }
    });
  }
  /** Compatibility entry; new hosts use leaseSource().validated. A checked
   * source session result must still match the exact live raw buffer.
   */
  validated(
    value: Extract<RitualSourceV2Flush, { kind: "valid" }>["value"],
  ): boolean {
    const current = this.captureValue;
    if (
      this.mode !== "source" ||
      !this.current() ||
      this.sourceStatus === "unavailable" ||
      !current ||
      current.sourceConflict ||
      lf(current.sourceBuffer) !== value.snapshot.sourceBuffer
    )
      return false;
    if (
      JSON.stringify(current.sourceIdentities ?? []) !==
      JSON.stringify(value.snapshot.sourceIdentities)
    )
      return false;
    const json = JSON.stringify(value.document);
    const document = readRitualSourceV2Document(json);
    if (!document) return false;
    this.documentValue = document;
    this.sourceStatus = "valid";
    this.capture({
      ...current,
      documentJson: json,
      sourceIdentities: value.snapshot.sourceIdentities,
      sourceDirty: false,
    });
    this.emit();
    return true;
  }
  /** Flush the source before sealing an immutable request; persistence precedes HTTP. */
  async save(
    flush: () => Promise<RitualSourceV2Flush>,
    timeoutMs = 30_000,
  ): Promise<
    "saved" | "pending" | "busy" | "invalid" | "inactive" | "local-error"
  > {
    if (!this.current() || !this.writer?.active) return "inactive";
    if (this.mode !== "source") return "busy";
    if (
      this.phase !== "editing" ||
      this.pendingValue ||
      this.pendingIntent ||
      this.transfer ||
      this.writesPaused
    )
      return "busy";
    this.setPhase("flushing");
    this.emit();
    let checked: RitualSourceV2Flush;
    try {
      checked = await flush();
    } catch {
      checked = { kind: "unavailable" };
    }
    if (!this.current() || !this.writer.active) return "inactive";
    if (this.writesPaused) return "local-error";
    if (checked.kind !== "valid") {
      this.setPhase("editing");
      this.emit();
      return checked.kind === "invalid" ? "invalid" : "busy";
    }
    const capture = this.captureValue;
    if (
      !capture ||
      lf(capture.sourceBuffer) !== checked.value.snapshot.sourceBuffer ||
      JSON.stringify(capture.sourceIdentities ?? []) !==
        JSON.stringify(checked.value.snapshot.sourceIdentities)
    ) {
      this.setPhase("editing");
      this.emit();
      return "busy";
    }
    return this.publishCapture(
      capture,
      JSON.stringify(checked.value.document),
      timeoutMs,
    );
  }
  /** Strict visual proof, never a source flush or printed Pug projection. */
  async saveVisual(
    flush: () => Promise<RitualVisualV2SaveCheck>,
    timeoutMs = 30_000,
  ): Promise<
    "saved" | "pending" | "busy" | "invalid" | "inactive" | "local-error"
  > {
    if (!this.current() || !this.writer?.active) return "inactive";
    if (
      this.mode !== "visual" ||
      this.phase !== "editing" ||
      this.pendingValue ||
      this.pendingIntent ||
      this.transfer ||
      this.writesPaused
    )
      return "busy";
    this.setPhase("flushing");
    this.emit();
    let proof: RitualVisualV2SaveCheck;
    try {
      proof = await flush();
    } catch {
      proof = { kind: "unavailable" };
    }
    if (!this.current() || !this.writer.active) return "inactive";
    if (this.writesPaused) return "local-error";
    if (proof.kind !== "valid") {
      this.setPhase("editing");
      this.emit();
      return proof.kind === "invalid" ? "invalid" : "busy";
    }
    const live = this.visualInput,
      capture = this.captureValue;
    let matches = false;
    try {
      matches = proof.value.current();
    } catch {}
    const recovery = readRitualVisualRecovery(proof.value.recovery);
    if (
      !matches ||
      !capture ||
      !live ||
      live.rawJson !== proof.value.rawJson ||
      !recovery ||
      recovery.editorJson !== proof.value.rawJson
    ) {
      this.setPhase("editing");
      this.emit();
      return "busy";
    }
    const document = readRitualSourceV2Document(proof.value.documentJson);
    if (!document) {
      this.setPhase("editing");
      this.emit();
      return "invalid";
    }
    this.visualInput = Object.freeze({
      title: live.title,
      rawJson: proof.value.rawJson,
      validation: "valid",
      durability: "ready",
      recovery,
      documentJson: proof.value.documentJson,
    });
    return this.publishCapture(
      this.own({
        ...capture,
        title: live.title,
        documentJson: proof.value.documentJson,
        sourceDirty: false,
        sourceConflict: false,
        visualRecovery: recovery,
      }),
      proof.value.documentJson,
      timeoutMs,
    );
  }
  /** Own an exact format-proven sealed frame before pending persistence and HTTP. */
  private async publishCapture(
    capture: EditorCapture,
    source: string,
    timeoutMs: number,
  ): Promise<
    "saved" | "pending" | "busy" | "invalid" | "inactive" | "local-error"
  > {
    const writer = this.writer;
    if (!this.current() || !writer?.active) return "inactive";
    const operationId = this.ports.operationId();
    if (
      !readRitualSourceV2Document(source) ||
      !id(operationId) ||
      new TextEncoder().encode(source).byteLength > 1024 * 1024 ||
      !usableRitualTitleV2(capture.title)
    ) {
      this.setPhase("editing");
      this.notifySafely();
      return "invalid";
    }
    const pending: RitualSourceHostPendingV2 = Object.freeze({
      version: 4,
      kind: "save",
      operationId,
      expectedActorId: this.base.ownerId,
      ritualId: this.base.ritualId,
      expectedRevisionId: this.baseRevisionId,
      expectedVersion: this.baseVersion,
      source,
      title: capture.title,
    });
    try {
      this.row(
        this.own({ ...capture, documentJson: source, sourceDirty: false }),
        pending,
      );
    } catch {
      this.setPhase("editing");
      this.notifySafely();
      return "invalid";
    }
    this.documentValue = readRitualSourceV2Document(source)!;
    if (this.mode === "source" && this.sourceStatus !== "unavailable")
      this.sourceStatus = "valid";
    const sealedFrame = this.captureFrame({
      ...capture,
      documentJson: source,
      sourceDirty: false,
    });
    if (!this.current() || !writer.active) return "inactive";
    if (this.writesPaused) return "local-error";
    // The sealed, consistent capture is accepted synchronously. Newer incomplete
    // or over-limit input can remain live without replacing this fallback.
    if (!sealedFrame) {
      this.setPhase("editing");
      this.notifySafely();
      return "busy";
    }
    if (!this.latestFrame || sealedFrame.sequence >= this.latestFrame.sequence)
      this.latestFrame = sealedFrame;
    this.pendingIntent = pending;
    this.setPhase("saving");
    this.notifySafely();
    try {
      await writer.run(async () => {
        if (this.writesPaused) throw new Error("Local mutation is paused");
        let frame = this.latestFrame ?? sealedFrame;
        let draft: SemanticDraftV2;
        try {
          draft = this.row(frame.capture, pending);
        } catch {
          frame = sealedFrame;
          draft = this.row(frame.capture, pending);
        }
        const sequence = frame.sequence;
        await this.ports.store.save(draft);
        this.pendingValue = pending;
        this.retained = draft;
        this.durableSequence = sequence;
        this.notifySafely();
      });
    } catch {
      if (!this.current() || !writer.active) return "inactive";
      this.locked("local-error", "local-write");
      return "local-error";
    }
    if (!this.current() || !writer.active) return "inactive";
    return this.sendPending(pending, timeoutMs);
  }
  /** Unknown outcomes retry the exact durable operation, independently of newer edits. */
  async retryPending(
    timeoutMs = 30_000,
  ): Promise<"saved" | "pending" | "busy" | "inactive" | "local-error"> {
    if (!this.current() || !this.writer?.active) return "inactive";
    if (
      !this.pendingValue ||
      this.transfer ||
      this.writesPaused ||
      this.phase !== "pending"
    )
      return "busy";
    this.setPhase("saving");
    this.notifySafely();
    return this.sendPending(this.pendingValue, timeoutMs);
  }
  private async sendPending(
    pending: RitualSourceHostPendingV2,
    timeoutMs: number,
  ): Promise<"saved" | "pending" | "inactive" | "local-error"> {
    const controller = new AbortController();
    this.network = controller;
    let abort!: () => void;
    const aborted = new Promise<null>((resolve) => {
      abort = () => resolve(null);
      controller.signal.addEventListener("abort", abort, { once: true });
    });
    const timer = setTimeout(() => controller.abort(), Math.max(0, timeoutMs));
    let result: SqlRitualWriteResult | null = null;
    try {
      result = await Promise.race([
        Promise.resolve().then(() =>
          this.ports.transport.save(pending, controller.signal),
        ),
        aborted,
      ]);
    } catch {
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", abort);
      if (this.network === controller) this.network = null;
    }
    const writer = this.writer;
    if (
      !this.current() ||
      !writer?.active ||
      this.pendingValue?.operationId !== pending.operationId
    )
      return "inactive";
    if (result && !result.ok && result.retryable === false) {
      if (!this.writesPaused) this.locked("reconcile", "save-rejected");
      return "pending";
    }
    if (
      !result?.ok ||
      result.ritualId !== this.base.ritualId ||
      !id(result.revisionId) ||
      !Number.isSafeInteger(result.version) ||
      result.version !== pending.expectedVersion + 1
    ) {
      if (!this.writesPaused) {
        this.setPhase("pending");
        this.notifySafely();
      }
      return "pending";
    }
    const receipt: RitualPublicationRequestV1 = Object.freeze({
      version: 1,
      operationId: pending.operationId,
      expectedActorId: this.base.ownerId,
      ritualId: this.base.ritualId,
      expectedRevisionId: result.revisionId,
      expectedVersion: result.version,
    });
    let acknowledged = false,
      receiptReadComplete = false,
      protocolAdopted = false;
    const atomicConfirmation = this.ports.store.confirmAndRead;
    try {
      await writer.run(async () => {
        try {
          const { status, raw } = atomicConfirmation
            ? await atomicConfirmation(receipt)
            : {
                status: await this.ports.store.confirm(receipt),
                raw: await this.ports.store.load(
                  this.base.ownerId,
                  this.base.ritualId,
                ),
              };
          receiptReadComplete = true;
          this.retained = structuredClone(raw);
          this.lastReceipt = receipt;
          const stored =
            raw === undefined
              ? undefined
              : readSemanticDraftV2(raw, this.base.ownerId, this.base.ritualId);
          if (
            status === false ||
            status === "retained-unrebased" ||
            status === "retained-unsupported" ||
            (raw !== undefined && !stored)
          ) {
            if (this.retirement) this.retirement.blocked = true;
            if (!this.writesPaused)
              this.locked(
                status === "retained-unsupported" ? "recovery" : "reconcile",
                status === "retained-unsupported"
                  ? "unsupported"
                  : "base-conflict",
              );
            return;
          }
          if (
            stored &&
            (stored.baseRevisionId !== receipt.expectedRevisionId ||
              stored.baseVersion !== receipt.expectedVersion ||
              stored.pending)
          ) {
            if (this.retirement) this.retirement.blocked = true;
            if (!this.writesPaused) this.locked("reconcile", "base-conflict");
            return;
          }
          if (this.retirement && this.mode === "visual" && !stored)
            this.retirement.blocked = true;
          // Update protocol and latest live content inside the serialized operation,
          // before any queued autosave can build another row against the old base.
          this.baseRevisionId = receipt.expectedRevisionId;
          this.baseVersion = receipt.expectedVersion;
          this.pendingValue = null;
          this.pendingIntent = null;
          protocolAdopted = true;
          this.savedDocumentJson = pending.source;
          this.savedTitle =
            pending.title ??
            (this.base.baseVersion === receipt.expectedVersion &&
            this.base.baseRevisionId === receipt.expectedRevisionId
              ? this.base.title
              : null);
          // A receipt records server truth, but cannot repair an earlier local
          // failure or restore exclusive ownership. Preserve that pause and the
          // newest in-memory input without another follow-up write.
          if (this.writesPaused || !writer.active) {
            this.notifySafely();
            return;
          }
          if (this.mode === "visual") {
            if (!stored) {
              this.locked("recovery", "projection");
              return;
            }
            if (
              this.base.baseVersion > this.baseVersion ||
              (this.base.baseVersion === this.baseVersion &&
                this.base.baseRevisionId !== this.baseRevisionId)
            )
              this.locked("reconcile", "base-conflict");
            else {
              this.setPhase("editing");
              acknowledged = true;
              this.notifySafely();
            }
            return;
          }
          const latest = this.captureValue!,
            sequence = this.sequence;
          let draft: SemanticDraftV2 | undefined;
          try {
            draft = this.row(latest, null);
          } catch {
            // Confirmation succeeded. A newer over-limit capture remains in
            // memory beside the rebased durable row; this is not a storage error.
            this.issue = "draft-limit";
          }
          if (draft) {
            await this.ports.store.save(draft);
            this.retained = draft;
            this.durableSequence = sequence;
            if (!this.latestFrame || sequence >= this.latestFrame.sequence)
              this.latestFrame = { capture: latest, sequence };
          }
          if (this.writesPaused || !writer.active) {
            this.notifySafely();
            return;
          }
          if (
            this.base.baseVersion > this.baseVersion ||
            (this.base.baseVersion === this.baseVersion &&
              this.base.baseRevisionId !== this.baseRevisionId)
          )
            this.locked("reconcile", "base-conflict");
          else {
            this.setPhase("editing");
            if (draft && sequence === this.sequence) this.issue = null;
            acknowledged = true;
            this.notifySafely();
          }
        } catch (error) {
          // Latch before this writer job rejects: its successor can start before
          // the outer run() catch observes that rejection.
          if (!protocolAdopted && (receiptReadComplete || !atomicConfirmation))
            this.confirmUncertain = true;
          if (this.retirement && this.confirmUncertain)
            this.retirement.blocked = true;
          throw error;
        }
      });
    } catch {
      // A failed compatibility read cannot prove whether the local receipt
      // rebased. Keep the frozen obligation instead of writing an assumed base.
      if (!this.current() || !writer.active) return "inactive";
      this.locked("local-error", "local-write");
      return "local-error";
    }
    if (!this.current()) return "inactive";
    return acknowledged
      ? "saved"
      : this.phase === "local-error"
        ? "local-error"
        : "pending";
  }

  /** Bind input to one Core source generation. The scope survives Activity;
   * a replacement generation, successful departure or Core disposal retires it.
   */
  leaseSource(): RitualEditorSourceLeaseV2 {
    if (
      this.mode !== "source" ||
      !this.current() ||
      !this.captureValue ||
      this.sourceGeneration === 0 ||
      this.phase === "loading"
    )
      throw new Error("Source generation is inactive");
    const generation = this.sourceGeneration,
      physicalOwner = this.sourcePhysicalOwner(generation);
    // Idempotent for this generation: React may request the same lease during
    // speculative renders. Only a committed handoff changes Main ownership.
    this.mainPhysicalOwner = physicalOwner;
    const current = () =>
      this.current() &&
      this.mode === "source" &&
      this.sourceGeneration === generation;
    return Object.freeze({
      generation,
      current,
      retainPhysical: (snapshot: RitualPhysicalSnapshotV2) =>
        this.retainPhysical("source", physicalOwner, snapshot),
      capture: (value: Omit<RitualSourceHostCaptureV2, "title">) =>
        current() &&
        !!this.captureFrame({
          title: this.captureValue!.title,
          documentJson: value.documentJson,
          sourceBuffer: value.sourceBuffer,
          sourceDirty: value.sourceDirty,
          sourceIdentities: value.sourceIdentities,
        }),
      validated: (
        value: Extract<RitualSourceV2Flush, { kind: "valid" }>["value"],
      ) => current() && this.validated(value),
      status: (value: RitualSourceHostViewV2["sourceStatus"]) => {
        if (!current()) return false;
        return this.status(value);
      },
      createParser: () => {
        if (!current())
          throw new DOMException("Source generation is inactive", "AbortError");
        return this.leaseParser();
      },
    });
  }

  /** Compatibility entry; new hosts use leaseSource().createParser.
   * Renew one physical view's parser wrapper without terminating its host.
   * Stale requests abort; stale invalidation/disposal cannot cancel a successor.
   * A crashed shared worker stays unavailable until explicit replaceParser().
   */
  leaseParser(): ReturnType<RitualSourceHostPortsV2["createParser"]> {
    const parser = this.parser,
      generation = this.sourceGeneration;
    if (this.mode !== "source" || !this.current() || !parser)
      throw new Error("Source parser is inactive");
    const previous = this.parserLease,
      token = Symbol("source parser view");
    this.parserLease = token;
    if (previous) parser.invalidate();
    return this.wrapSourceParser(
      parser,
      () =>
        this.mode === "source" &&
        this.sourceGeneration === generation &&
        this.parser === parser &&
        this.parserLease === token,
      () => {
        this.parserLease = null;
        parser.invalidate();
      },
    );
  }
  private wrapSourceParser(
    parser: Parser,
    owns: () => boolean,
    release: () => void,
  ): Parser {
    let closed = false,
      epoch = 0;
    const current = () => !closed && this.current() && owns();
    const superseded = () =>
      new DOMException("Source parser lease is inactive", "AbortError");
    return {
      request: async (...args) => {
        if (!current()) throw superseded();
        const request = ++epoch;
        let result: Awaited<ReturnType<typeof parser.request>>;
        try {
          result = await parser.request(...args);
        } catch (error) {
          if (!current() || request !== epoch) throw superseded();
          throw error;
        }
        if (!current() || request !== epoch) throw superseded();
        return result;
      },
      invalidate: () => {
        ++epoch;
        if (current()) parser.invalidate();
      },
      dispose: () => {
        const owned = current();
        closed = true;
        ++epoch;
        if (owned) release();
      },
    };
  }
  /** Explicit worker retry preserves captured raw source/hints; remount resets
   * Undo. Scoped hosts retire/capture the old view before calling this method;
   * it does not settle physical input. Failure also retires the old generation.
   */
  replaceParser(): boolean {
    if (
      this.mode !== "source" ||
      !this.current() ||
      this.writesPaused ||
      this.sourceStatus !== "unavailable" ||
      this.transfer ||
      !["editing", "pending"].includes(this.phase)
    )
      return false;
    this.parserLease = null;
    const previous = this.parser;
    this.parser = null;
    this.sourceGeneration++;
    this.sourceStatus = "unavailable";
    // Termination is best effort; an exception must not strand the source on
    // a half-disposed client or prevent an explicit replacement attempt.
    try {
      previous?.dispose();
    } catch {}
    try {
      this.parser = this.ports.createParser();
      this.sourceStatus = "checking";
      this.emit();
      return true;
    } catch {
      this.emit();
      return false;
    }
  }

  /** Compatibility entry; new hosts use leaseSource().status. Keep terminal
   * checker failure visible until explicit restart, without changing raw input.
   */
  status(value: RitualSourceHostViewV2["sourceStatus"]): boolean {
    if (
      this.mode !== "source" ||
      !this.current() ||
      (this.sourceStatus === "unavailable" && value !== "unavailable")
    )
      return false;
    this.sourceStatus = value;
    this.emit();
    return true;
  }
  /** Export live JSON, including incomplete Unicode. Source live data may retain
   * an opaque Visual recovery and explicit conflict marker; exporting never
   * resolves that conflict. A non-JSON retained record
   * is marked separately and left untouched for a compatible editor.
   */
  exportJson(): string {
    if (this.retirement?.resolving || this.retirement?.resolved)
      throw new Error("Held recovery is being resolved");
    const retainedNeedsCompatibleEditor =
      this.retained !== undefined && !exactJsonRecovery(this.retained);
    const live =
      this.allowVisual && this.mode === "visual"
        ? this.visualInput
        : this.captureValue;
    if (retainedNeedsCompatibleEditor && !live)
      throw new TypeError("Recovery requires a compatible editor for export");
    // Preserve live edits even when the retained IDB value cannot be represented
    // exactly as JSON. That untouched value requires a compatible editor.
    const retained = retainedNeedsCompatibleEditor ? null : this.retained;
    const partial = retainedNeedsCompatibleEditor
      ? { retainedRequiresCompatibleEditor: true }
      : {};
    if (this.allowVisual && this.mode === "visual") {
      return JSON.stringify({
        format: "magickli-ritual-editor-recovery",
        version: 2,
        mode: "visual",
        ...(this.surfaceCleanup
          ? {
              surfaceCleanup: true,
              persistenceIssue: this.issue,
              physicalRecovery: this.legacyPhysicalRecovery,
            }
          : {}),
        ownerId: this.base.ownerId,
        ritualId: this.base.ritualId,
        retained: retained ?? null,
        ...partial,
        liveVisual: this.visualInput,
        liveVisualUnavailable:
          !this.visualInput || this.visualInput.rawJson === null,
        latestFrame: this.latestFrame,
        pending: this.pendingValue,
        pendingIntent: this.pendingIntent,
        lastReceipt: this.lastReceipt,
      });
    }

    return JSON.stringify({
      format: "magickli-ritual-editor-recovery",
      version: 1,
      ...(this.surfaceCleanup
        ? {
            surfaceCleanup: true,
            persistenceIssue: this.issue,
            physicalRecovery: this.legacyPhysicalRecovery,
          }
        : {}),
      ownerId: this.base.ownerId,
      ritualId: this.base.ritualId,
      retained,
      ...partial,
      live: this.captureValue,
      pending: this.pendingValue,
      pendingIntent: this.pendingIntent,
      lastReceipt: this.lastReceipt,
    });
  }
  private disposeVisualSurface() {
    try {
      this.visualSurface?.capturePhysical?.();
    } catch {
      /* Existing memory stays held. */
    }
    this.visualOwner = null;
    this.visualController?.abort();
    this.visualController = null;
    const surface = this.visualSurface;
    this.visualSurface = null;
    try {
      surface?.dispose();
    } catch {
      /* A failed physical adapter cannot prevent writer release. */
    }
  }
  private visualCurrent(owner: object, controller: AbortController) {
    return () =>
      this.current() &&
      this.visualOwner === owner &&
      !controller.signal.aborted;
  }
  private pinCurrent(pin: TransferPin | null) {
    return (
      !pin ||
      (pin.sequence === this.sequence &&
        pin.pending === this.pendingValue &&
        pin.revision === this.baseRevisionId &&
        pin.version === this.baseVersion &&
        pin.phase === this.phase)
    );
  }
  private reverseCurrent(operation: ReverseOperation): boolean {
    return (
      this.current() &&
      this.transfer === operation &&
      !operation.controller.signal.aborted &&
      (operation.retiring || this.visualOwner === operation.visualOwner) &&
      this.mode === "visual" &&
      this.sourceGeneration === operation.generation &&
      !!this.writer?.active &&
      !this.writesPaused &&
      !this.surfaceCleanup &&
      !this.network &&
      !this.projection &&
      (!this.pendingIntent || this.pendingIntent === this.pendingValue) &&
      ["editing", "pending"].includes(this.phase) &&
      this.pinCurrent(operation.pin)
    );
  }
  private reverseSourceCurrent(operation: ReverseOperation) {
    return (
      this.current() &&
      this.mode === "source" &&
      this.sourceGeneration === operation.generation &&
      operation.candidate?.state === "adopted"
    );
  }
  private releaseReverseCandidate(operation: ReverseOperation) {
    if (operation.candidate?.state !== "pending") return;
    const parser = operation.candidate.parser;
    operation.candidate = { state: "released" };
    this.parserLease = null;
    try {
      parser.dispose();
    } catch {
      /* Release ownership before a reentrant port. */
    }
  }
  /** Persistent candidate callbacks have no physical bridge/Ready/view scope. */
  private reverseSourceLease(
    operation: ReverseOperation,
  ): RitualEditorSourceLeaseV2 {
    const sourceCurrent = () => this.reverseSourceCurrent(operation);
    const pending = () =>
      operation.candidate?.state === "pending" &&
      this.reverseCurrent(operation);
    const refuse = () => {
      this.releaseReverseCandidate(operation);
      operation.controller.abort();
      return false;
    };
    const physicalOwner = this.sourcePhysicalOwner(operation.generation);
    return Object.freeze({
      generation: operation.generation,
      retainPhysical: (snapshot: RitualPhysicalSnapshotV2) =>
        this.retainPhysical("source", physicalOwner, snapshot),
      current: () => pending() || sourceCurrent(),
      capture: (value: Omit<RitualSourceHostCaptureV2, "title">) => {
        if (sourceCurrent())
          return !!this.captureFrame({
            title: this.captureValue!.title,
            documentJson: value.documentJson,
            sourceBuffer: value.sourceBuffer,
            sourceDirty: value.sourceDirty,
            sourceIdentities: value.sourceIdentities,
          });
        if (!pending() || !operation.seed) return false;
        return value.sourceBuffer === operation.seed.source &&
          sameJson(value.documentJson, operation.seed.documentJson) &&
          !!readRitualSourceIdentities(
            value.sourceIdentities ?? [],
            lf(value.sourceBuffer).length,
          )
          ? true
          : refuse();
      },
      validated: (
        value: Extract<RitualSourceV2Flush, { kind: "valid" }>["value"],
      ) => {
        if (sourceCurrent()) return this.validated(value);
        if (!pending() || !operation.seed) return false;
        return value.snapshot.sourceBuffer === operation.seed.source &&
          sameJson(JSON.stringify(value.document), operation.seed.documentJson)
          ? true
          : refuse();
      },
      status: (value: RitualSourceHostViewV2["sourceStatus"]) => {
        if (sourceCurrent()) return this.status(value);
        if (!pending()) return false;
        if (operation.status !== "unavailable") operation.status = value;
        return true;
      },
      createParser: () => {
        if (sourceCurrent()) return this.leaseParser();
        if (!pending() || operation.candidate?.state !== "pending")
          throw new DOMException("Source candidate is inactive", "AbortError");
        const parser = operation.candidate.parser,
          previous = this.parserLease,
          token = Symbol("source candidate view");
        this.parserLease = token;
        if (previous) parser.invalidate();
        return this.wrapSourceParser(
          parser,
          () =>
            this.parserLease === token &&
            ((pending() &&
              operation.candidate?.state === "pending" &&
              operation.candidate.parser === parser) ||
              (sourceCurrent() && this.parser === parser)),
          () => {
            this.parserLease = null;
            parser.invalidate();
          },
        );
      },
    });
  }
  private reverseScope(
    operation: ReverseOperation,
  ): RitualEditorReverseScopeV2 {
    return Object.freeze({
      signal: operation.controller.signal,
      current: () => this.reverseCurrent(operation),
      prepareSource: (input: Omit<RitualEditorVisualInputV2, "title">) =>
        this.prepareReverseSource(operation, input),
    });
  }
  private ownRetiredVisual(
    raw: RitualVisualV2RawCapture | null,
  ): RitualVisualV2RawCapture | null {
    let rawJson: string | null = null;
    try {
      if (!raw) return null;
      const value = raw.rawJson;
      if (typeof value === "string") rawJson = value;
      if (raw.durability === "unavailable" && value === null)
        return Object.freeze({
          durability: "unavailable",
          rawJson: null,
          recovery: null,
        });
      if (rawJson === null) return null;
      if (raw.durability === "ready") {
        const recovery = readRitualVisualRecovery(raw.recovery);
        if (recovery?.editorJson === rawJson)
          return Object.freeze({
            durability: "ready",
            rawJson,
            recovery,
          });
      }
      const durability =
        raw.durability === "capacity" ? "capacity" : "unrestorable";
      return Object.freeze({ durability, rawJson, recovery: null });
    } catch {
      /* An envelope fault must not discard an already supplied raw string. */
    }
    return rawJson === null
      ? null
      : Object.freeze({ durability: "unrestorable", rawJson, recovery: null });
  }
  private recordRetiredVisual(raw: RitualVisualV2RawCapture | null) {
    // Recovery owns physical cleanup. Host notifications cannot unwind it after
    // the leaving view is gone; callers notify safely after recording the data.
    this.captureVisualContentFrame(
      {
        rawJson: raw?.rawJson ?? null,
        recovery: raw?.recovery ?? null,
        durability: raw?.durability ?? "unavailable",
        validation: "unavailable",
        documentJson: null,
      },
      false,
    );
  }
  private disposeSourceSurface() {
    const surface = this.sourceSurface;
    this.sourceSurface = null;
    try {
      surface?.dispose();
    } catch {
      /* Immediate Core close still drains accepted writes. */
    }
  }
  private async prepareVisualFrom(
    recovery: RitualVisualRecovery,
    owner: object,
    controller: AbortController,
  ): Promise<{
    prepared: PreparedRitualEditorVisualV2;
    actual: RitualSemanticDocumentV2 | null;
  } | null> {
    const prepared = await this.ports.prepareVisual?.(
      recovery,
      controller.signal,
      this.visualCurrent(owner, controller),
      (snapshot) => this.retainPhysical("visual", owner, snapshot),
    );
    if (!prepared) return null;
    let accepted = false;
    try {
      if (!this.visualCurrent(owner, controller)() || !prepared.canActivate())
        return null;
      const actual =
        prepared.restoredAs === "valid"
          ? readRitualSourceV2Document(prepared.documentJson)
          : null;
      if (prepared.restoredAs === "valid" && !actual) return null;
      accepted = true;
      return { prepared, actual };
    } finally {
      if (!accepted) prepared.dispose();
    }
  }

  private async recreateReverseVisual(
    raw: RitualVisualV2RawCapture | null,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (!this.current()) return false;
    this.disposeVisualSurface();
    if (!this.current()) return false;
    this.recordRetiredVisual(raw);
    if (raw?.durability !== "ready" || this.surfaceCleanup || signal.aborted) {
      this.blockSurface();
      return false;
    }
    const owner = {},
      controller = new AbortController();
    this.visualOwner = owner;
    this.visualController = controller;
    this.visualRestoring = true;
    this.notifySafely();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    let cancelWait!: () => void;
    const cancelled = new Promise<null>((resolve) => {
      cancelWait = () => resolve(null);
      controller.signal.addEventListener("abort", cancelWait, { once: true });
      if (controller.signal.aborted) cancelWait();
    });
    try {
      if (!this.current() || controller.signal.aborted) {
        this.blockSurface();
        return false;
      }
      // The helper retains late-result cleanup ownership after an abort wins.
      const loaded = await Promise.race([
        this.prepareVisualFrom(raw.recovery, owner, controller),
        cancelled,
      ]);
      if (!this.current()) {
        loaded?.prepared.dispose();
        return false;
      }
      // Own the delivered target before any fallible guard/activation call.
      this.visualSurface = loaded?.prepared ?? null;
      if (
        !loaded ||
        !this.visualCurrent(owner, controller)() ||
        !loaded.prepared.canActivate() ||
        !this.writer?.active ||
        this.writesPaused ||
        this.surfaceCleanup
      ) {
        this.disposeVisualSurface();
        this.blockSurface();
        return false;
      }
      this.captureVisualContentFrame(
        {
          rawJson: raw.rawJson,
          recovery: raw.recovery,
          durability: "ready",
          validation: loaded.prepared.restoredAs,
          documentJson: loaded.actual ? JSON.stringify(loaded.actual) : null,
        },
        false,
      );
      if (
        !loaded.prepared.activate() ||
        !this.visualCurrent(owner, controller)()
      ) {
        this.disposeVisualSurface();
        this.blockSurface();
        return false;
      }
      this.mainPhysicalOwner = owner;
      return true;
    } catch {
      this.disposeVisualSurface();
      this.blockSurface();
      return false;
    } finally {
      signal.removeEventListener("abort", abort);
      controller.signal.removeEventListener("abort", cancelWait);
      this.visualRestoring = false;
    }
  }
  private retainReverseConflict(
    raw: Extract<RitualVisualV2RawCapture, { durability: "ready" }>,
    source: RitualEditorReverseSourceRecoveryV2 | null,
  ) {
    if (!this.current() || this.mode !== "source" || !this.captureValue) return;
    const latest = source ? this.ownSourceRecovery(source) : null;
    this.captureFrame(
      {
        ...this.captureValue,
        ...(latest
          ? { sourceBuffer: latest.source, sourceIdentities: latest.identities }
          : {}),
        sourceDirty: true,
        sourceConflict: true,
        visualRecovery: raw.recovery,
      },
      false,
    );
    this.blockSurface(latest ?? undefined);
  }
  private async prepareReverseSource(
    operation: ReverseOperation,
    input: Omit<RitualEditorVisualInputV2, "title">,
  ): Promise<RitualEditorReverseSeedV2 | null> {
    if (!this.reverseCurrent(operation) || operation.requested) return null;
    operation.requested = true;
    const live = this.visualInput,
      document =
        live?.validation === "valid" && live.durability === "ready"
          ? readRitualSourceV2Document(live.documentJson)
          : null,
      recovery = live ? readRitualVisualRecovery(live.recovery) : null;
    if (
      !live ||
      !document ||
      !recovery ||
      recovery.editorJson !== live.rawJson ||
      input.validation !== "valid" ||
      input.durability !== "ready" ||
      input.rawJson !== live.rawJson ||
      !input.documentJson ||
      !sameJson(input.documentJson, live.documentJson!) ||
      input.recovery?.editorJson !== live.rawJson
    ) {
      operation.rejection = "invalid";
      return null;
    }
    const documentJson = JSON.stringify(document);
    operation.pin = {
      sequence: this.sequence,
      pending: this.pendingValue,
      revision: this.baseRevisionId,
      version: this.baseVersion,
      phase: this.phase,
    };
    let source: string;
    try {
      source = await this.ports.print(
        documentJson,
        operation.controller.signal,
      );
    } catch {
      operation.rejection = "unavailable";
      return null;
    }
    if (!this.reverseCurrent(operation)) return null;
    if (
      !isBoundedRitualSourceV2(source) ||
      !isWellFormedRitualText(source) ||
      source.includes("\r")
    ) {
      operation.rejection = "invalid";
      return null;
    }
    try {
      // Visual mode owns no active Source parser. The candidate alone owns this
      // worker until promotion; abort can release it without waiting for UI.
      const parser = this.ports.createParser();
      operation.candidate = { state: "pending", parser };
      if (!this.reverseCurrent(operation)) {
        this.releaseReverseCandidate(operation);
        return null;
      }
      const lease = this.reverseSourceLease(operation),
        port: RitualEditorReverseSeedV2 = Object.freeze({
          document,
          source,
          lease,
          current: lease.current,
          sourceCurrent: () => this.reverseSourceCurrent(operation),
        });
      operation.seed = {
        source,
        document,
        documentJson,
        rawJson: live.rawJson!,
        recovery,
        title: live.title,
        port,
      };
      return port;
    } catch {
      this.releaseReverseCandidate(operation);
      operation.rejection = "unavailable";
      return null;
    }
  }
  private transferCurrent(operation: ForwardOperation): boolean {
    return (
      this.current() &&
      this.transfer === operation &&
      this.visualOwner === operation.owner &&
      !operation.controller.signal.aborted &&
      !!this.writer?.active &&
      !this.writesPaused &&
      !this.surfaceCleanup &&
      this.mode === "source" &&
      this.sourceGeneration === operation.generation &&
      this.sourceStatus !== "unavailable" &&
      (!this.pendingIntent || this.pendingIntent === this.pendingValue) &&
      !this.network &&
      ["editing", "pending"].includes(this.phase) &&
      this.pinCurrent(operation.pin)
    );
  }
  /** Create persistent callbacks outside the bridge's lexical environment; a
   * live destination must not retain a retired Source Ready/view through it.
   */
  private transferScope(
    operation: ForwardOperation,
  ): RitualEditorTransferScopeV2 {
    const destinationCurrent = this.visualCurrent(
      operation.owner,
      operation.controller,
    );
    return Object.freeze({
      signal: operation.controller.signal,
      current: () => this.transferCurrent(operation),
      destinationCurrent,
      retainPhysical: (snapshot: RitualPhysicalSnapshotV2) =>
        this.retainPhysical("visual", operation.owner, snapshot),
      capture: (input: Omit<RitualEditorVisualInputV2, "title">) =>
        destinationCurrent() && this.captureVisualContent(input),
    });
  }
  private notifySafely() {
    try {
      this.emit();
    } catch {
      // Notification cannot unwind physical adoption or cleanup ownership.
    }
  }
  private ownSourceRecovery(recovery: {
    source: string;
    identities: readonly RitualSourceIdentity[];
  }) {
    // Identity hints are fallible metadata; raw text remains recoverable even
    // when a faulty adapter supplies offsets that do not describe that text.
    const identities =
      readRitualSourceIdentities(
        recovery.identities,
        lf(recovery.source).length,
      ) ?? Object.freeze([]);
    return Object.freeze({ source: recovery.source, identities });
  }
  private blockSurface(
    recovery?: {
      source: string;
      identities: readonly RitualSourceIdentity[];
    },
    final = false,
  ) {
    if (!this.current()) return;
    this.surfaceCleanup = true;
    this.setPhase("read-only");
    // Physical ambiguity does not make safe local persistence unsafe. Keep the
    // source generation alive for final input until trusted owner cleanup.
    const physical = recovery ? this.ownSourceRecovery(recovery) : null;
    if (physical) this.legacyPhysicalRecovery = physical;
    const sourceOwner = this.sourcePhysicalOwners.get(this.sourceGeneration);
    // A final native teardown has stronger evidence (including composition)
    // than a transfer result. A staged Source candidate is never Visual Main.
    if (
      recovery &&
      this.mode === "source" &&
      sourceOwner &&
      sourceOwner === this.mainPhysicalOwner &&
      this.physicalRecovery.get("source")?.owner !== sourceOwner
    )
      this.retainPhysical("source", sourceOwner, {
        text: recovery.source,
        encoding: "pug-v2-source",
        identities: readRitualSourceIdentities(
          recovery.identities,
          lf(recovery.source).length,
        ),
        lineEndings: "exact",
        unsettled: null,
      });
    if (this.mode === "source" && this.captureValue) {
      // A delivered/late result can predate Core input. Only synchronous finish
      // owns the final teardown snapshot, including remember-only input.
      this.captureFrame(
        {
          title: this.captureValue.title,
          sourceBuffer:
            final && physical
              ? physical.source
              : this.captureValue.sourceBuffer,
          sourceIdentities:
            final && physical
              ? physical.identities
              : this.captureValue.sourceIdentities,
          documentJson: JSON.stringify(this.documentValue),
          sourceDirty: true,
        },
        false,
      );
    }
    this.notifySafely();
  }
  /** Wait for accepted local work and verify durability, rather than treating a
   * queue barrier as proof. Later input remains visible through sequence lag.
   * Never call from inside a writer job.
   */
  async flushLocal(): Promise<void> {
    const writer = this.writer,
      target = this.sequence;
    if (!this.current() || !writer?.active || this.writesPaused)
      throw new Error("Local draft is not durable");
    await writer.run(async () => {});
    if (
      !this.current() ||
      !writer.active ||
      this.writesPaused ||
      this.durableSequence < target
    )
      throw new Error("Local draft is not durable");
  }
  /** Cancel preparation. Source ownership survives cancellation and any delayed
   * cleanup; a noncooperative bridge remains busy until its result is disposed.
   */
  cancelSourceToVisual(): void {
    if (this.transfer?.kind === "to-visual") this.transfer.controller.abort();
  }
  /** Cancellation cannot revoke an already adopted Source worker. */
  cancelVisualToSource(): void {
    const operation = this.transfer;
    if (
      operation?.kind === "to-source" &&
      operation.candidate?.state !== "adopted"
    )
      operation.controller.abort();
  }
  /** Abort races preparation only. An abandoned result keeps the busy slot
   * until its late cleanup completes; worker ownership is handled separately.
   */
  private async withTransferPreparation<Prepared, Outcome>(
    controller: AbortController,
    timeoutMs: number,
    prepare: () => Promise<Prepared>,
    consume: (prepared: Prepared) => Promise<Outcome>,
    cleanup: (prepared: Prepared) => void,
    finish: () => void,
    unavailable: Outcome,
  ): Promise<Outcome> {
    let abandoned = false,
      settled = false,
      started = false,
      settledResult: Prepared | undefined;
    let cancelWait!: () => void;
    const cancellation = new Promise<null>((resolve) => {
      cancelWait = () => resolve(null);
      controller.signal.addEventListener("abort", cancelWait, { once: true });
    });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      if (controller.signal.aborted) return unavailable;
      started = true;
      const pending = Promise.resolve().then(prepare);
      void pending.then(
        (result) => {
          settled = true;
          settledResult = result;
          if (abandoned) {
            try {
              cleanup(result);
            } finally {
              finish();
            }
          }
        },
        () => {
          settled = true;
          if (abandoned) finish();
        },
      );
      const result = await Promise.race([pending, cancellation]);
      return result === null ? unavailable : await consume(result);
    } catch {
      return unavailable;
    } finally {
      abandoned = true;
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", cancelWait);
      try {
        if (settledResult !== undefined) cleanup(settledResult);
      } finally {
        if (settled || !started) finish();
        else {
          controller.abort();
          this.notifySafely();
        }
      }
    }
  }
  /** Experimental trusted reverse bridge. Core owns the candidate worker and
   * promotes Source capture before first enable; publication is never invoked.
   */
  async switchVisualToSource(
    bridge: RitualEditorReversePortsV2,
    timeoutMs = 15_000,
  ): Promise<RitualEditorReverseResultV2> {
    if (!this.allowVisual || !this.current() || !this.writer?.active)
      return "inactive";
    if (
      this.transfer ||
      this.mode !== "visual" ||
      !this.captureValue ||
      !this.visualOwner ||
      this.parser ||
      this.writesPaused ||
      this.surfaceCleanup ||
      this.visualRestoring ||
      this.network ||
      this.projection ||
      !["editing", "pending"].includes(this.phase) ||
      (this.pendingIntent && this.pendingIntent !== this.pendingValue)
    )
      return "busy";
    const operation: ReverseOperation = {
      kind: "to-source",
      controller: new AbortController(),
      visualOwner: this.visualOwner,
      generation: ++this.sourceGeneration,
      pin: null,
      requested: false,
      retiring: false,
      candidate: null,
      status: "checking",
      rejection: null,
      seed: null,
    };
    this.transfer = operation;
    const release = () => this.releaseReverseCandidate(operation);
    operation.controller.signal.addEventListener("abort", release);
    const scope = this.reverseScope(operation);
    let retireEntered = false,
      closedCalled = false,
      closedAccepted = false,
      protocolInvalid = false,
      closedRaw: RitualVisualV2RawCapture | null = null;
    const adopted = () => operation.candidate?.state === "adopted";
    const finishAttempt = () => {
      if (!adopted()) {
        operation.controller.abort();
        release();
      }
      operation.controller.signal.removeEventListener("abort", release);
      operation.seed = null;
      operation.pin = null;
      if (this.transfer === operation) {
        this.transfer = null;
        this.emitSuppressed = false;
      }
      this.notifySafely();
    };
    const cleanupResult = (
      result: Awaited<ReturnType<typeof bridge.prepare>>,
    ) => {
      if (result.kind !== "prepared") return;
      try {
        result.dispose();
      } catch {
        this.blockSurface();
      }
      if (!adopted()) {
        try {
          result.surface.dispose();
        } catch {
          this.blockSurface();
        }
      }
    };
    const sourceRecovery = (result: PreparedRitualEditorReverseV2) => {
      try {
        return result.surface.recovery();
      } catch {
        return null;
      }
    };
    const consume = async (
      result: Awaited<ReturnType<typeof bridge.prepare>>,
    ): Promise<RitualEditorReverseResultV2> => {
      if (result.kind !== "prepared") return operation.rejection ?? result.kind;
      const seed = operation.seed;
      if (
        !scope.current() ||
        !seed ||
        result.seed !== seed.port ||
        operation.candidate?.state !== "pending" ||
        operation.status === "unavailable"
      )
        return "busy";
      let frame: EditorCapture, model: RitualSemanticDocumentV2;
      try {
        const actual = readRitualSourceV2Document(
          JSON.stringify(result.document),
        );
        if (
          !actual ||
          !sameJson(JSON.stringify(actual), seed.documentJson) ||
          result.recovery.source !== seed.source ||
          !result.canActivate()
        )
          return "invalid";
        model = readRitualSourceV2Document(seed.documentJson)!;
        frame = this.own({
          title: seed.title,
          sourceBuffer: result.recovery.source,
          sourceIdentities: result.recovery.identities,
          documentJson: seed.documentJson,
          sourceDirty: false,
          sourceConflict: false,
        });
        this.row(frame);
      } catch {
        return "invalid";
      }
      if (!scope.current()) return "busy";
      const pinnedRaw = Object.freeze({
        durability: "ready" as const,
        rawJson: seed.rawJson,
        recovery: seed.recovery,
      });
      let physical: ReturnType<PreparedRitualEditorReverseV2["finish"]> =
        "unproven";
      this.emitSuppressed = true;
      try {
        physical = result.finish(
          () => {
            if (
              retireEntered ||
              !scope.current() ||
              operation.candidate?.state !== "pending" ||
              operation.status === "unavailable" ||
              !result.canActivate()
            )
              return false;
            retireEntered = true;
            operation.retiring = true;
            bridge.destroyLeaving();
            return true;
          },
          (raw) => {
            if (!retireEntered || closedCalled) {
              protocolInvalid = true;
              return false;
            }
            closedCalled = true;
            closedRaw = this.ownRetiredVisual(raw);
            if (
              !scope.current() ||
              !closedRaw ||
              closedRaw.durability !== "ready" ||
              closedRaw.rawJson !== seed.rawJson ||
              operation.candidate?.state !== "pending" ||
              operation.status === "unavailable" ||
              !result.canActivate()
            )
              return false;
            const parser = operation.candidate.parser;
            // Mark consumption before callback-capable persistence/abort ports.
            operation.candidate = { state: "adopted" };
            this.mode = "source";
            this.mainPhysicalOwner = this.sourcePhysicalOwner(
              operation.generation,
            );
            this.parser = parser;
            this.sourceSurface = result.surface;
            this.documentValue = model;
            this.visualInput = null;
            this.captureValue = frame;
            this.sourceStatus = "valid";
            const sequence = ++this.sequence;
            this.latestFrame = { capture: frame, sequence };
            try {
              void this.persist(frame, sequence).catch(() => {});
            } catch {
              this.locked("local-error", "local-write");
            }
            this.disposeVisualSurface();
            closedAccepted =
              this.reverseSourceCurrent(operation) && !this.writesPaused;
            return closedAccepted;
          },
        );
      } catch {
        /* The handshake, rather than an adapter's reported result, owns recovery. */
      } finally {
        if (!adopted()) this.emitSuppressed = false;
      }
      if (!this.current()) return "inactive";
      if (adopted()) {
        if (!protocolInvalid && closedAccepted && physical === "enabled")
          return "activated";
        // Enter recovery before fallible final capture/IO. A destroyed Source
        // must never be reported as editable if that cleanup rejects.
        this.surfaceCleanup = true;
        this.setPhase("read-only");
        // Keep capture current through actual Source retirement, including blur.
        try {
          result.surface.dispose();
        } catch {}
        const latest = sourceRecovery(result);
        // Adoption proved this exact pinned raw equals the final retired raw.
        this.retainReverseConflict(pinnedRaw, latest);
        return "blocked";
      }
      if (!retireEntered) {
        if (!protocolInvalid && physical === "retained") return "retained";
        this.blockSurface();
        return "blocked";
      }
      release();
      try {
        result.surface.dispose();
      } catch {
        this.blockSurface();
      }
      if (!closedCalled || protocolInvalid) {
        let raw: RitualVisualV2RawCapture | null = null;
        try {
          raw = this.ownRetiredVisual(result.visualRecovery());
        } catch {}
        this.recordRetiredVisual(raw);
        this.blockSurface(sourceRecovery(result) ?? undefined);
        return "blocked";
      }
      // Actual close was proved by the trusted adapter. Record newest applied
      // data before the asynchronous checked recreation, never an old snapshot.
      return (await this.recreateReverseVisual(
        closedRaw,
        operation.controller.signal,
      ))
        ? "recreate-visual"
        : "blocked";
    };
    this.notifySafely();
    const outcome = await this.withTransferPreparation(
      operation.controller,
      timeoutMs,
      () => bridge.prepare(scope),
      consume,
      cleanupResult,
      finishAttempt,
      "unavailable" as RitualEditorReverseResultV2,
    );
    return !this.current()
      ? "inactive"
      : this.surfaceCleanup
        ? "blocked"
        : outcome;
  }
  /** Adopt the actual prepared PM state in the same turn as physical Source
   * destruction/activation. No projection or publication request is synthesized.
   * This opt-in operation is not a native IME/AT/WebKit rollout proof.
   */
  async switchSourceToVisual(
    bridge: RitualEditorTransferPortsV2,
    timeoutMs = 15_000,
  ): Promise<RitualEditorTransferResultV2> {
    if (!this.allowVisual || !this.current() || !this.writer?.active)
      return "inactive";
    if (
      this.transfer ||
      this.mode !== "source" ||
      !this.captureValue ||
      this.sourceGeneration === 0 ||
      this.writesPaused ||
      this.surfaceCleanup ||
      !["editing", "pending"].includes(this.phase) ||
      this.network ||
      this.projection ||
      (this.pendingIntent && this.pendingIntent !== this.pendingValue)
    )
      return "busy";
    if (this.sourceStatus === "unavailable") return "unavailable";
    const controller = new AbortController(),
      operation: ForwardOperation = {
        kind: "to-visual",
        controller,
        owner: {},
        generation: this.sourceGeneration,
        pin: null,
      };
    this.transfer = operation;
    this.visualOwner = operation.owner;
    this.visualController = controller;
    const scope = this.transferScope(operation);
    let adopted = false,
      retired = false;
    const finishAttempt = () => {
      if (!adopted) {
        controller.abort();
        if (this.visualOwner === operation.owner) {
          this.visualOwner = null;
          this.visualController = null;
        }
      }
      if (this.transfer === operation) this.transfer = null;
      this.notifySafely();
    };
    const cleanupResult = (
      result: Awaited<ReturnType<typeof bridge.prepare>>,
    ) => {
      if (result.kind === "blocked") {
        this.blockSurface(result.recovery);
        return;
      }
      if (result.kind !== "prepared") return;
      try {
        const cleanup = result.dispose();
        if (cleanup.kind === "blocked") this.blockSurface(cleanup.recovery);
      } catch {
        this.blockSurface();
      } finally {
        if (!adopted) {
          try {
            result.surface.dispose();
          } catch {
            this.blockSurface();
          }
        }
      }
    };
    const consume = async (
      result: Awaited<ReturnType<typeof bridge.prepare>>,
    ): Promise<RitualEditorTransferResultV2> => {
      try {
        if (result.kind === "blocked") {
          this.blockSurface(result.recovery);
          return "blocked";
        }
        if (result.kind !== "prepared") return result.kind;
        if (!scope.current()) return "busy";
        operation.pin = {
          sequence: this.sequence,
          pending: this.pendingValue,
          revision: this.baseRevisionId,
          version: this.baseVersion,
          phase: this.phase,
        };
        const source = this.captureValue!,
          input = result.inspect(),
          json = JSON.stringify(result.document),
          model = readRitualSourceV2Document(json),
          recovery = readRitualVisualRecovery(input.recovery);
        if (
          !model ||
          input.validation !== "valid" ||
          input.durability !== "ready" ||
          !input.documentJson ||
          !sameJson(input.documentJson, json) ||
          !recovery ||
          recovery.editorJson !== input.rawJson ||
          source.sourceBuffer !== result.projection.source ||
          JSON.stringify(source.sourceIdentities ?? []) !==
            JSON.stringify(result.observedIdentities)
        )
          return "invalid";
        const frame = this.own({
            title: source.title,
            sourceBuffer: result.projection.source,
            sourceIdentities: result.projection.identities,
            documentJson: json,
            sourceDirty: false,
            sourceConflict: false,
            visualRecovery: recovery,
          }),
          visualInput: RitualEditorVisualInputV2 = Object.freeze({
            title: frame.title,
            rawJson: input.rawJson,
            durability: "ready",
            validation: "valid",
            documentJson: json,
            recovery,
          });
        try {
          this.row(frame);
        } catch {
          this.issue = "draft-limit";
          return "busy";
        }
        if (!scope.current()) return "busy";
        const outcome = result.finish(() => {
          retired = true;
          bridge.destroyLeaving();
        });
        if (outcome.kind === "activated" && scope.current()) {
          // Everything that validates/allocates the frame precedes physical finish.
          this.mode = "visual";
          this.mainPhysicalOwner = operation.owner;
          this.sourceSurface = null;
          this.visualSurface = result.surface;
          this.documentValue = model;
          this.captureValue = frame;
          this.visualInput = visualInput;
          this.sourceStatus = "valid";
          this.sourceGeneration++;
          this.parserLease = null;
          const parser = this.parser;
          this.parser = null;
          const sequence = ++this.sequence;
          this.latestFrame = { capture: frame, sequence };
          adopted = true;
          // Retire the attempt in this same turn. A hide/cancel queued by
          // Source cleanup must not abort the now-independent Visual lifetime.
          if (this.transfer === operation) this.transfer = null;
          try {
            void this.persist(frame, sequence).catch(() => {});
          } catch {
            this.locked("local-error", "local-write");
          }
          try {
            parser?.dispose();
          } catch {}
          return "activated";
        }
        if (outcome.kind === "blocked") {
          this.blockSurface(outcome.recovery, true);
          return "blocked";
        }
        if (
          outcome.kind === "recreate-source" ||
          outcome.kind === "activated"
        ) {
          if (!this.current()) return "inactive";
          this.sourceGeneration++;
          this.parserLease = null;
          try {
            this.parser?.invalidate();
          } catch {}
          const recovery = this.ownSourceRecovery(outcome.recovery);
          this.captureFrame(
            {
              title: this.captureValue!.title,
              documentJson: JSON.stringify(this.documentValue),
              sourceBuffer: recovery.source,
              sourceIdentities: recovery.identities,
              sourceDirty: true,
            },
            false,
          );
          if (this.sourceStatus !== "unavailable")
            this.sourceStatus = "checking";
          return "recreate-source";
        }
        return "retained";
      } catch {
        if (retired) {
          this.blockSurface();
          return "blocked";
        }
        return "unavailable";
      }
    };
    this.notifySafely();
    if (!scope.current()) {
      finishAttempt();
      return "busy";
    }
    const outcome = await this.withTransferPreparation(
      controller,
      timeoutMs,
      async () =>
        scope.current() ? bridge.prepare(scope) : { kind: "busy" as const },
      consume,
      cleanupResult,
      finishAttempt,
      "unavailable" as RitualEditorTransferResultV2,
    );
    return this.surfaceCleanup && this.current() ? "blocked" : outcome;
  }
  private sourcePhysicalOwner(generation: number): object {
    let owner = this.sourcePhysicalOwners.get(generation);
    if (!owner) {
      owner = {};
      this.sourcePhysicalOwners.set(generation, owner);
    }
    return owner;
  }
  /** Drop only a snapshot redundant with accepted memory before/after this frame.
   * Earlier hide/StrictMode cleanup must not block fresh child teardown, while a
   * divergent physical copy, partial input and held obligations stay protected. */
  private supersedeSettledPhysical(
    surface: "source" | "visual",
    redundant: (snapshot: RitualPhysicalSnapshotV2) => boolean,
  ): void {
    const entry = this.physicalRecovery.get(surface);
    if (
      this.retirement ||
      this.surfaceCleanup ||
      !entry ||
      entry.owner !== this.mainPhysicalOwner ||
      entry.snapshot.unsettled ||
      entry.snapshot.omittedLeafNodes ||
      (surface === "source" && entry.snapshot.identities === null) ||
      !redundant(entry.snapshot)
    )
      return;
    this.physicalRecovery.delete(surface);
    this.physicalRevision++;
  }
  private retainPhysical(
    surface: "source" | "visual" | "title",
    owner: object,
    snapshot: RitualPhysicalSnapshotV2,
  ): boolean {
    const value = this.retirement;
    if (
      value?.complete ||
      value?.resolving ||
      value?.releasing ||
      (!this.alive && !value) ||
      (surface === "title"
        ? owner !== this.titlePhysicalOwner
        : owner !== this.mainPhysicalOwner) ||
      (surface === "source" &&
        owner !== this.sourcePhysicalOwners.get(this.sourceGeneration))
    )
      return false;
    const owned = ownRitualPhysicalSnapshotV2(snapshot),
      previous = this.physicalRecovery.get(surface);
    this.physicalRecovery.set(surface, {
      owner,
      snapshot: owned,
    });
    if (
      !previous ||
      previous.owner !== owner ||
      JSON.stringify(previous.snapshot) !== JSON.stringify(owned)
    )
      this.physicalRevision++;
    if (value && this.physicalDiffers()) value.blocked = true;
    return true;
  }
  /** Capture the actual title input at layout teardown, not a rendered prop. */
  retainPhysicalTitle(text: string, composing = false): boolean {
    return this.retainPhysical("title", this.titlePhysicalOwner, {
      text,
      encoding: "plain",
      identities: null,
      lineEndings: "exact",
      unsettled: composing
        ? { reason: "composition", domText: text, partial: false }
        : null,
    });
  }
  private physicalDiffers(): boolean {
    for (const [surface, entry] of this.physicalRecovery) {
      if (surface !== "title" && entry.owner !== this.mainPhysicalOwner)
        continue;
      const value = entry.snapshot;
      if (value.unsettled || value.omittedLeafNodes) return true;
      if (
        surface === "title" &&
        value.text !==
          (this.visualInput?.title ??
            this.captureValue?.title ??
            this.base.title)
      )
        return true;
      if (
        surface === "source" &&
        (value.encoding !== "pug-v2-source" ||
          value.identities === null ||
          value.text !== this.captureValue?.sourceBuffer ||
          JSON.stringify(value.identities) !==
            JSON.stringify(this.captureValue.sourceIdentities ?? []))
      )
        return true;
      if (
        surface === "visual" &&
        (value.encoding !== "pm-json" ||
          value.text !== this.visualInput?.rawJson)
      )
        return true;
    }
    return false;
  }
  /** Held-copy download only. Ordinary exportJson remains the frozen v1/v2 file.
   * Physical strings are manual recovery data, never rendering or Save input. */
  exportRetirementJson(handle: LockedRecoveryHandle): {
    json: string;
    complete: boolean;
    revision: number;
  } {
    const value = this.retirement;
    if (!value || value.handle !== handle || value.resolving || value.complete)
      throw new Error("Held recovery unavailable");
    let semantic: unknown = null,
      semanticStatus: "current" | "stale-capture-failed" | "export-failed" =
        value.captureFailed ? "stale-capture-failed" : "current";
    try {
      semantic = JSON.parse(this.exportJson());
    } catch {
      semanticStatus = "export-failed";
    }
    const complete =
      semantic !== null &&
      semanticStatus === "current" &&
      !this.surfaceCleanup &&
      !this.physicalDiffers();
    const physical = [...this.physicalRecovery].map(([surface, entry]) => ({
      surface,
      current: surface === "title" || entry.owner === this.mainPhysicalOwner,
      ...entry.snapshot,
    }));
    if (semantic === null && physical.length === 0)
      throw new Error("No exportable held recovery");
    return {
      complete,
      revision: this.physicalRevision,
      json: JSON.stringify({
        format: "magickli-ritual-editor-recovery",
        version: 3,
        ownerId: this.base.ownerId,
        ritualId: this.base.ritualId,
        semantic,
        semanticStatus,
        physical,
        complete,
      }),
    };
  }

  /** Freeze the final physical capture before retiring this Core. No IO starts
   * here. Register the opaque handle in the app-lifetime queue before dispose().
   * It retains the original writer until actual persistence succeeds. A blocked
   * capture requires freshly authorized export/discard; it never reacquires. */
  captureRetirementRecovery(
    options: { captureFailed?: boolean } = {},
  ): LockedRecoveryHandle | null {
    if (this.retirementCaptured) return this.retirement?.handle ?? null;
    this.retirementCaptured = true;
    // An unmounted startup with no physical/live input has no new obligation.
    if (!this.captureValue && !options.captureFailed) return null;
    const writer = this.writer;
    const dirty =
      !!options.captureFailed ||
      this.surfaceCleanup ||
      this.durableSequence !== this.sequence ||
      this.issue === "draft-limit" ||
      !!(this.pendingIntent && this.pendingIntent !== this.pendingValue) ||
      this.physicalDiffers();
    // Every accepted raw Visual change increments sequence, including capacity
    // and unready input. An unfinished initial projection is not new input.
    // A read-only/occupied load can already be fully durable; ownership failure
    // alone must never create a permanent unsaved-recovery warning.
    const provisional =
      !dirty &&
      !!this.mainPhysicalOwner &&
      !!writer?.active &&
      !this.writesPaused &&
      !this.confirmUncertain &&
      !this.surfaceCleanup;
    if (!dirty && !provisional) return null;
    const target = dirty ? ++this.sequence : this.sequence;
    let capture: EditorCapture | null = null;
    let blocked =
      !!options.captureFailed ||
      this.surfaceCleanup ||
      !this.alive ||
      !writer?.active ||
      this.confirmUncertain ||
      this.physicalDiffers() ||
      (this.writesPaused && this.issue !== "local-write");
    try {
      capture = this.captureValue ? this.own(this.captureValue) : null;
      if (capture) this.captureValue = capture;
      if (!capture) throw new RecoveryBlockedError();
      if (
        this.mode === "visual" &&
        (this.visualInput?.durability !== "ready" ||
          this.visualInput.rawJson !== capture.visualRecovery?.editorJson)
      )
        blocked = true;
      this.row(capture, this.pendingValue ?? this.pendingIntent);
      if (!blocked) this.latestFrame = { capture, sequence: target };
    } catch {
      blocked = true;
    }
    const obligation: RetirementRecoveryV2 = {
      handle: Object.freeze({
        persist: () => this.persistRetirement(obligation),
      }),
      capture,
      target,
      pendingId: (this.pendingValue ?? this.pendingIntent)?.operationId ?? null,
      blocked,
      saved: false,
      complete: false,
      running: null,
      resolution: null,
      resolving: false,
      resolved: false,
      failed: false,
      captureFailed: options.captureFailed === true,
      provisional,
      releasing: false,
    };
    this.retirement = obligation;
    return obligation.handle;
  }
  private persistRetirement(obligation: RetirementRecoveryV2): Promise<void> {
    if (obligation.complete) return Promise.resolve();
    if (obligation.resolution) return obligation.resolution.then(() => {});
    if (obligation.running) return obligation.running;
    const attempt = (async () => {
      // Resource cleanup is independent of this durability obligation.
      await this.dispose();
      const writer = this.writer;
      // A provisional handle protects only this commit's late physical capture.
      // Losing a clean writer creates no new data to recover or persist. Any
      // already-pending protocol data was durable when this clean handle formed.
      if (
        obligation.provisional &&
        !obligation.blocked &&
        !this.physicalDiffers()
      ) {
        obligation.releasing = true;
        try {
          await writer?.dispose();
        } catch {
          /* No unsaved work exists. */
        }
        this.physicalRecovery.clear();
        obligation.capture = null;
        obligation.complete = true;
        return;
      }
      if (!obligation.saved) {
        if (obligation.blocked || this.confirmUncertain || !writer?.active)
          throw new RecoveryBlockedError();
        try {
          await writer.run(async () => {
            if (
              obligation.blocked ||
              this.confirmUncertain ||
              !writer.active ||
              !obligation.capture ||
              (this.writesPaused && this.issue !== "local-write")
            )
              throw new RecoveryBlockedError();
            const pending = this.pendingValue ?? this.pendingIntent;
            if (pending && pending.operationId !== obligation.pendingId)
              throw new RecoveryBlockedError();
            if (this.durableSequence < obligation.target) {
              let draft: SemanticDraftV2;
              try {
                draft = this.row(obligation.capture, pending);
              } catch {
                throw new RecoveryBlockedError();
              }
              try {
                await this.ports.store.save(draft);
              } catch (error) {
                let name: unknown;
                try {
                  name = (error as Error)?.name;
                } catch {}
                if (
                  [
                    "UnsupportedSemanticDraftError",
                    "UnsupportedSemanticPublicationError",
                    "StaleSemanticDraftError",
                  ].includes(name as string)
                ) {
                  obligation.blocked = true;
                  throw new RecoveryBlockedError();
                }
                throw new Error("Draft could not be preserved locally");
              }
              this.retained = draft;
              this.durableSequence = obligation.target;
            }
            if (
              obligation.blocked ||
              this.confirmUncertain ||
              !writer.active ||
              this.durableSequence < obligation.target
            )
              throw new RecoveryBlockedError();
            obligation.saved = true;
            obligation.releasing = true;
          });
        } catch (error) {
          if (!writer.active || error instanceof RecoveryBlockedError) {
            obligation.blocked = true;
            throw new RecoveryBlockedError();
          }
          throw error;
        }
      }
      // All synchronous native teardown has settled. New physical deliveries
      // are refused once writer release begins, including its await gap.
      obligation.releasing = true;
      await writer?.dispose();
      this.physicalRecovery.clear();
      obligation.capture = null;
      obligation.complete = true;
    })();
    const result = attempt
      .catch((error: unknown) => {
        obligation.failed = true;
        throw error;
      })
      .finally(() => {
        if (obligation.running === result) obligation.running = null;
      });
    obligation.running = result;
    return result;
  }

  /** Metadata only. The immutable handle identity prevents cross-copy release. */
  retirementInfo(handle: LockedRecoveryHandle): RitualRetirementInfoV2 | null {
    const value = this.retirement;
    if (!value || value.handle !== handle) return null;
    const status = value.resolved
      ? "resolved"
      : value.complete
        ? "complete"
        : value.resolving
          ? "resolving"
          : value.blocked || this.confirmUncertain || !this.writer?.active
            ? "blocked"
            : value.running
              ? "saving"
              : value.failed
                ? "failed"
                : "held";
    return Object.freeze({
      status,
      exportable:
        ((value.capture !== null && !value.captureFailed) ||
          this.physicalRecovery.size > 0) &&
        !value.resolving &&
        !value.complete,
    });
  }
  /** Trusted UI only, after fresh scoped sourceEdit verification and explicit
   * saved-file acknowledgement or discard consent. No DB row is deleted. */
  resolveRetirementRecovery(
    handle: LockedRecoveryHandle,
  ): Promise<"released" | "already-saved"> {
    const value = this.retirement;
    if (!value || value.handle !== handle)
      return Promise.reject(new Error("Foreign recovery handle"));
    if (value.resolution) return value.resolution;
    const previous = value.running;
    value.resolving = true;
    const resolution = (async () => {
      await previous?.catch(() => {});
      await this.dispose();
      await this.writer?.dispose();
      const outcome = value.complete
        ? ("already-saved" as const)
        : ("released" as const);
      value.capture = null;
      this.captureValue = null;
      this.latestFrame = null;
      this.retained = undefined;
      this.visualInput = null;
      this.physicalRecovery.clear();
      this.legacyPhysicalRecovery = null;
      this.sourcePhysicalOwners.clear();
      this.mainPhysicalOwner = null;
      this.parser = null;
      this.parserLease = null;
      this.network = null;
      this.projection = null;
      this.pendingValue = null;
      this.pendingIntent = null;
      this.lastReceipt = null;
      this.savedDocumentJson = "";
      this.savedTitle = null;
      this.equality = undefined;
      this.transfer = null;
      this.documentValue = parseRitualSemanticV2Json(
        '{"format":"magickli-ritual","version":2,"nodes":[] }',
      )!;
      this.base = Object.freeze({
        ...this.base,
        title: "",
        documentJson: JSON.stringify(this.documentValue),
      });
      value.complete = true;
      value.resolved = true;
      return outcome;
    })().catch((error: unknown) => {
      value.resolving = false;
      value.failed = true;
      value.resolution = null;
      throw error;
    });
    value.resolution = resolution;
    const finishing = resolution
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        if (value.running === finishing) value.running = null;
      });
    value.running = finishing;
    return resolution;
  }

  /** Stop callbacks and physical/worker resources immediately. Ordinary callers
   * drain/release the writer; a captured retirement handle owns that obligation. */
  dispose(): Promise<void> {
    if (this.closing) return this.closing;
    // Publish the same drain promise before any trusted port can re-enter close.
    let complete!: () => void, fail!: (error: unknown) => void;
    this.closing = new Promise<void>((resolve, reject) => {
      complete = resolve;
      fail = reject;
    });
    this.alive = false;
    this.transfer?.controller.abort();
    this.parserLease = null;
    this.disposeSourceSurface();
    this.disposeVisualSurface();
    // Accepted late jobs may retain protocol/block evidence, never retired UI phase.
    this.phase = "disposed";
    this.projection?.abort();
    this.network?.abort();
    try {
      this.parser?.dispose();
    } catch {}
    try {
      if (this.retirement) complete();
      else {
        this.physicalRecovery.clear();
        this.sourcePhysicalOwners.clear();
        this.mainPhysicalOwner = null;
        Promise.resolve(this.writer?.dispose()).then(complete, fail);
      }
    } catch (error) {
      fail(error);
    }
    return this.closing;
  }
}
