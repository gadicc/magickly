import type { OfflineAccount } from "../offline/lease";
import type { OfflineLockReason } from "../offline/lifecycle";
import type { AcceptedTempleContextResponse } from "../offline/templeContextTransport";
import type { RitualParticipantBindingSchema } from "./ritualParticipantBindings";
import {
  type EnglishParticipantSettings,
  parseEnglishParticipantSettings,
} from "./ritualParticipants";
import { RITUAL_V2_LIMITS } from "./semanticV2";
import {
  type TempleContextChange,
  TempleContextMemory,
  type TempleContextView,
} from "./templeContextMemory";

/** Immutable identity of one freshly authorized private reading artifact. */
export interface ParticipantReadingPin extends OfflineAccount {
  ritualId: string;
  bundleId: string;
  manifestSha256: string;
}
export type ParticipantPreset = "he" | "she" | "they" | "custom";
/** Unfinished plain form data only; no document, fallback profile or image URLs. */
export interface ParticipantReadingDraft {
  fingerprint: string;
  draft: EnglishParticipantSettings;
  preset: ParticipantPreset;
}
const identity = (pin: ParticipantReadingPin) =>
  JSON.stringify([
    pin.ownerId,
    pin.epoch,
    pin.ritualId,
    pin.bundleId,
    pin.manifestSha256,
  ]);
const copyDraft = (
  value: ParticipantReadingDraft,
): ParticipantReadingDraft => ({
  fingerprint: value.fingerprint,
  preset: value.preset,
  // Copy only form fields, even if an internal caller supplies extra properties.
  draft: {
    title: value.draft.title,
    subject: value.draft.subject,
    object: value.draft.object,
    possessiveDeterminer: value.draft.possessiveDeterminer,
    possessivePronoun: value.draft.possessivePronoun,
    reflexive: value.draft.reflexive,
    verbAgreement: value.draft.verbAgreement,
  },
});

/** Protected view snapshot; the revision remounts local-only form state after external suspension/reapply. */
export interface ParticipantTempleContextView extends TempleContextView {
  readonly localRevision: number;
  readonly suspendedCount: number;
}

