import type { OfflineAccount } from "../offline/lease";
import type { OfflineLockReason } from "../offline/lifecycle";
import {
  type EnglishParticipantSettings,
  parseEnglishParticipantSettings,
} from "./ritualParticipants";
import { RITUAL_V2_LIMITS } from "./semanticV2";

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

/** View-owned, nonreactive memory. Only a protected commit may adopt/open it. */
export class RitualParticipantMemory {
  private pin: ParticipantReadingPin | null = null;
  private writable = false;
  private applied = new Map<string, EnglishParticipantSettings>();
  private drafts = new Map<string, ParticipantReadingDraft>();

  /** Same artifact keeps edits; account/epoch/ritual/artifact replacement resets them. */
  adopt(pin: ParticipantReadingPin): string {
    if (!this.pin || identity(pin) !== identity(this.pin)) this.clear();
    this.pin = { ...pin };
    this.writable = true;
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
    this.writable = false;
    this.pin = null;
    this.applied.clear();
    this.drafts.clear();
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
    this.drafts.delete(role);
  }
  /** Reset defaults without closing writes or replacing the current identity. */
  reset(role?: string) {
    if (!this.writable) return;
    if (role === undefined) {
      this.applied.clear();
      this.drafts.clear();
    } else {
      this.applied.delete(role);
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
  private hasRoom(role: string) {
    return (
      this.applied.has(role) ||
      this.drafts.has(role) ||
      new Set([...this.applied.keys(), ...this.drafts.keys()]).size <
        RITUAL_V2_LIMITS.participants
    );
  }
}
