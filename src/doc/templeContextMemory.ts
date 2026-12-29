import { createUuidV7 } from "../lib/ids";
import type { OfflineAccount } from "../offline/lease";
import {
  parseTempleContextRequest,
  type TempleContextRequest,
} from "../offline/templeContextContract";
import {
  type AcceptedTempleContextResponse,
  isAcceptedTempleContextResponse,
} from "../offline/templeContextTransport";
import type { TempleDefaultRole } from "../temples/participantDefaults";
import { isParticipantSettingsId } from "../temples/participantSettings";
import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "./ritualParticipantBindings";

/** Original verified bundle identity and required roles only: no ritual JSON, title, assets or picker names. */
export interface TempleContextReadingBinding extends OfflineAccount {
  readonly ritualId: string;
  readonly bundleId: string;
  readonly manifestSha256: string;
  readonly contentSha256: string;
  readonly schema: RitualParticipantBindingSchema;
}
export type TempleContextStatus =
  | "fresh"
  | "active"
  | "withdrawn"
  | "expired"
  | "denied"
  | "detached"
  | "clock-rollback";
/** A private copy remains bounded by its original request-start deadline, even while a newer candidate is offered. */
interface ContextCopy {
  readonly templeId: string;
  readonly identity: string;
  readonly withdrawalIdentity: string;
  readonly sha256: string;
  readonly roles: readonly TempleDefaultRole[];
  readonly deadlineMs: number;
}
export interface PendingTempleContext {
  readonly request: TempleContextRequest;
  readonly schema: RitualParticipantBindingSchema;
  readonly epoch: string;
  readonly startedAtMs: number;
  readonly abort: AbortController;
}
/** Safe only in a fresh protected content commit; closed memory returns no copied forms. */
export interface TempleContextView {
  readonly enabled: boolean;
  readonly status: TempleContextStatus;
  readonly baselineKey: string;
  readonly templeId: string | null;
  readonly roles: readonly TempleDefaultRole[] | null;
  readonly hasCandidate: boolean;
  readonly checking: boolean;
  readonly nextDeadlineMs: number | null;
}
export interface TempleContextChange {
  readonly baselineChanged: boolean;
  readonly refreshContent: boolean;
  readonly choices?:
    | readonly {
        readonly templeId: string;
        readonly name: string;
      }[]
    | null;
}
const instant = (value: number) =>
  Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
const identity = (binding: TempleContextReadingBinding) =>
  JSON.stringify([
    binding.ownerId,
    binding.epoch,
    binding.ritualId,
    binding.bundleId,
    binding.manifestSha256,
    binding.contentSha256,
    serializeRitualParticipantBindingSchema(binding.schema),
  ]);
const unchanged = (): TempleContextChange => ({
  baselineChanged: false,
  refreshContent: false,
});
const copyFrom = (
  reply: Extract<AcceptedTempleContextResponse, { kind: "available" }>,
  startedAtMs: number,
): ContextCopy =>
  Object.freeze({
    templeId: reply.templeId,
    identity: reply.authorization.contextIdentity,
    withdrawalIdentity: reply.authorization.withdrawalIdentity,
    sha256: reply.authorization.contextSha256,
    roles: reply.projection.roles,
    deadlineMs:
      startedAtMs +
      (reply.authorization.expiresAtMs - reply.authorization.respondedAtMs),
  });

/** Pure view-local policy. Fetch, timers and content authority belong to the protected reader owner. */
export class TempleContextMemory {
  private binding: TempleContextReadingBinding | null = null;
  private open = false;
  private accepted: ContextCopy | null = null;
  private candidate: ContextCopy | null = null;
  private pending: PendingTempleContext | null = null;
  private chosenTemple: string | null = null;
  private status: TempleContextStatus = "fresh";
  private lastObservedAtMs: number | null = null;
  private lastCheckCompletedAtMs: number | null = null;
  private contentChangedRequested = false;