/** View-owned, nonreactive memory. Only a protected commit may adopt/open it. */
export class RitualParticipantMemory {
  private pin: ParticipantReadingPin | null = null;
  private writable = false;
  private applied = new Map<string, EnglishParticipantSettings>();
  private drafts = new Map<string, ParticipantReadingDraft>();
  private suspended = new Map<
    string,
    {
      settings: EnglishParticipantSettings;
      draftAtPause?: ParticipantReadingDraft;
    }
  >();
  private localRevision = 0;
  #templeSelectionIntent: object = Object.freeze({});
  templeIntent(): object | null {
    return this.writable && this.pin !== null
      ? this.#templeSelectionIntent
      : null;
  }
  private context = new TempleContextMemory();

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Same artifact keeps edits; account/epoch/ritual/artifact replacement resets them. */
  adopt(
    pin: ParticipantReadingPin,
    binding?: {
      readonly contentSha256: string;
      readonly schema: RitualParticipantBindingSchema;
    },
  ): string {
    if (!this.pin || identity(pin) !== identity(this.pin)) this.clear();
    this.pin = {
      ownerId: pin.ownerId,
      epoch: pin.epoch,
      ritualId: pin.ritualId,
      bundleId: pin.bundleId,
      manifestSha256: pin.manifestSha256,
    };
    this.writable = true;
    this.contextChanged(
      this.context.bind(binding ? { ...pin, ...binding } : null, this.now()),
    );
    return identity(pin);
  }
  /** Observe identity fences only, never use runtime presentation state as a grant. */
  observe(state: { account: OfflineAccount | null; cleanupPending: boolean }) {
    if (
      !state.account ||
      state.cleanupPending ||
      (this.pin &&
        (this.pin.ownerId !== state.account.ownerId ||
          this.pin.epoch !== state.account.epoch))
    ) {
      this.clear();
      return true;
    }
    return false;
  }
  /** Close writes; return whether an adopted pin still retains provisional edits. */
  hide(reason: OfflineLockReason, revalidating = false) {
    this.writable = false;
    this.context.close();
    if (
      reason !== "hidden" &&
      reason !== "resume" &&
      reason !== "change" &&
      !(reason === "account" && revalidating)
    )
      this.clear();
    return this.pin !== null;
  }
  /** Definitive unavailability, hard locks and departure discard all personal data. */
  clear() {
    this.#templeSelectionIntent = Object.freeze({});
    this.writable = false;
    this.pin = null;
    this.applied.clear();
    this.drafts.clear();
    this.suspended.clear();
    this.context.clear();
    this.localRevision = 0;
  }
  /** Owned map with no inherited role keys, suitable for the existing resolver. */
  readApplied(): Record<string, EnglishParticipantSettings> {
    return Object.assign(
      Object.create(null),
      Object.fromEntries(
        [...this.applied].map(([role, value]) => [role, { ...value }]),
      ),
    );
  }
  /** Apply already-validated forms and retire that role's unfinished input. */
  apply(role: string, settings: EnglishParticipantSettings) {
    if (!this.writable || !this.hasRoom(role)) return;
    const checked = parseEnglishParticipantSettings(settings);
    if (!checked) return;
    this.applied.set(role, checked);
    this.suspended.delete(role);
    this.drafts.delete(role);
  }
  /** Reset defaults without closing writes or replacing the current identity. */
  reset(role?: string) {
    if (!this.writable) return;
    if (role === undefined) {
      this.applied.clear();
      this.suspended.clear();
      this.drafts.clear();
    } else {
      this.applied.delete(role);
      this.suspended.delete(role);
      this.drafts.delete(role);
    }
  }
  /** Restore a draft only when its authored/current-settings fingerprint matches. */
  readDraft(role: string, fingerprint: string): ParticipantReadingDraft | null {
    const value = this.drafts.get(role);
    return value?.fingerprint === fingerprint ? copyDraft(value) : null;
  }
  /** Synchronous handler write-through; never schedules a parent render. */
  writeDraft(role: string, value: ParticipantReadingDraft) {
    if (
      !this.writable ||
      !this.hasRoom(role) ||
      Object.values(value.draft).some(
        (field) => typeof field !== "string" || field.length > 256,
      )
    )
      return;
    this.drafts.set(role, copyDraft(value));
  }
  /** No shared values are ever copied into editable drafts; all retained locals are user-owned. */
  private contextChanged(change: TempleContextChange): TempleContextChange {
    if (change.baselineChanged && this.applied.size) {
      for (const [role, settings] of this.applied)
        this.suspended.set(role, {
          settings,
          draftAtPause: this.drafts.get(role),
        });
      this.applied.clear();
      this.localRevision++;
    }
    return change;
  }
  /** Check before a resumed render, response, action or bounded deadline timer. */
  checkContext(): TempleContextChange {
    return this.contextChanged(this.context.check(this.now()));
  }
  beginContext(force = false) {
    if (!this.writable) return null;
    const now = this.now();
    this.contextChanged(this.context.check(now));
    return this.context.begin(now, force);
  }
  acceptContext(
    requestId: string,
    reply: AcceptedTempleContextResponse | null,
  ): TempleContextChange {
    return this.writable
      ? this.contextChanged(
          this.context.accept(
            requestId,
            reply,
            this.now(),
            this.applied.size > 0 || this.drafts.size > 0,
          ),
        )
      : { baselineChanged: false, refreshContent: false };
  }
  finishContext(requestId: string) {
    this.context.finish(requestId);
  }
  chooseTemple(templeId: string): TempleContextChange {
    return this.writable
      ? this.contextChanged(this.context.choose(templeId, this.now()))
      : { baselineChanged: false, refreshContent: false };
  }
  adoptContextCandidate(): TempleContextChange {
    return this.writable
      ? this.contextChanged(this.context.adopt(this.now()))
      : { baselineChanged: false, refreshContent: false };
  }
  detachContext(): TempleContextChange {
    return this.writable
      ? this.contextChanged(this.context.detach())
      : { baselineChanged: false, refreshContent: false };
  }
  contextView(): ParticipantTempleContextView {
    this.checkContext();
    return Object.freeze({
      ...this.context.view(),
      localRevision: this.localRevision,
      suspendedCount: this.suspended.size,
    });
  }
  /** Explicit reapply is the only route for paused local choices onto a newly accepted baseline. */
  reapplySuspended() {
    if (!this.writable || !this.suspended.size) return;
    this.checkContext();
    for (const [role, { settings }] of this.suspended)
      this.applied.set(role, settings);
    this.suspended.clear();
    this.localRevision++;
  }
  discardSuspended() {
    if (!this.writable || !this.suspended.size) return;
    // writeDraft replaces the whole object, even with the same fingerprint.
    for (const [role, { draftAtPause }] of this.suspended)
      if (draftAtPause === this.drafts.get(role)) this.drafts.delete(role);
    this.suspended.clear();
    this.localRevision++;
  }
  /** A recovery action must detach a failing shared layer as well as remove local forms. */
  resetToDocumentDefaults() {
    if (!this.writable) return;
    this.reset();
    this.context.detach();
    this.localRevision++;
  }
  private hasRoom(role: string) {
    return (
      this.applied.has(role) ||
      this.drafts.has(role) ||
      this.suspended.has(role) ||
      new Set([
        ...this.applied.keys(),
        ...this.drafts.keys(),
        ...this.suspended.keys(),
      ]).size < RITUAL_V2_LIMITS.participants
    );
  }
}
