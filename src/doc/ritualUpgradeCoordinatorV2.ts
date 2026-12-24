import { isUuidV7 } from "../lib/ids";
import { confirmedUpgradeAdmitsV2 } from "./confirmedUpgradeAdmitsV2";
import { ritualEditorWriterNameV2 } from "./ritualEditorWriterNameV2";
import type { RitualSourceHostWriterV2 } from "./ritualSourceHostV2Contract";
import { usableRitualTitleV2 } from "./ritualTitleV2";
import {
  prepareRitualUpgradeOperationV2,
  type RitualUpgradeOperationV2,
  readRitualUpgradeOperationV2,
} from "./ritualUpgradeOperationV2";
import type { createRitualUpgradeOperationV2Store } from "./ritualUpgradeOperationV2Store";
import { parseRitualSemanticV2Json } from "./semanticV2";
import { parseSqlRitualWriteResult } from "./sqlEditorContract";
import {
  type AcceptedSqlSemanticSourceV2,
  captureSqlSemanticSourceV2,
  type SqlSemanticSourceRequestV2,
  type SqlSemanticSourceV2,
} from "./sqlSemanticSourceV2Contract";
import type { SqlRitualWriteResult } from "./sqlWriteContract";

/** Raw local work stays separate from the saved-source upgrade and is never deleted. */
export interface RitualUpgradeLocalRecoveryV2 {
  readonly v1Draft: unknown;
  readonly v1Publication: unknown;
  readonly v2Draft: unknown;
  readonly v2Publication: unknown;
}
type OperationStore = Pick<
  ReturnType<typeof createRitualUpgradeOperationV2Store>,
  "loadRaw" | "insertIfAbsent" | "markConfirmedExact" | "discardExact"
>;
/** Client-owned capabilities. No HTTP belongs in the local writer queue. */
export interface RitualUpgradeCoordinatorPortsV2 {
  /** Construct this store and locals namespace from the same factory/config. */
  readonly store: OperationStore;
  readonly locals: {
    /** The actual ordinary V2 draft store namespace, never the upgrade DB name. */
    readonly namespace: string;
    inspect(
      ownerId: string,
      ritualId: string,
    ): Promise<RitualUpgradeLocalRecoveryV2>;
  };
  createWriter(name: string): RitualSourceHostWriterV2;
  source(
    request: SqlSemanticSourceRequestV2,
    signal: AbortSignal,
  ): Promise<AcceptedSqlSemanticSourceV2 | null>;
  save(
    request: RitualUpgradeOperationV2["request"],
    signal: AbortSignal,
  ): Promise<unknown>;
  /** Canonical unique UUID7 nonces and operation IDs. */
  id(): string;
  now(): number;
}
export interface RitualUpgradeCoordinatorOptionsV2 {
  /** Current VERIFIED account/source-edit authority/load, not merely a mounted element. The
   * owning wrapper must subscribe to account/permission changes and dispose. */
  current(): boolean;
  changed(): void;
  readonly timeoutMs?: number;
}
/** Distinguish a stale review/ownership change from unsupported local data. */
export type RitualUpgradeLegacyAcknowledgementV2 =
  | "acknowledged"
  | "changed"
  | "noncomparable"
  | "unavailable";
export type RitualUpgradeCoordinatorPhaseV2 =
  | "new"
  | "loading"
  | "review"
  | "legacy-review"
  | "pending"
  | "confirmed"
  | "saved"
  | "recovery"
  | "saving"
  | "unavailable"
  | "read-only"
  | "access-changed"
  | "handoff"
  | "disposed";
export type RitualUpgradeCoordinatorIssueV2 =
  | "ownership"
  | "local"
  | "source"
  | "changed"
  | "legacy"
  | "destination"
  | "format"
  | "title"
  | "access"
  | null;
/** Candidate values the user explicitly reviewed; identity and operation metadata
 * are supplied by this owner only after fresh source and local preflight. */
export interface RitualUpgradeReviewedCandidateV2 {
  readonly baseRevisionId: string;
  readonly baseVersion: number;
  readonly originalSource: string;
  readonly candidateSource: string;
  /** Explicit user choice, required only when Source2 cannot supply a usable title. */
  readonly replacementTitle?: string;
}