  /** A same-artifact reopen keeps independently leased copies, and checks their clocks before any visible read. */
  bind(
    binding: TempleContextReadingBinding | null,
    now: number,
  ): TempleContextChange {
    const old = this.baselineKey();
    try {
      if (
        !binding ||
        !this.binding ||
        identity(binding) !== identity(this.binding)
      )
        this.clear();
      if (!binding)
        return {
          baselineChanged: old !== this.baselineKey(),
          refreshContent: false,
        };
      // Own metadata, retaining only the already module-owned requirements object.
      this.binding = Object.freeze({
        ownerId: binding.ownerId,
        epoch: binding.epoch,
        ritualId: binding.ritualId,
        bundleId: binding.bundleId,
        manifestSha256: binding.manifestSha256,
        contentSha256: binding.contentSha256,
        schema: binding.schema,
      });
      this.open = true;
      this.check(now);
      return {
        baselineChanged: old !== this.baselineKey(),
        refreshContent: false,
      };
    } catch {
      this.clear();
      return {
        baselineChanged: old !== this.baselineKey(),
        refreshContent: false,
      };
    }
  }
  /** Provisional hides retain no readable forms and abort any outstanding request. */
  close() {
    this.open = false;
    this.abortPending();
  }
  /** Hard account/artifact/access fences discard every private context copy and request. */
  clear() {
    this.abortPending();
    this.binding = null;
    this.open = false;
    this.accepted = null;
    this.candidate = null;
    this.chosenTemple = null;
    this.status = "fresh";
    this.lastObservedAtMs = null;
    this.lastCheckCompletedAtMs = null;
    this.contentChangedRequested = false;
  }
  private abortPending() {
    this.pending?.abort.abort();
    this.pending = null;
  }
  private baselineKey() {
    return this.accepted
      ? `${this.accepted.templeId}:${this.accepted.identity}`
      : "none";
  }
  /** Every caller observes the clock; an expired candidate never changes the accepted baseline. */
  check(now: number): TempleContextChange {
    const old = this.baselineKey();
    if (
      !instant(now) ||
      (this.lastObservedAtMs !== null && now < this.lastObservedAtMs)
    ) {
      this.abortPending();
      this.accepted = null;
      this.candidate = null;
      if (this.status !== "detached") this.status = "clock-rollback";
      this.lastObservedAtMs = instant(now) ? now : null;
    } else {
      this.lastObservedAtMs = now;
      if (this.accepted && now >= this.accepted.deadlineMs) {
        this.accepted = null;
        this.status = "expired";
      }
      if (this.candidate && now >= this.candidate.deadlineMs)
        this.candidate = null;
    }
    return {
      baselineChanged: old !== this.baselineKey(),
      refreshContent: false,
    };
  }
  /** One in-flight request; completed automatic checks are throttled, manual/online checks are not. */
  begin(now: number, force = false): PendingTempleContext | null {
    this.check(now);
    if (
      !this.open ||
      !this.binding ||
      !instant(now) ||
      this.pending ||
      (this.status === "detached" && !force) ||
      (this.contentChangedRequested && !force)
    )
      return null;
    if (
      !force &&
      this.lastCheckCompletedAtMs !== null &&
      now - this.lastCheckCompletedAtMs < 60_000
    )
      return null;
    const request = parseTempleContextRequest({
      version: 1,
      requestId: createUuidV7(),
      expectedActorId: this.binding.ownerId,
      templeId: this.chosenTemple ?? this.accepted?.templeId ?? null,
      ritualId: this.binding.ritualId,
      locale: "en",
      expectedContentSha256: this.binding.contentSha256,
    });
    if (!request) return null;
    this.pending = Object.freeze({
      request,
      schema: this.binding.schema,
      epoch: this.binding.epoch,
      startedAtMs: now,
      abort: new AbortController(),
    });
    return this.pending;
  }
  /** Match at commit time, not request time; a candidate never changes text or suspends locals by itself. */
  accept(
    requestId: string,
    reply: AcceptedTempleContextResponse | null,
    now: number,
    hasLocalWork = false,
  ): TempleContextChange {
    const old = this.baselineKey();
    const pending = this.pending;
    this.check(now);
    const change = (
      refreshContent = false,
      choices?: TempleContextChange["choices"],
    ): TempleContextChange => ({
      baselineChanged: old !== this.baselineKey(),
      refreshContent,
      ...(choices === undefined ? {} : { choices }),
    });
    if (
      !this.open ||
      !this.binding ||
      !pending ||
      this.pending !== pending ||
      pending.request.requestId !== requestId ||
      pending.epoch !== this.binding.epoch ||
      pending.abort.signal.aborted
    )
      return change();
    this.pending = null;
    this.lastCheckCompletedAtMs = now;
    if (
      !isAcceptedTempleContextResponse(reply) ||
      reply.requestId !== pending.request.requestId ||
      reply.ownerId !== this.binding.ownerId ||
      reply.ritualId !== this.binding.ritualId ||
      reply.contentSha256 !== this.binding.contentSha256 ||
      reply.locale !== "en" ||
      now < pending.startedAtMs
    )
      return change();
    if (reply.kind === "available") {
      if (
        pending.request.templeId !== null &&
        reply.templeId !== pending.request.templeId
      )
        return change();
      const copy = copyFrom(reply, pending.startedAtMs);
      if (!instant(copy.deadlineMs) || now >= copy.deadlineMs) return change();
      if (
        this.candidate &&
        this.candidate.templeId === copy.templeId &&
        this.candidate.identity === copy.identity &&
        this.candidate.sha256 !== copy.sha256
      )
        return change();
      if (this.accepted) {
        if (copy.templeId !== this.accepted.templeId) return change();
        if (copy.identity === this.accepted.identity) {
          if (copy.sha256 !== this.accepted.sha256) return change();
          this.accepted = copy;
          this.candidate = null;
          this.status = "active";
        } else if (copy.withdrawalIdentity === this.accepted.withdrawalIdentity)
          this.candidate = copy;
        else {
          this.accepted = null;
          this.candidate = copy;
          this.status = "withdrawn";
        }
      } else if (this.status === "fresh" && !this.candidate && !hasLocalWork) {
        // Even the first check can arrive after someone has started editing.
        this.accepted = copy;
        this.candidate = null;
        this.status = "active";
      } else this.candidate = copy;
      this.contentChangedRequested = false;
      this.chosenTemple = copy.templeId;
    } else {
      if (reply.templeId !== pending.request.templeId) return change();
      if (reply.kind === "denied") {
        this.accepted = null;
        this.candidate = null;
        this.chosenTemple = null;
        this.status = "denied";
      } else if (
        reply.kind === "unavailable" ||
        reply.kind === "authentication-required"
      )
        return change();
      else if (reply.kind === "temple-selection-required") {
        // Choices live only in the visible reader. A reload needs a fresh list.
        this.lastCheckCompletedAtMs = null;
        return change(false, reply.temples);
      } else if (
        reply.kind === "content-changed" &&
        !this.contentChangedRequested
      ) {
        this.contentChangedRequested = true;
        return change(true, null);
      }
    }
    return change(false, null);
  }
  /** Transport failure/abort only clears the matching busy state, never an accepted copy or another request. */
  finish(requestId: string) {
    if (this.pending?.request.requestId === requestId) this.pending = null;
  }
  /** Explicit scope choice removes old-scope values immediately; the first authorized reply may install this chosen scope. */
  choose(templeId: string, now: number): TempleContextChange {
    if (!this.open || !this.binding) return unchanged();
    if (!isParticipantSettingsId(templeId)) return unchanged();
    const old = this.baselineKey();
    this.check(now);
    this.abortPending();
    this.accepted = null;
    this.candidate = null;
    this.chosenTemple = templeId;
    this.status = "fresh";
    this.lastCheckCompletedAtMs = null;
    this.contentChangedRequested = false;
    return {
      baselineChanged: old !== this.baselineKey(),
      refreshContent: false,
    };
  }
  /** Only a still-valid candidate can replace the accepted baseline. */
  adopt(now: number): TempleContextChange {
    const old = this.baselineKey();
    this.check(now);
    if (this.open && this.candidate) {
      this.accepted = this.candidate;
      this.candidate = null;
      this.chosenTemple = this.accepted.templeId;
      this.status = "active";
    }
    return {
      baselineChanged: old !== this.baselineKey(),
      refreshContent: false,
    };
  }
  /** Document-default recovery also stops automatic context checks for this reading. */
  detach(): TempleContextChange {
    if (!this.open) return unchanged();
    const old = this.baselineKey();
    this.abortPending();
    this.accepted = null;
    this.candidate = null;
    this.chosenTemple = null;
    this.status = "detached";
    return {
      baselineChanged: old !== this.baselineKey(),
      refreshContent: false,
    };
  }
  /** Fresh immutable metadata and owned forms; closed memory exposes no copied values or candidates. */
  view(): TempleContextView {
    const deadlines = this.open
      ? [this.accepted?.deadlineMs, this.candidate?.deadlineMs].filter(
          (value): value is number => value !== undefined,
        )
      : [];
    return Object.freeze({
      enabled: this.binding !== null,
      status: this.status,
      baselineKey: this.baselineKey(),
      templeId: this.chosenTemple,
      roles: this.open ? (this.accepted?.roles ?? null) : null,
      hasCandidate: this.open && this.candidate !== null,
      checking: this.open && this.pending !== null,
      nextDeadlineMs: deadlines.length ? Math.min(...deadlines) : null,
    });
  }
}
