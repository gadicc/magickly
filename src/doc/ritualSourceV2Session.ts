import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityRevision,
} from "./ritualSourceIdentities";
import {
  isBoundedRitualSourceV2,
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";
import {
  createRitualSourceV2Client,
  type RitualSourceV2Client,
} from "./ritualSourceV2Client";
import { seedRitualSourceV2FoldRanges } from "./ritualSourceV2Folding";
import {
  applyRitualSourceV2Projection,
  type RitualSourceProjectionHost,
} from "./ritualSourceV2Projection";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

type Client = Pick<RitualSourceV2Client, "request" | "invalidate" | "dispose">;
type Snapshot = ReturnType<typeof captureRitualSourceIdentitySnapshot>;
/** Unapplied worker projection, deliberately not a RitualSourceV2Validated.
 * observed is only a fence key. Persistable identities belong to projection;
 * its source is LF/UTF16, so the host must compare and retain its raw CRLF buffer.
 */
export interface RitualSourceV2HandoffProjection {
  readonly observed: Snapshot;
  readonly projection: {
    readonly sourceBuffer: string;
    readonly sourceIdentities: readonly RitualSourceIdentity[];
  };
  readonly document: RitualSemanticDocumentV2;
}
export type RitualSourceV2HandoffCheck =
  | Exclude<RitualSourceV2Flush, { kind: "valid" }>
  | {
      readonly kind: "prepared";
      readonly value: RitualSourceV2HandoffProjection;
    };
/** A data-only lease. No capture ownership change, input drain or editor lock. */
export interface RitualSourceV2ProjectionHold {
  check(): Promise<RitualSourceV2HandoffCheck>;
  release(): void;
}
type ProjectionToken = Readonly<{ readOnly: boolean }>;
type Status = "checking" | "valid" | "invalid" | "unavailable";

/** A live EditorView surface; both IME flags must be present for this coordinator. */
export interface RitualSourceV2SessionHost extends RitualSourceProjectionHost {
  readonly compositionStarted: boolean;
  readonly hasFocus: boolean;
}

/** A checked model paired with the exact buffer and ownership adopted in the editor. */
export interface RitualSourceV2Validated {
  readonly snapshot: Snapshot;
  readonly document: RitualSemanticDocumentV2;
}

/** Save can distinguish editable invalid input, transient guards and worker failure. */
export type RitualSourceV2Flush =
  | { readonly kind: "valid"; readonly value: RitualSourceV2Validated }
  | { readonly kind: "invalid" }
  | {
      readonly kind: "busy";
      readonly reason: "inactive" | "composition" | "read-only" | "superseded";
    }
  | { readonly kind: "unavailable" };

/** Callbacks belong to one generation and must not throw or dispatch to CodeMirror. */
export interface RitualSourceV2SessionOptions {
  current(): boolean;
  /** Pure host-supplied strict main-module adoption of compact worker JSON. */
  adopt(documentJson: string): RitualSemanticDocumentV2 | null;
  /** Metadata-only notifications preserve the owner's untouched raw CRLF buffer. */
  onSnapshot(snapshot: Snapshot, sourceChanged: boolean): void;
  onValidated(value: RitualSourceV2Validated): void;
  onStatus(status: Status): void;
  /** Reports host integration errors from background checks, independently of worker failure. */
  onError(error: unknown): void;
  createClient?(): Client;
}

/**
 * One mounted browser editor. changed() runs synchronously for every docChanged,
 * refresh() for guard flips, and metadata-only updates never call either.
 * Synchronous view dispatch and live accessors are required. Save flushes BEFORE
 * locking pending, checks the returned kind and rechecks account/CAS afterward.
 */
export class RitualSourceV2Session {
  private client: Client | null = null;
  private projectionHold: ProjectionToken | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private alive = true;
  private composing = false;
  private applying = false;
  private materializeAfterEdit = false;
  private lastChecked: Snapshot | null = null;
  private inFlight: Snapshot | null = null;
  private status: Status | null = null;

  constructor(
    private readonly host: RitualSourceV2SessionHost,
    private readonly options: RitualSourceV2SessionOptions,
  ) {
    try {
      this.client = (options.createClient ?? createRitualSourceV2Client)();
    } catch {
      this.emit("unavailable");
    }
  }

  /** Capture actual edits immediately, including partial IME text and own ID insertions. */
  changed(historyNavigation = false): void {
    if (!this.alive) return;
    this.cancel();
    if (this.options.current()) {
      try {
        this.options.onSnapshot(
          captureRitualSourceIdentitySnapshot(this.host.state),
          true,
        );
      } catch (error) {
        this.options.onError(error);
      }
    }
    this.emit("checking");
    if (!this.applying) {
      this.materializeAfterEdit = !historyNavigation;
      this.schedule(this.materializeAfterEdit && this.host.hasFocus);
    }
  }

  /** Guard changes validate passively; mounting/recovering/saving never canonicalizes source. */
  refresh(): void {
    // The hold owns its data-only request. A queued initial refresh or guard
    // update must not invalidate that request behind the holder's back.
    if (!this.alive || this.projectionHold) return;
    this.cancel();
    if (!this.applying) this.schedule(false);
  }

  /** Retry only deferred edits when the caret leaves a token, without rewriting on blur. */
  selectionChanged(): void {
    if (!this.alive || this.applying) return;
    const document = this.host.state.doc,
      ownership = ritualSourceIdentityRevision(this.host.state);
    if (
      this.inFlight?.document === document &&
      this.inFlight.ownership === ownership
    )
      return;
    if (
      !this.materializeAfterEdit &&
      this.lastChecked?.document === document &&
      this.lastChecked.ownership === ownership
    )
      return;
    this.cancel();
    this.schedule(this.materializeAfterEdit && this.host.hasFocus);
  }

  /** DOM handlers run before CM may clear its flags; the delayed check sees the final state. */
  compositionChanged(active: boolean): void {
    if (!this.alive) return;
    this.composing = active;
    this.cancel();
    if (!active && this.client && this.options.current())
      this.delayed(this.materializeAfterEdit && this.host.hasFocus);
  }

  /** Call after focus/composition updates to recover when an engine omitted compositionend. */
  reconcileComposition(): void {
    if (this.composing && !this.host.composing && !this.host.compositionStarted)
      this.compositionChanged(false);
  }

  /** Save uses the checked JSON model; source-only transport would lose deferred identities. */
  async flush(): Promise<RitualSourceV2Flush> {
    if (this.projectionHold) return { kind: "busy", reason: "inactive" };
    this.cancel();
    this.materializeAfterEdit = false;
    return this.validate(false);
  }

  /** Suspend automatic projections before any handoff await, while actual input
   * capture remains generation-owned. A check returns worker identities as data;
   * it never seeds the leaving editor or publishes a validated capture.
   */
  holdProjection(): RitualSourceV2ProjectionHold | null {
    return this.acquireProjection(false);
  }

  /** Check a staged read-only source as data without seeding IDs, publishing a
   * validated Save value or enabling input. The caller separately proves its
   * physical destination and expected semantic model. Checker status/errors
   * still reach the supplied callbacks; a pending owner must keep them local.
   * Ordinary flush/handoff remain editable-only. Release before promotion;
   * releasing this hold never changes editability.
   */
  holdReadonlyProjection(): RitualSourceV2ProjectionHold | null {
    if (!this.host.state.readOnly) return null;
    return this.acquireProjection(true);
  }

  private acquireProjection(
    readOnly: boolean,
  ): RitualSourceV2ProjectionHold | null {
    if (!this.alive || !this.options.current() || this.projectionHold)
      return null;
    const token = Object.freeze({ readOnly });
    this.projectionHold = token;
    this.cancel();
    this.materializeAfterEdit = false;
    let check = 0;
    return Object.freeze({
      check: async (): Promise<RitualSourceV2HandoffCheck> => {
        const attempt = ++check;
        const result = await this.validate(false, token);
        if (!this.alive || !this.options.current())
          return { kind: "busy", reason: "inactive" };
        if (
          attempt !== check ||
          this.projectionHold !== token ||
          (result.kind === "prepared" &&
            !this.matches(result.value.observed, token))
        )
          return { kind: "busy", reason: "superseded" };
        return result;
      },
      release: () => {
        if (this.projectionHold !== token) return;
        ++check;
        this.projectionHold = null;
        this.refresh();
      },
    });
  }

  /** Terminate this generation's worker and ignore every outstanding result. */
  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    this.projectionHold = null;
    clearTimeout(this.timer);
    this.client?.dispose();
    this.client = null;
  }

  private blocked(
    hold?: ProjectionToken,
  ): Exclude<RitualSourceV2Flush, { kind: "valid" }> | null {
    if (!this.alive || !this.options.current())
      return { kind: "busy", reason: "inactive" };
    if (hold !== undefined && this.projectionHold !== hold)
      return { kind: "busy", reason: "superseded" };
    if (hold === undefined && this.projectionHold)
      return { kind: "busy", reason: "inactive" };
    if (this.composing || this.host.composing || this.host.compositionStarted)
      return { kind: "busy", reason: "composition" };
    if (hold?.readOnly) {
      if (!this.host.state.readOnly)
        return { kind: "busy", reason: "superseded" };
    } else if (this.host.state.readOnly)
      return { kind: "busy", reason: "read-only" };
    return null;
  }

  private emit(status: Status) {
    if (!this.alive || !this.options.current() || this.status === status)
      return;
    this.status = status;
    this.options.onStatus(status);
  }

  private matches(snapshot: Snapshot, hold?: ProjectionToken) {
    return (
      this.blocked(hold) === null &&
      this.host.state.doc === snapshot.document &&
      ritualSourceIdentityRevision(this.host.state) === snapshot.ownership
    );
  }

  private cancel() {
    clearTimeout(this.timer);
    this.client?.invalidate();
    this.inFlight = null;
  }

  private delayed(writeIds: boolean) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.validate(writeIds).catch((error) =>
        this.options.onError(error),
      );
    }, 200);
  }

  private schedule(writeIds: boolean) {
    if (!this.alive || !this.options.current()) return;
    if (!this.client) {
      this.emit("unavailable");
      return;
    }
    if (this.blocked()) return;
    this.emit("checking");
    this.delayed(writeIds);
  }

  private validate(writeIds: boolean): Promise<RitualSourceV2Flush>;
  private validate(
    writeIds: false,
    hold: ProjectionToken,
  ): Promise<RitualSourceV2HandoffCheck>;
  private async validate(
    writeIds: boolean,
    hold?: ProjectionToken,
  ): Promise<RitualSourceV2Flush | RitualSourceV2HandoffCheck> {
    const blocked = this.blocked(hold);
    if (blocked) return blocked;
    const client = this.client;
    if (!client) {
      this.emit("unavailable");
      return { kind: "unavailable" };
    }
    const snapshot = captureRitualSourceIdentitySnapshot(this.host.state);
    if (!isBoundedRitualSourceV2(snapshot.sourceBuffer)) {
      this.emit("invalid");
      return { kind: "invalid" };
    }
    let result: Awaited<ReturnType<Client["request"]>>;
    this.inFlight = snapshot;
    try {
      result = await client.request(
        snapshot.sourceBuffer,
        snapshot.sourceIdentities,
      );
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "name" in error &&
        error.name === "AbortError"
      )
        return { kind: "busy", reason: "superseded" };
      if (error instanceof TypeError) {
        this.emit("invalid");
        return { kind: "invalid" };
      }
      client.dispose();
      if (this.client === client) this.client = null;
      this.emit("unavailable");
      return { kind: "unavailable" };
    } finally {
      if (this.inFlight === snapshot) this.inFlight = null;
    }
    if (!this.matches(snapshot, hold))
      return { kind: "busy", reason: "superseded" };
    if (!result.ok) {
      this.emit("invalid");
      return { kind: "invalid" };
    }
    let document: RitualSemanticDocumentV2 | null = null;
    try {
      document = this.options.adopt(result.projection.documentJson);
    } catch {}
    if (!this.matches(snapshot, hold))
      return { kind: "busy", reason: "superseded" };
    if (!document) {
      client.dispose();
      if (this.client === client) this.client = null;
      this.emit("unavailable");
      this.options.onError(new Error("Ritual source worker model mismatch"));
      return { kind: "unavailable" };
    }
    if (hold !== undefined) {
      const baseIdentities = readRitualSourceIdentities(
        result.projection.baseIdentities,
        snapshot.sourceBuffer.length,
      );
      if (!baseIdentities) {
        client.dispose();
        if (this.client === client) this.client = null;
        this.emit("unavailable");
        this.options.onError(
          new Error("Ritual source worker identity mismatch"),
        );
        return { kind: "unavailable" };
      }
      return {
        kind: "prepared",
        value: Object.freeze({
          observed: snapshot,
          document,
          projection: Object.freeze({
            sourceBuffer: snapshot.sourceBuffer,
            sourceIdentities: baseIdentities,
          }),
        }),
      };
    }
    this.applying = true;
    let applied: boolean;
    try {
      applied = applyRitualSourceV2Projection(
        this.host,
        result.projection,
        snapshot,
        () => this.blocked() === null,
        writeIds && this.host.hasFocus,
      );
    } finally {
      this.applying = false;
    }
    if (!applied || this.blocked()) {
      // A host filter or callback changed the projection. Revalidate passively,
      // rather than retrying the same filtered insertion forever.
      this.schedule(false);
      return { kind: "busy", reason: "superseded" };
    }
    const adopted = captureRitualSourceIdentitySnapshot(this.host.state);
    this.materializeAfterEdit =
      this.materializeAfterEdit &&
      result.projection.changes.length > 0 &&
      adopted.sourceBuffer !== result.projection.source;
    this.host.dispatch({
      effects: seedRitualSourceV2FoldRanges(
        adopted.sourceBuffer,
        adopted.sourceBuffer === result.projection.source
          ? result.ranges
          : result.baseRanges,
      ),
    });
    if (!this.matches(adopted)) return { kind: "busy", reason: "superseded" };
    const checked = Object.freeze({
      snapshot: adopted,
      document,
    });
    // New hints must reach durable recovery even when no document text changed.
    this.options.onSnapshot(adopted, false);
    if (!this.matches(adopted)) return { kind: "busy", reason: "superseded" };
    this.options.onValidated(checked);
    if (!this.matches(adopted)) return { kind: "busy", reason: "superseded" };
    this.lastChecked = adopted;
    this.emit("valid");
    return { kind: "valid", value: checked };
  }
}