function captureReviewedCandidate(
  value: RitualUpgradeReviewedCandidateV2,
): Readonly<RitualUpgradeReviewedCandidateV2> | null {
  try {
    if (!value || typeof value !== "object") return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const required = [
      "baseRevisionId",
      "baseVersion",
      "originalSource",
      "candidateSource",
    ];
    const keys = Reflect.ownKeys(value);
    if (
      !required.every((key) => Object.hasOwn(value, key)) ||
      keys.some(
        (key) =>
          typeof key !== "string" ||
          ![...required, "replacementTitle"].includes(key),
      ) ||
      keys.some((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
        return !descriptor.enumerable || !Object.hasOwn(descriptor, "value");
      })
    )
      return null;
    return Object.freeze({ ...value });
  } catch {
    return null;
  }
}
export interface RitualUpgradeCoordinatorViewV2 {
  readonly phase: RitualUpgradeCoordinatorPhaseV2;
  readonly issue: RitualUpgradeCoordinatorIssueV2;
  readonly source: Readonly<SqlSemanticSourceV2> | null;
  readonly operation: RitualUpgradeOperationV2 | null;
  readonly lastSave: SqlRitualWriteResult | null;
  readonly unsupported: boolean;
  readonly busy: boolean;
  readonly canBegin: boolean;
  readonly canRetry: boolean;
}
const canonical = (id: unknown): id is string =>
  isUuidV7(id) && id === id.toLowerCase();
/** Unsupported/cyclic legacy values deliberately require fresh review. Plain
 * data keys and undefined values remain distinct; lossy JSON is never compared. */
function legacyStamp(local: RitualUpgradeLocalRecoveryV2): string | null {
  const seen = new Set<object>();
  let remaining = 100_000;
  function encode(value: unknown): unknown {
    if (--remaining < 0) throw Error("Legacy comparison budget");
    if (value === undefined) return ["undefined"];
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean"
    )
      return [typeof value, value];
    if (typeof value === "number" && Number.isFinite(value))
      return ["number", Object.is(value, -0) ? "-0" : value];
    if (typeof value !== "object" || value === null || seen.has(value))
      throw Error("Non-comparable legacy work");
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        if (Object.keys(value).length !== value.length)
          throw Error("Sparse array");
        return ["array", value.map(encode)];
      }
      if (Object.getPrototypeOf(value) !== Object.prototype)
        throw Error("Non-comparable legacy work");
      return [
        "object",
        Object.keys(value)
          .sort()
          .map((key) => [key, encode((value as Record<string, unknown>)[key])]),
      ];
    } finally {
      seen.delete(value);
    }
  }
  try {
    return JSON.stringify(encode([local.v1Draft, local.v1Publication]));
  } catch {
    return null;
  }
}

/** Save-first local owner. Expected IDs/local records confer no permission.
 * Construction has no I/O; start in a committed authorized lifecycle. Every
 * unknown/negative Save outcome keeps its durable exact request. Closing drains
 * accepted local jobs, aborts network waits and never cancels a server commit.
 * Startup ownership failures are terminal: remount to acquire again.
 */
export class RitualUpgradeCoordinatorV2 {
  private readonly ownerId: string;
  private readonly ritualId: string;
  private readonly writerName: string;
  private readonly timeoutMs: number;
  private alive = true;
  private started = false;
  private blocked = false;
  private handedOff = false;
  private busy = false;
  private phase: RitualUpgradeCoordinatorPhaseV2 = "new";
  private issue: RitualUpgradeCoordinatorIssueV2 = null;
  private writer: RitualSourceHostWriterV2 | null = null;
  private network: AbortController | null = null;
  private closing: Promise<void> | null = null;
  private raw: unknown = undefined;
  private operation: RitualUpgradeOperationV2 | null = null;
  private delivery: AcceptedSqlSemanticSourceV2 | null = null;
  private local: RitualUpgradeLocalRecoveryV2 | null = null;
  private legacyReviewed: string | null = null;
  private lastSave: SqlRitualWriteResult | null = null;
  private releasing: Promise<void> | null = null;

