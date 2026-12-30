import type { AcceptedCeremonyContextResponse } from "../offline/ceremonyContextTransport";
import type { OfflineAccount } from "../offline/lease";
import type { OfflineLockReason } from "../offline/lifecycle";
import type { AcceptedTempleContextResponse } from "../offline/templeContextTransport";
import { type CeremonyPin, parseCeremonyPin } from "../temples/ceremonyPayload";
import {
  CeremonyContextMemory,
  type CeremonyContextStatus,
  type PendingCeremonyContext,
} from "./ceremonyContextMemory";
import type { RitualParticipantBindingSchema } from "./ritualParticipantBindings";
import {
  type EnglishParticipantSettings,
  type ParticipantLayers,
  parseEnglishParticipantSettings,
} from "./ritualParticipants";
import { RITUAL_V2_LIMITS } from "./semanticV2";
import { templeContextLayer } from "./templeContextLayers";
import {
  type TempleContextChange,
  TempleContextMemory,
  type TempleContextStatus,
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

/** One checked active source and local snapshot; it carries no ceremony/temple identifiers or authority. */
export interface ParticipantReadingContext {
  readonly source: "temple" | "ceremony";
  readonly open: boolean;
  readonly enabled: boolean;
  readonly status: TempleContextStatus | CeremonyContextStatus;
  readonly baselineKey: string;
  /** Remount metadata only, reset on hard clear; never an authorization or action-intent token. */
  readonly contextRevision: number;
  /** Shared-only, with at most one source; the existing materializer performs final layer validation. */
  readonly layers: Readonly<Pick<ParticipantLayers, "temple" | "ceremony">>;
  readonly local: Readonly<Record<string, EnglishParticipantSettings>>;
  readonly localRevision: number;
  readonly suspendedCount: number;
  readonly hasCandidate: boolean;
  readonly checking: boolean;
  readonly nextDeadlineMs: number | null;
}
/** One clock/check for composition and legacy temple disclosures; neither view grants authority. */
export interface ParticipantReadingPresentation {
  readonly reading: ParticipantReadingContext;
  /** Existing C1 provenance only while open in temple mode; never a ceremony compatibility shim. */
  readonly temple: ParticipantTempleContextView | null;
  /** Eligible in either source; immutable selection metadata only, never a grant or label. */
  readonly ceremony: Readonly<{
    active: boolean;
    selected: Readonly<{ pin: CeremonyPin; payloadSha256: string }> | null;
  }> | null;
}
const unchanged = (): TempleContextChange => ({
  baselineChanged: false,
  refreshContent: false,
});
const combine = (
  a: TempleContextChange,
  b: TempleContextChange,
): TempleContextChange => ({
  baselineChanged: a.baselineChanged || b.baselineChanged,
  refreshContent: a.refreshContent || b.refreshContent,
});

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
  private contextRevision = 0;
  private source: "temple" | "ceremony" = "temple";
  #templeSelectionIntent: object = Object.freeze({});
  private context = new TempleContextMemory();
  private ceremony = new CeremonyContextMemory();

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Clock-free source intent only, never authority or presentation metadata; hidden/ceremony memory exposes none. */
  templeIntent(): object | null {
    return this.writable && this.pin !== null && this.source === "temple"
      ? this.#templeSelectionIntent
      : null;
  }

  /** Clock-free C3 source identity; detach/reset retain it, actual selection changes rotate it. */
  ceremonyIntent(): object | null {
    return this.writable && this.pin !== null && this.source === "ceremony"
      ? this.#templeSelectionIntent
      : null;
  }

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
    const now = this.now();
    // Exactly the owned seven fields: a richer caller object must not disable the strict child.
    const bound = binding
      ? {
          ...this.pin,
          contentSha256: binding.contentSha256,
          schema: binding.schema,
        }
      : null;
    const temple = () => {
      this.contextChanged("temple", this.context.bind(bound, now));
      if (this.source !== "temple")
        this.contextChanged("temple", this.context.detach());
    };
    const ceremony = () => {
      this.contextChanged("ceremony", this.ceremony.bind(bound, now));
      if (this.source !== "ceremony")
        this.contextChanged("ceremony", this.ceremony.detach(now));
    };
    if (this.source === "ceremony") {
      ceremony();
      temple();
      if (!bound || !this.ceremony.view(now).enabled) {
        // Loss of verified binding is a hard context reset, not a switch to live values.
        this.contextChanged("temple", this.context.bind(null, now));
        this.source = "temple";
        this.#templeSelectionIntent = Object.freeze({});
        this.contextRevision++;
      }
    } else {
      temple();
      ceremony();
    }
    return identity(this.pin);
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
    this.ceremony.close();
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
    this.ceremony.clear();
    this.source = "temple";
    this.localRevision = 0;
    this.contextRevision = 0;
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
  /** Every child notice is consumed; only the selected source can affect locals or return choices/refresh. */
  private contextChanged(
    source: "temple" | "ceremony",
    change: TempleContextChange,
  ): TempleContextChange {
    if (source !== this.source) return unchanged();
    if (change.baselineChanged) {
      this.contextRevision++;
      if (this.applied.size) {
        for (const [role, settings] of this.applied)
          this.suspended.set(role, {
            settings,
            draftAtPause: this.drafts.get(role),
          });
        this.applied.clear();
        this.localRevision++;
      }
    }
    return change;
  }
  private checkContextAt(now: number): TempleContextChange {
    return this.source === "temple"
      ? this.contextChanged("temple", this.context.check(now))
      : this.contextChanged("ceremony", this.ceremony.check(now));
  }
  private detachActive(now: number): TempleContextChange {
    return this.source === "temple"
      ? this.contextChanged("temple", this.context.detach())
      : this.contextChanged("ceremony", this.ceremony.detach(now));
  }
  /** Check before a resumed render, response, action or bounded deadline timer. */
  checkContext(): TempleContextChange {
    return this.checkContextAt(this.now());
  }
  beginContext(force = false) {
    if (!this.writable || this.source !== "temple") return null;
    const now = this.now();
    this.checkContextAt(now);
    return this.context.begin(now, force);
  }
  acceptContext(
    requestId: string,
    reply: AcceptedTempleContextResponse | null,
  ): TempleContextChange {
    return this.writable && this.source === "temple"
      ? this.contextChanged(
          "temple",
          this.context.accept(
            requestId,
            reply,
            this.now(),
            this.applied.size > 0 || this.drafts.size > 0,
          ),
        )
      : unchanged();
  }
  finishContext(requestId: string) {
    this.context.finish(requestId);
  }
  chooseTemple(templeId: string): TempleContextChange {
    return this.writable && this.source === "temple"
      ? this.contextChanged("temple", this.context.choose(templeId, this.now()))
      : unchanged();
  }
  adoptContextCandidate(): TempleContextChange {
    if (!this.writable) return unchanged();
    const now = this.now();
    return this.source === "temple"
      ? this.contextChanged("temple", this.context.adopt(now))
      : this.contextChanged("ceremony", this.ceremony.adopt(now));
  }
  detachContext(): TempleContextChange {
    if (!this.writable) return unchanged();
    const now = this.now();
    return combine(this.checkContextAt(now), this.detachActive(now));
  }
  /** Explicitly select immutable ceremony wording; incompatible choices retire the previous source before refusal. */
  selectCeremony(pin: CeremonyPin, payloadSha256: string): TempleContextChange {
    if (!this.writable) return unchanged();
    const now = this.now(),
      checked = this.checkContextAt(now);
    const view = this.ceremony.view(now);
    if (!view.enabled) return checked;
    let owned: CeremonyPin | null = null;
    try {
      owned = parseCeremonyPin(pin);
    } catch {
      /* Invalid input still retires the old selection. */
    }
    if (
      this.source === "ceremony" &&
      owned &&
      "selected" in view &&
      view.selected &&
      payloadSha256 === view.selected.payloadSha256 &&
      JSON.stringify(owned) === JSON.stringify(view.selected.pin)
    )
      return checked;
    const detached = this.detachActive(now);
    this.source = "ceremony";
    this.#templeSelectionIntent = Object.freeze({});
    this.contextRevision++;
    const selected = owned
      ? this.contextChanged(
          "ceremony",
          this.ceremony.select(owned, payloadSha256, now),
        )
      : unchanged();
    return {
      ...combine(combine(checked, detached), selected),
      refreshContent: false,
      choices: null,
    };
  }
  /** Switching back retains the existing C1 detached/check/candidate semantics, without a content reload. */
  useTempleContext(): TempleContextChange {
    if (!this.writable) return unchanged();
    const now = this.now(),
      checked = this.checkContextAt(now);
    if (this.source === "temple") return checked;
    const detached = this.detachActive(now);
    this.source = "temple";
    this.#templeSelectionIntent = Object.freeze({});
    this.contextRevision++;
    const temple = this.contextChanged("temple", this.context.detach());
    return {
      ...combine(combine(checked, detached), temple),
      refreshContent: false,
      choices: null,
    };
  }
  /** An inactive source cannot fetch even when an online/manual caller forces the check. */
  beginCeremony(force = false): PendingCeremonyContext | null {
    if (!this.writable || this.source !== "ceremony") return null;
    const now = this.now();
    this.checkContextAt(now);
    return this.ceremony.begin(now, force);
  }
  acceptCeremony(
    requestId: string,
    reply: AcceptedCeremonyContextResponse | null,
  ): TempleContextChange {
    return this.writable && this.source === "ceremony"
      ? this.contextChanged(
          "ceremony",
          this.ceremony.accept(requestId, reply, this.now()),
        )
      : unchanged();
  }
  /** Cleanup can be the first expiry observer; never drop its exactly-once notice, even while hidden or inactive. */
  finishCeremony(requestId: string): TempleContextChange {
    return this.contextChanged(
      "ceremony",
      this.ceremony.finish(requestId, this.now()),
    );
  }
  /** Keep the temple panel separate while the selected ceremony supplies the expiry timer. */
  contextView(): ParticipantTempleContextView {
    const now = this.now();
    this.checkContextAt(now);
    return this.buildContextView(now);
  }
  private buildContextView(now: number): ParticipantTempleContextView {
    if (this.source === "temple")
      return Object.freeze({
        ...this.context.view(),
        localRevision: this.localRevision,
        suspendedCount: this.suspended.size,
      });
    const view = this.ceremony.view(now);
    const active = this.writable && "roles" in view && view.roles !== null;
    return Object.freeze({
      enabled: false,
      status: "detached",
      baselineKey: !this.writable
        ? "closed"
        : active
          ? `ceremony:${this.contextRevision}`
          : "none",
      templeId: null,
      roles: null,
      hasCandidate: false,
      checking: false,
      nextDeadlineMs:
        this.writable && "nextDeadlineMs" in view ? view.nextDeadlineMs : null,
      localRevision: this.localRevision,
      suspendedCount: this.suspended.size,
    });
  }
  /** Atomic future composition input. Caller still owns content authorization, action scope and the final materializer boundary. */
  readingContext(): ParticipantReadingContext {
    const now = this.now();
    this.checkContextAt(now);
    return this.buildReadingContext(now);
  }
  /** Check once per actual composition, including child-only renders; keep panel and wording on the same clock. */
  readingPresentation(): ParticipantReadingPresentation {
    const now = this.now();
    this.checkContextAt(now);
    const reading = this.buildReadingContext(now),
      ceremony = this.ceremony.view(now);
    return Object.freeze({
      reading,
      temple:
        this.writable && this.pin !== null && this.source === "temple"
          ? this.buildContextView(now)
          : null,
      ceremony:
        reading.open && ceremony.enabled
          ? Object.freeze({
              active:
                reading.source === "ceremony" &&
                reading.layers.ceremony !== undefined,
              selected:
                reading.source === "ceremony" && "selected" in ceremony
                  ? ceremony.selected
                  : null,
            })
          : null,
    });
  }
  private buildReadingContext(now: number): ParticipantReadingContext {
    const open = this.writable && this.pin !== null;
    const view =
      this.source === "temple" ? this.context.view() : this.ceremony.view(now);
    let layers: ParticipantReadingContext["layers"] = Object.freeze({});
    let active = false;
    if (open && "roles" in view && view.roles !== null) {
      if (this.source === "temple") {
        // Narrow explicitly: the two child role vocabularies intentionally remain distinct.
        const temple = this.context.view();
        if (temple.roles !== null) {
          layers = Object.freeze({ temple: templeContextLayer(temple.roles) });
          active = true;
        }
      } else {
        const ceremony = this.ceremony.layer(now);
        if (ceremony) {
          layers = Object.freeze({ ceremony });
          active = true;
        }
      }
    }
    const local: Record<string, EnglishParticipantSettings> = open
      ? this.readApplied()
      : Object.create(null);
    for (const value of Object.values(local)) Object.freeze(value);
    return Object.freeze({
      source: this.source,
      open,
      enabled: view.enabled,
      status: view.status,
      baselineKey: !open
        ? "closed"
        : active
          ? `context:${this.contextRevision}`
          : "none",
      contextRevision: this.contextRevision,
      layers,
      local: Object.freeze(local),
      localRevision: open ? this.localRevision : 0,
      suspendedCount: open ? this.suspended.size : 0,
      hasCandidate: open && "hasCandidate" in view ? view.hasCandidate : false,
      checking: open && "checking" in view ? view.checking : false,
      nextDeadlineMs:
        open && "nextDeadlineMs" in view ? view.nextDeadlineMs : null,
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
  /** Recovery clears only user form state and detaches the selected shared source, preserving terminal facts. */
  resetToDocumentDefaults() {
    if (!this.writable) return;
    this.reset();
    this.detachActive(this.now());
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
