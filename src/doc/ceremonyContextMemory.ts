import { createUuidV7 } from "../lib/ids";
import {
  type CeremonyContextContentBinding,
  type CeremonyContextRequest,
  parseCeremonyContextRequest,
} from "../offline/ceremonyContextContract";
import {
  type AcceptedCeremonyContextResponse,
  isAcceptedCeremonyContextResponse,
} from "../offline/ceremonyContextTransport";
import type { OfflineAccount } from "../offline/lease";
import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import {
  type CeremonyPin,
  type CeremonyRole,
  parseCeremonyPin,
} from "../temples/ceremonyPayload";
import { isParticipantSettingsId } from "../temples/participantSettings";
import {
  type CeremonyContextLayer,
  ceremonyContextLayer,
} from "./ceremonyContextLayers";
import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "./ritualParticipantBindings";
import type { TempleContextChange } from "./templeContextMemory";

/** Only a protected commit of independently hash-verified original bundle bytes may bind these requirements. */
export interface CeremonyContextReadingBinding extends OfflineAccount {
  readonly ritualId: string;
  readonly bundleId: string;
  readonly manifestSha256: string;
  readonly contentSha256: string;
  readonly schema: RitualParticipantBindingSchema;
}
/** Transport inputs are owned here; a fetch consumer passes binding unchanged. */
export interface PendingCeremonyContext {
  readonly request: CeremonyContextRequest;
  readonly binding: CeremonyContextContentBinding;
  readonly epoch: string;
  readonly key: string;
  readonly startedAtMs: number;
  readonly abort: AbortController;
}
export type CeremonyContextStatus =
  | "fresh"
  | "active"
  | "candidate"
  | "expired"
  | "denied"
  | "detached"
  | "clock-rollback"
  | "auth-required"
  | "withdrawn"
  | "terminal-capacity";
/** A closed view deliberately has no pin, values, baseline, busy state or deadline. */
export type CeremonyContextView =
  | Readonly<{
      enabled: boolean;
      status: CeremonyContextStatus;
    }>
  | Readonly<{
      enabled: boolean;
      status: CeremonyContextStatus;
      selected: Readonly<{ pin: CeremonyPin; payloadSha256: string }> | null;
      baselineKey: string;
      roles: readonly CeremonyRole[] | null;
      hasCandidate: boolean;
      checking: boolean;
      nextDeadlineMs: number | null;
    }>;

/** Bounded negative metadata; saturation disables ceremony context rather than forgetting a withdrawal. */
export const CEREMONY_CONTEXT_TERMINAL_CAPACITY = 256;
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const instant = (value: number) =>
  Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
const key = (pin: CeremonyPin, sha: string) =>
  JSON.stringify([
    pin.templeId,
    pin.ceremonyId,
    pin.revision,
    pin.ritualId,
    pin.contentSha256,
    pin.locale,
    sha,
  ]);
type Binding = CeremonyContextReadingBinding & { readonly identity: string };
type Selection = {
  readonly pin: CeremonyPin;
  readonly payloadSha256: string;
  readonly key: string;
};
type Copy = {
  readonly roles: readonly CeremonyRole[];
  readonly layer: CeremonyContextLayer;
  readonly deadlineMs: number;
};
function ownBinding(value: CeremonyContextReadingBinding): Binding | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, [
      "ownerId",
      "epoch",
      "ritualId",
      "bundleId",
      "manifestSha256",
      "contentSha256",
      "schema",
    ]) ||
    !isParticipantSettingsId(row.ownerId) ||
    !isParticipantSettingsId(row.epoch) ||
    !isParticipantSettingsId(row.ritualId) ||
    !isParticipantSettingsId(row.bundleId) ||
    !hash(row.manifestSha256) ||
    !hash(row.contentSha256)
  )
    return null;
  const schema = row.schema as RitualParticipantBindingSchema;
  const requirements = serializeRitualParticipantBindingSchema(schema);
  return Object.freeze({
    ownerId: row.ownerId,
    epoch: row.epoch,
    ritualId: row.ritualId,
    bundleId: row.bundleId,
    manifestSha256: row.manifestSha256,
    contentSha256: row.contentSha256,
    schema,
    identity: JSON.stringify([
      row.ownerId,
      row.epoch,
      row.ritualId,
      row.bundleId,
      row.manifestSha256,
      row.contentSha256,
      requirements,
    ]),
  });
}

/** Pure view-local state; content provenance, protected operations, timers and rendering remain the caller's responsibility. */
export class CeremonyContextMemory {
  private binding: Binding | null = null;
  private open = false;
  private selected: Selection | null = null;
  private copy: Copy | null = null;
  private adopted = false;
  private pending: PendingCeremonyContext | null = null;
  private withdrawn = new Set<string>();
  private capacityLatched = false;
  private status: CeremonyContextStatus = "fresh";
  private lastObservedAtMs: number | null = null;
  private lastCheckCompletedAtMs: number | null = null;
  private reportedBaselineKey = "none";
  private baselineChangePending = false;

