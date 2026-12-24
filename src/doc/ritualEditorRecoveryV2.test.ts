import { expect, it, vi } from "vitest";
import { LockedRecoveryQueue } from "../offline/recovery";
import { getRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";

it("shares one registry for the app-lived queue while independent runtimes stay separate", () => {
  const first = new LockedRecoveryQueue(),
    second = new LockedRecoveryQueue();
  const bundle = getRitualEditorRecoveryV2(first);
  expect(getRitualEditorRecoveryV2(first)).toBe(bundle);
  expect(getRitualEditorRecoveryV2(second)).not.toBe(bundle);
  expect(bundle.retired.ownsQueue(first)).toBe(true);
  expect(bundle.retired.ownsQueue(second)).toBe(false);
  expect(Object.isFrozen(bundle)).toBe(true);
  expect(first.state).toEqual({ pending: 0, saving: 0, failed: 0 });
});
it("constructs without browser globals, IO or a recovery attempt", () => {
  const queue = new LockedRecoveryQueue(),
    retry = vi.spyOn(queue, "retry");
  getRitualEditorRecoveryV2(queue);
  expect(retry).not.toHaveBeenCalled();
});

it("keeps canonical identity across module re-evaluation and hides the slot from queue enumeration", async () => {
  const queue = new LockedRecoveryQueue(),
    keys = Reflect.ownKeys(queue).filter((key) => typeof key === "string");
  const bundle = getRitualEditorRecoveryV2(queue);
  vi.resetModules();
  const fresh = await import("./ritualEditorRecoveryV2");
  expect(fresh.getRitualEditorRecoveryV2(queue)).toBe(bundle);
  expect(fresh.isRitualEditorRecoveryV2(bundle)).toBe(true);
  expect(Object.keys(queue)).toEqual(keys);
});