  constructor(
    scope: { readonly ownerId: string; readonly ritualId: string },
    private readonly ports: RitualUpgradeCoordinatorPortsV2,
    private readonly options: RitualUpgradeCoordinatorOptionsV2,
  ) {
    if (
      !canonical(scope.ownerId) ||
      !canonical(scope.ritualId) ||
      typeof ports.locals.namespace !== "string" ||
      !ports.locals.namespace ||
      ports.locals.namespace.includes("\0")
    )
      throw new TypeError("Invalid upgrade owner scope");
    this.ownerId = scope.ownerId;
    this.ritualId = scope.ritualId;
    this.writerName = ritualEditorWriterNameV2(
      ports.locals.namespace,
      this.ownerId,
      this.ritualId,
    );
    this.timeoutMs = options.timeoutMs ?? 30_000;
    if (
      !Number.isSafeInteger(this.timeoutMs) ||
      this.timeoutMs <= 0 ||
      this.timeoutMs > 2_147_483_647
    )
      throw new TypeError("Invalid upgrade deadline");
  }
  private current() {
    return this.alive && this.options.current();
  }
  private readable() {
    return this.current() && !this.blocked;
  }
  private writable() {
    return this.readable() && !this.handedOff && !!this.writer?.active;
  }
  get view(): RitualUpgradeCoordinatorViewV2 {
    const readable = this.readable();
    return Object.freeze({
      phase: this.current() ? this.phase : "disposed",
      issue: readable ? this.issue : null,
      lastSave: readable ? this.lastSave : null,
      source: readable ? (this.delivery?.source ?? null) : null,
      operation: readable ? this.operation : null,
      unsupported: readable && this.raw !== undefined && !this.operation,
      busy: this.busy,
      canBegin:
        this.writable() &&
        !this.busy &&
        this.phase === "review" &&
        this.raw === undefined &&
        this.delivery?.source?.sourceFormatVersion === "1",
      canRetry:
        this.writable() && !this.busy && this.operation?.state === "pending",
    });
  }
  /** Raw exports need a compatible serializer; never claim lossy JSON is complete. */
  recovery(): {
    upgrade: unknown;
    local: RitualUpgradeLocalRecoveryV2 | null;
  } | null {
    return this.readable()
      ? structuredClone({ upgrade: this.raw, local: this.local })
      : null;
  }
  private notify() {
    if (this.current())
      try {
        this.options.changed();
      } catch {
        /* UI delivery cannot unwind persistence. */
      }
  }
  private state(
    phase: RitualUpgradeCoordinatorPhaseV2,
    issue: RitualUpgradeCoordinatorIssueV2 = null,
  ) {
    this.phase = phase;
    this.issue = issue;
  }
  private fail() {
    if (!this.readable()) return;
    if (!this.handedOff && this.writer && !this.writer.active)
      this.state("read-only", "ownership");
    else this.state("recovery", "local");
  }
  private releaseWriter(): Promise<void> {
    return (this.releasing ??= this.writer?.dispose() ?? Promise.resolve());
  }
  private captureRaw(raw: unknown) {
    this.raw = structuredClone(raw);
    this.operation = readRitualUpgradeOperationV2(
      this.raw,
      this.ownerId,
      this.ritualId,
    );
  }
  private route() {
    if (this.raw !== undefined)
      this.state(
        this.operation?.state === "pending"
          ? "pending"
          : this.operation?.state === "confirmed"
            ? "confirmed"
            : "recovery",
      );
    else if (!this.delivery?.source) this.state("unavailable", "source");
    else if (this.delivery.source.sourceFormatVersion === "1")
      this.state(
        "review",
        usableRitualTitleV2(this.delivery.source.title) ? null : "title",
      );
    else if (!usableRitualTitleV2(this.delivery.source.title))
      this.state("recovery", "title");
    else this.state("saved");
  }
  private async localJob<T>(work: () => Promise<T>): Promise<T> {
    const writer = this.writer;
    if (!this.writable() || !writer) throw new Error("Inactive upgrade owner");
    return writer.run(async () => {
      if (!this.writable()) throw new Error("Inactive upgrade owner");
      return work();
    });
  }
  private async readSlot() {
    const raw = await this.ports.store.loadRaw(this.ownerId, this.ritualId);
    if (this.writable()) this.captureRaw(raw);
  }
  private async inspectLocal() {
    try {
      const local = structuredClone(
        await this.ports.locals.inspect(this.ownerId, this.ritualId),
      );
      if (this.writable()) this.local = local;
    } catch {
      // Independent legacy recovery must not block an already retained operation.
      if (this.writable()) this.local = null;
    }
  }
  private async request<T>(
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> {
    const controller = new AbortController();
    this.network = controller;
    const deadline = new Promise<undefined>((resolve) =>
      controller.signal.addEventListener("abort", () => resolve(undefined), {
        once: true,
      }),
    );
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const value = await Promise.race([
        Promise.resolve()
          .then(() =>
            this.readable() && !controller.signal.aborted
              ? work(controller.signal)
              : undefined,
          )
          .catch(() => undefined),
        deadline,
      ]);
      return !controller.signal.aborted && this.readable() ? value : undefined;
    } finally {
      clearTimeout(timer);
      if (this.network === controller) this.network = null;
    }
  }
  private async freshSource(): Promise<AcceptedSqlSemanticSourceV2 | null> {
    if (!this.writable()) return null;
    const request = {
      version: 2 as const,
      requestId: this.ports.id(),
      expectedActorId: this.ownerId,
      ritualId: this.ritualId,
    };
    if (!canonical(request.requestId))
      throw new TypeError("Invalid source request ID");
    const reply = await this.request((signal) =>
      this.ports.source(request, signal),
    );
    if (!this.writable()) return null;
    const permission = reply?.permission;
    if (
      !permission ||
      permission.version !== 1 ||
      permission.requestId !== request.requestId ||
      permission.ownerId !== this.ownerId ||
      permission.ritualId !== this.ritualId
    )
      return null;
    if (
      permission.kind === "granted" &&
      (permission.grant.ownerId !== this.ownerId ||
        permission.grant.ritualId !== this.ritualId)
    )
      return null;
    if (
      permission.kind === "denied" ||
      permission.kind === "authentication-required" ||
      (permission.kind === "granted" && !permission.grant.sourceEdit)
    ) {
      this.blocked = true;
      this.delivery = null;
      this.state("access-changed", "access");
      await this.releaseWriter();
      return null;
    }
    if (
      permission.kind !== "granted" ||
      !permission.editor ||
      permission.grant.ownerId !== this.ownerId ||
      permission.grant.ritualId !== this.ritualId
    )
      return null;
    const source = captureSqlSemanticSourceV2(reply!.source);
    if (
      !source ||
      source.revisionId !== permission.editor.currentRevisionId ||
      source.parentVersion !== permission.editor.parentVersion
    )
      return null;
    return { permission: structuredClone(permission), source };
  }
  async start(): Promise<void> {
    if (this.started || !this.current()) return;
    this.started = true;
    this.busy = true;
    this.state("loading");
    try {
      const writer = this.ports.createWriter(this.writerName);
      this.writer = writer;
      void writer.ended.then((ending) => {
        if (this.readable() && !this.handedOff && ending === "lost") {
          this.network?.abort();
          this.state("read-only", "ownership");
          this.notify();
        }
      });
      this.notify();
      if ((await writer.ready) !== "writer" || !this.writable()) {
        if (this.current()) this.state("read-only", "ownership");
        return;
      }
      await this.localJob(async () => {
        await this.readSlot();
        if (this.writable()) await this.inspectLocal();
      });
      if (!this.writable()) return;
      if (this.raw === undefined) this.delivery = await this.freshSource();
      if (this.writable()) this.route();
    } catch {
      this.fail();
    } finally {
      this.busy = false;
      this.notify();
    }
  }
  async refresh(): Promise<void> {
    if (!this.writable() || this.busy) return;
    this.legacyReviewed = null;
    this.busy = true;
    this.notify();
    try {
      await this.localJob(async () => {
        await this.readSlot();
        if (this.writable()) await this.inspectLocal();
      });
      if (!this.writable()) return;
      this.delivery = await this.freshSource();
      if (this.writable()) this.route();
    } catch {
      this.fail();
    } finally {
      this.busy = false;
      this.notify();
    }
  }
  /** Explicit consent concerns excluding and KEEPING all legacy work. No V1 delete. */
  acknowledgeLegacy(
    expected: RitualUpgradeLocalRecoveryV2,
  ): RitualUpgradeLegacyAcknowledgementV2 {
    if (!this.writable() || this.busy) return "unavailable";
    if (this.phase !== "legacy-review") return "changed";
    const stamp = this.local ? legacyStamp(this.local) : null;
    if (stamp === null) return "noncomparable";
    if (legacyStamp(expected) !== stamp) return "changed";
    this.legacyReviewed = stamp;
    this.route();
    this.notify();
    return "acknowledged";
  }
  async begin(review: RitualUpgradeReviewedCandidateV2): Promise<void> {
    if (!this.view.canBegin) return;
    const captured = captureReviewedCandidate(review);
    const reviewedSource = this.delivery!.source!;
    if (
      !captured ||
      captured.baseRevisionId !== reviewedSource.revisionId ||
      captured.baseVersion !== reviewedSource.parentVersion ||
      captured.originalSource !== reviewedSource.source
    ) {
      this.state("recovery", "changed");
      this.notify();
      return;
    }
    const hasReplacement = Object.hasOwn(captured, "replacementTitle");
    if (hasReplacement && reviewedSource.title !== null) {
      this.state("recovery", "changed");
      this.notify();
      return;
    }
    if (
      reviewedSource.title === null &&
      (!hasReplacement || !usableRitualTitleV2(captured.replacementTitle))
    ) {
      this.state("review", "title");
      this.notify();
      return;
    }
    const legacyReviewed = this.legacyReviewed;
    this.legacyReviewed = null;
    this.busy = true;
    this.notify();
    try {
      const fresh = await this.freshSource();
      if (!this.writable()) return;
      if (!fresh?.source) {
        this.delivery = null;
        this.state("unavailable", "source");
        return;
      }
      this.delivery = fresh;
      if (
        fresh.source.sourceFormatVersion !== "1" ||
        fresh.source.revisionId !== reviewedSource.revisionId ||
        fresh.source.parentVersion !== reviewedSource.parentVersion ||
        fresh.source.source !== reviewedSource.source ||
        fresh.source.title !== reviewedSource.title
      ) {
        this.state("recovery", "changed");
        return;
      }
      const committed = await this.localJob(async () => {
        await this.readSlot();
        if (this.raw !== undefined) return false;
        const local = structuredClone(
          await this.ports.locals.inspect(this.ownerId, this.ritualId),
        );
        if (!this.writable()) return false;
        this.local = local;
        if (
          this.local.v2Draft !== undefined ||
          this.local.v2Publication !== undefined
        ) {
          this.state("recovery", "destination");
          return false;
        }
        if (
          (legacyReviewed === null ||
            legacyReviewed !== legacyStamp(this.local)) &&
          (this.local.v1Draft !== undefined ||
            this.local.v1Publication !== undefined)
        ) {
          this.state("legacy-review", "legacy");
          return false;
        }
        const input = {
          ownerId: this.ownerId,
          ritualId: this.ritualId,
          baseRevisionId: captured.baseRevisionId,
          baseVersion: captured.baseVersion,
          originalSource: captured.originalSource,
          candidateSource: captured.candidateSource,
          ...(hasReplacement
            ? { replacementTitle: captured.replacementTitle! }
            : {}),
          operationId: this.ports.id(),
          createdAt: this.ports.now(),
        };
        if (!prepareRitualUpgradeOperationV2(input)) {
          this.state("recovery", "changed");
          return false;
        }
        const pending = await this.ports.store.insertIfAbsent(input);
        if (!this.writable()) return false;
        if (!pending) {
          await this.readSlot();
          this.route();
          return false;
        }
        this.captureRaw(pending);
        return true;
      });
      if (!this.writable()) return;
      if (committed) await this.sendPending();
      else if (this.raw !== undefined) this.route();
    } catch {
      this.fail();
    } finally {
      this.busy = false;
      this.notify();
    }
  }
  private async sendPending() {
    const pending = this.operation;
    if (!this.writable() || pending?.state !== "pending") return;
    this.lastSave = null;
    this.state("saving");
    this.notify();
    const result = await this.request((signal) =>
      this.ports.save(pending.request, signal),
    );
    if (!this.writable()) return;
    this.lastSave = parseSqlRitualWriteResult(pending.request, result);
    await this.localJob(async () => {
      await this.ports.store.markConfirmedExact(pending, result);
      if (this.writable()) await this.readSlot();
    });
    if (this.writable()) this.route();
  }
  async retry(): Promise<void> {
    if (!this.writable() || this.busy) return;
    this.busy = true;
    this.notify();
    try {
      await this.localJob(() => this.readSlot());
      if (this.writable() && this.operation?.state === "pending")
        await this.sendPending();
      else if (this.writable()) this.route();
    } catch {
      this.fail();
    } finally {
      this.busy = false;
      this.notify();
    }
  }
  /** User action after recovery exports; this never cancels a server operation. */
  async forget(expected: RitualUpgradeOperationV2): Promise<boolean> {
    if (!this.writable() || this.busy || !this.operation) return false;
    if (!readRitualUpgradeOperationV2(expected, this.ownerId, this.ritualId))
      return false;
    this.legacyReviewed = null;
    this.busy = true;
    this.notify();
    let removed = false;
    try {
      removed = await this.localJob(() =>
        this.ports.store.discardExact(expected),
      );
      if (!this.writable()) return removed;
      await this.localJob(() => this.readSlot());
      this.delivery = await this.freshSource();
      if (this.writable()) this.route();
      return removed;
    } catch {
      this.fail();
      return removed;
    } finally {
      this.busy = false;
      this.notify();
    }
  }
  /** Fetch the actual saved source and release this writer before mounting the
   * ordinary host. That host's mandatory admission guard owns all cleanup. */
  async handoff(): Promise<AcceptedSqlSemanticSourceV2 | null> {
    if (
      !this.writable() ||
      this.busy ||
      (this.raw !== undefined && this.operation?.state !== "confirmed")
    )
      return null;
    this.busy = true;
    this.notify();
    try {
      const fresh = await this.freshSource();
      if (!this.writable()) return null;
      this.delivery = fresh;
      if (!fresh?.source) {
        this.delivery = null;
        this.state("unavailable", "source");
        return null;
      }
      if (!usableRitualTitleV2(fresh.source.title)) {
        this.state("recovery", "title");
        return null;
      }
      if (
        fresh.source.sourceFormatVersion !== "2" ||
        !parseRitualSemanticV2Json(fresh.source.source)
      ) {
        this.state("recovery", "format");
        return null;
      }
      await this.localJob(() => this.readSlot());
      if (!this.writable()) return null;
      if (this.raw !== undefined && this.operation?.state !== "confirmed") {
        this.route();
        return null;
      }
      if (
        this.operation?.state === "confirmed" &&
        !confirmedUpgradeAdmitsV2(this.operation, fresh.source)
      ) {
        this.state("recovery", "changed");
        return null;
      }
      this.handedOff = true;
      this.state("handoff");
      await this.releaseWriter();
      this.writer = null;
      return this.readable() ? structuredClone(fresh) : null;
    } catch {
      this.fail();
      return null;
    } finally {
      this.busy = false;
      this.notify();
    }
  }
  dispose(): Promise<void> {
    if (this.closing) return this.closing;
    this.alive = false;
    this.network?.abort();
    this.state("disposed");
    this.delivery = null;
    this.raw = undefined;
    this.operation = null;
    this.local = null;
    this.legacyReviewed = null;
    this.lastSave = null;
    return (this.closing = this.releaseWriter());
  }
}