  private baselineKey() {
    return this.copy && this.adopted && this.selected
      ? this.selected.key
      : "none";
  }
  private change(): TempleContextChange {
    const current = this.baselineKey();
    const baselineChanged =
      this.baselineChangePending || this.reportedBaselineKey !== current;
    this.reportedBaselineKey = current;
    this.baselineChangePending = false;
    return { baselineChanged, refreshContent: false };
  }
  private abortPending() {
    const pending = this.pending;
    this.pending = null;
    pending?.abort.abort();
  }
  private observeTime(now: number): boolean {
    if (
      !instant(now) ||
      (this.lastObservedAtMs !== null && now < this.lastObservedAtMs)
    ) {
      this.abortPending();
      this.copy = null;
      this.adopted = false;
      this.status = "clock-rollback";
      this.lastObservedAtMs = instant(now) ? now : null;
      return false;
    }
    this.lastObservedAtMs = now;
    if (this.copy && now >= this.copy.deadlineMs) {
      this.copy = null;
      this.adopted = false;
      this.status = "expired";
    }
    return true;
  }
  private currentStatus(): CeremonyContextStatus {
    if (this.capacityLatched) return "terminal-capacity";
    if (this.selected && this.withdrawn.has(this.selected.key))
      return "withdrawn";
    return this.status;
  }
  /** A same-binding protected reopen preserves valid copies and terminal facts; a hard identity change clears them. */
  bind(
    binding: CeremonyContextReadingBinding | null,
    now: number,
  ): TempleContextChange {
    try {
      const next = binding ? ownBinding(binding) : null;
      if (!next) {
        this.clear();
        return this.change();
      }
      if (this.binding?.identity !== next.identity) this.clear();
      this.binding = next;
      this.open = true;
      this.observeTime(now);
    } catch {
      this.clear();
    }
    return this.change();
  }
  /** Explicit selection, never a latest alias. A same-key selection preserves pending work and adoption state. */
  select(
    pin: CeremonyPin,
    payloadSha256: string,
    now: number,
  ): TempleContextChange {
    if (
      !this.observeTime(now) ||
      !this.open ||
      !this.binding ||
      this.capacityLatched
    )
      return this.change();
    try {
      const owned = parseCeremonyPin(pin);
      if (
        !owned ||
        !hash(payloadSha256) ||
        owned.ritualId !== this.binding.ritualId ||
        owned.contentSha256 !== this.binding.contentSha256 ||
        owned.locale !== "en"
      )
        return this.change();
      const selected = Object.freeze({
        pin: owned,
        payloadSha256,
        key: key(owned, payloadSha256),
      });
      if (selected.key === this.selected?.key) return this.change();
      this.abortPending();
      this.selected = selected;
      this.copy = null;
      this.adopted = false;
      this.status = "fresh";
      this.lastCheckCompletedAtMs = null;
    } catch {
      /* An invalid selection never replaces current context. */
    }
    return this.change();
  }
  /** Every automatic/manual check is independently scoped; force bypasses only the completed-check throttle. */
  begin(now: number, force = false): PendingCeremonyContext | null {
    if (
      !this.observeTime(now) ||
      !this.open ||
      !this.binding ||
      !this.selected ||
      this.pending ||
      this.capacityLatched ||
      this.withdrawn.has(this.selected.key)
    )
      return null;
    if (
      !force &&
      this.lastCheckCompletedAtMs !== null &&
      now - this.lastCheckCompletedAtMs < 60_000
    )
      return null;
    const request = parseCeremonyContextRequest({
      version: 1,
      requestId: createUuidV7(),
      expectedActorId: this.binding.ownerId,
      pin: this.selected.pin,
      expectedPayloadSha256: this.selected.payloadSha256,
    });
    if (!request) return null;
    this.pending = Object.freeze({
      request,
      binding: Object.freeze({
        contentSha256: this.binding.contentSha256,
        schema: this.binding.schema,
      }),
      epoch: this.binding.epoch,
      key: this.selected.key,
      startedAtMs: now,
      abort: new AbortController(),
    });
    return this.pending;
  }
  /** Accept only the current real transport result; scope echoes alone never confer authority. */
  accept(
    requestId: string,
    reply: AcceptedCeremonyContextResponse | null,
    now: number,
  ): TempleContextChange {
    const pending = this.pending;
    if (
      !this.observeTime(now) ||
      !this.open ||
      !this.binding ||
      !this.selected ||
      !pending ||
      this.pending !== pending ||
      pending.request.requestId !== requestId ||
      pending.epoch !== this.binding.epoch ||
      pending.abort.signal.aborted ||
      pending.key !== this.selected.key ||
      this.capacityLatched
    )
      return this.change();
    this.pending = null;
    this.lastCheckCompletedAtMs = now;
    if (
      !isAcceptedCeremonyContextResponse(reply) ||
      reply.requestId !== pending.request.requestId ||
      reply.ownerId !== this.binding.ownerId ||
      key(reply.pin, reply.payloadSha256) !== pending.key ||
      now < pending.startedAtMs
    )
      return this.change();
    if (reply.kind === "available") {
      if (this.withdrawn.has(pending.key)) return this.change();
      const deadlineMs =
        pending.startedAtMs +
        (reply.authorization.expiresAtMs - reply.authorization.respondedAtMs);
      if (!instant(deadlineMs) || now >= deadlineMs) return this.change();
      if (this.copy) {
        // The same canonical payload hash preserves its already checked roles/layer.
        this.copy = Object.freeze({ ...this.copy, deadlineMs });
      } else {
        const layer = ceremonyContextLayer(reply, this.binding.schema);
        if (!layer) return this.change();
        this.copy = Object.freeze({
          roles: reply.payload.roles,
          layer,
          deadlineMs,
        });
        this.adopted = this.status === "fresh";
      }
      this.status = this.adopted ? "active" : "candidate";
    } else if (reply.kind === "withdrawn") {
      if (!this.withdrawn.has(pending.key)) {
        if (this.withdrawn.size >= CEREMONY_CONTEXT_TERMINAL_CAPACITY)
          this.capacityLatched = true;
        else this.withdrawn.add(pending.key);
      }
      this.copy = null;
      this.adopted = false;
      this.status = "withdrawn";
    } else if (
      reply.kind === "denied" ||
      reply.kind === "authentication-required"
    ) {
      this.copy = null;
      this.adopted = false;
      this.status = reply.kind === "denied" ? "denied" : "auth-required";
    }
    return this.change();
  }
  /** A matching failed/abandoned check consumes the throttle; stale cleanup never clears another request. */
  finish(requestId: string, now: number): TempleContextChange {
    if (
      this.observeTime(now) &&
      this.pending?.request.requestId === requestId
    ) {
      this.lastCheckCompletedAtMs = now;
      this.abortPending();
    }
    return this.change();
  }
  /** Explicitly restore a still-valid copy after a visible loss; negative facts always win. */
  adopt(now: number): TempleContextChange {
    if (
      this.observeTime(now) &&
      this.open &&
      this.selected &&
      this.copy &&
      !this.capacityLatched &&
      !this.withdrawn.has(this.selected.key)
    ) {
      this.adopted = true;
      this.status = "active";
    }
    return this.change();
  }
  /** Observe expiry before a render/timer so the owning participant state can suspend locals before composition. */
  check(now: number): TempleContextChange {
    this.observeTime(now);
    return this.change();
  }
  /** Document-default detachment retains negative facts and leaves content open for a later explicit selection. */
  detach(now: number): TempleContextChange {
    this.observeTime(now);
    if (this.open) {
      this.abortPending();
      this.selected = null;
      this.copy = null;
      this.adopted = false;
      this.status = "detached";
      this.lastCheckCompletedAtMs = null;
    }
    return this.change();
  }
  /** Provisional hide exposes nothing and aborts work, preserving only nonreactive independent copies. */
  close() {
    this.open = false;
    this.abortPending();
  }
  /** Hard identity/access/disposal fence; no clock is required to destroy private state. */
  clear() {
    // Preserve an unreported transition as a flag while destroying its private key.
    this.baselineChangePending ||= this.reportedBaselineKey !== "none";
    this.reportedBaselineKey = "none";
    this.open = false;
    this.binding = null;
    this.selected = null;
    this.copy = null;
    this.adopted = false;
    this.withdrawn.clear();
    this.capacityLatched = false;
    this.status = "fresh";
    this.lastObservedAtMs = null;
    this.lastCheckCompletedAtMs = null;
    this.abortPending();
  }
  /** Closed snapshots omit even selection identity; every readable snapshot checks its own clock. */
  view(now: number): CeremonyContextView {
    this.observeTime(now);
    const common = {
      enabled: this.binding !== null,
      status: this.currentStatus(),
    };
    if (!this.open) return Object.freeze(common);
    return Object.freeze({
      ...common,
      selected: this.selected
        ? Object.freeze({
            pin: this.selected.pin,
            payloadSha256: this.selected.payloadSha256,
          })
        : null,
      baselineKey: this.baselineKey(),
      roles: this.adopted ? (this.copy?.roles ?? null) : null,
      hasCandidate: this.copy !== null && !this.adopted,
      checking: this.pending !== null,
      nextDeadlineMs: this.copy?.deadlineMs ?? null,
    });
  }
  /** The sole consumer-facing values path: current content, adoption, clock and negative facts all gate it. */
  layer(now: number): CeremonyContextLayer | null {
    this.observeTime(now);
    return this.open &&
      this.adopted &&
      !this.capacityLatched &&
      this.selected &&
      !this.withdrawn.has(this.selected.key)
      ? (this.copy?.layer ?? null)
      : null;
  }
}
