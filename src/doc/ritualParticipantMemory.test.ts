import { expect, it } from "vitest";
import type { OfflineLockReason } from "../offline/lifecycle";
import {
  type ParticipantReadingPin,
  RitualParticipantMemory,
} from "./ritualParticipantMemory";
import { createEnglishParticipantSettings } from "./ritualParticipants";

const pin: ParticipantReadingPin = {
  ownerId: "owner",
  epoch: "epoch",
  ritualId: "ritual",
  bundleId: "bundle",
  manifestSha256: "manifest",
};
const settings = createEnglishParticipantSettings({
  title: "Soror",
  preset: "they",
});
const draft = {
  fingerprint: "current-form",
  draft: { ...settings, title: "unfinished" },
  preset: "they" as const,
};
function fixture() {
  const memory = new RitualParticipantMemory();
  memory.adopt(pin);
  memory.apply("stolistes", settings);
  memory.writeDraft("stolistes", draft);
  return memory;
}
it("retains same-pin applied/draft state, returns owned copies and rejects stale fingerprints", () => {
  const memory = fixture();
  const generation = memory.adopt(pin);
  expect(memory.adopt({ ...pin })).toBe(generation);
  const local = memory.readApplied();
  local.stolistes = { ...settings, title: "changed" };
  const restored = memory.readDraft("stolistes", "current-form")!;
  expect(restored).not.toBeNull();
  restored.draft = { ...restored.draft, title: "changed" };
  expect(memory.readApplied().stolistes).toEqual(settings);
  expect(memory.readDraft("stolistes", "current-form")).toEqual(draft);
  expect(memory.readDraft("stolistes", "old-form")).toBeNull();
});
it.each(Object.keys(pin) as (keyof ParticipantReadingPin)[])(
  "clears applied/draft state when pin %s changes",
  (key) => {
    const memory = fixture();
    memory.adopt({ ...pin, [key]: "different" });
    expect(memory.readApplied()).toEqual({});
    expect(memory.readDraft("stolistes", "current-form")).toBeNull();
  },
);
it.each(["hidden", "resume", "change"] as const)(
  "closes writes but retains provisionally for %s",
  (reason) => {
    const memory = fixture();
    expect(memory.hide(reason)).toBe(true);
    memory.apply("stolistes", { ...settings, title: "late" });
    memory.writeDraft("stolistes", { ...draft, fingerprint: "late" });
    memory.reset();
    expect(memory.readApplied().stolistes).toEqual(settings);
    expect(memory.readDraft("stolistes", "current-form")).toEqual(draft);
    memory.adopt(pin);
    memory.apply("stolistes", { ...settings, title: "new" });
    expect(memory.readApplied().stolistes.title).toBe("new");
  },
);
it.each([
  "startup",
  "expiry",
  "clock",
  "signout",
  "account",
  "unmount",
  "dispose",
  "storage",
] as OfflineLockReason[])(
  "hard %s clears and late input cannot resurrect data",
  (reason) => {
    const memory = fixture();
    expect(memory.hide(reason)).toBe(false);
    memory.apply("stolistes", settings);
    memory.writeDraft("stolistes", draft);
    expect(memory.readApplied()).toEqual({});
    expect(memory.readDraft("stolistes", "current-form")).toBeNull();
  },
);
it("same-owner provisional account check retains but definitive account/fence observations clear", () => {
  for (const state of [
    { account: null, cleanupPending: false },
    {
      account: { ownerId: pin.ownerId, epoch: pin.epoch },
      cleanupPending: true,
    },
    { account: { ownerId: "new", epoch: pin.epoch }, cleanupPending: false },
    { account: { ownerId: pin.ownerId, epoch: "new" }, cleanupPending: false },
  ]) {
    const memory = fixture();
    memory.hide("account", true);
    expect(
      memory.observe({
        account: { ownerId: pin.ownerId, epoch: pin.epoch },
        cleanupPending: false,
      }),
    ).toBe(false);
    expect(memory.readDraft("stolistes", "current-form")).toEqual(draft);
    expect(memory.observe(state)).toBe(true);
    memory.adopt(pin);
    expect(memory.readApplied()).toEqual({});
    expect(memory.readDraft("stolistes", "current-form")).toBeNull();
  }
});
it("resets one role or all roles without closing the active session", () => {
  const memory = fixture();
  memory.apply("constructor", settings);
  memory.writeDraft("constructor", draft);
  expect(Object.getPrototypeOf(memory.readApplied())).toBeNull();
  expect(memory.readApplied().constructor).toEqual(settings);
  memory.reset("stolistes");
  expect(memory.readApplied().constructor).toEqual(settings);
  expect(memory.readDraft("stolistes", "current-form")).toBeNull();
  memory.reset();
  expect(memory.readApplied()).toEqual({});
  expect(memory.readDraft("constructor", "current-form")).toBeNull();
  memory.apply("stolistes", settings);
  expect(memory.readApplied().stolistes).toEqual(settings);
});
it("keeps roles bounded and rejects invalid applied settings or oversized drafts", () => {
  const memory = new RitualParticipantMemory();
  memory.adopt(pin);
  memory.apply("bad", { ...settings, title: "" });
  memory.writeDraft("bad", {
    ...draft,
    draft: { ...settings, title: "X".repeat(257) },
  });
  expect(memory.readApplied()).toEqual({});
  expect(memory.readDraft("bad", "current-form")).toBeNull();
  for (let i = 0; i < 64; i++) memory.apply(`Role${i}`, settings);
  memory.apply("overflow", settings);
  memory.writeDraft("overflow", draft);
  expect(Object.keys(memory.readApplied())).toHaveLength(64);
  expect(memory.readDraft("overflow", "current-form")).toBeNull();
  memory.clear();
  memory.adopt(pin);
  expect(memory.readApplied()).toEqual({});
});
