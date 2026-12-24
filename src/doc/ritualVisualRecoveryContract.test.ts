import { expect, it, vi } from "vitest";
import {
  RITUAL_VISUAL_RECOVERY_MAX_BYTES as max,
  readRitualVisualRecovery,
} from "./ritualVisualRecoveryContract";

const envelope = (editorJson: string) => ({
  format: "magickli-ritual-visual-recovery",
  version: 1,
  editorJson,
});
it.each(["", "{ incomplete=\r\n", "undefined", "\ud800"])(
  "retains opaque bytes without parsing or repairing (%j)",
  (text) => {
    const original = envelope(text),
      owned = readRitualVisualRecovery(original)!;
    expect(owned).toEqual(original);
    expect(owned).not.toBe(original);
    expect(Object.isFrozen(owned)).toBe(true);
    original.editorJson = "changed";
    expect(owned.editorJson).toBe(text);
  },
);
it("bounds UTF8 bytes rather than only UTF16 characters", () => {
  expect(readRitualVisualRecovery(envelope("x".repeat(max)))).not.toBeNull();
  expect(readRitualVisualRecovery(envelope("x".repeat(max + 1)))).toBeNull();
  expect(
    readRitualVisualRecovery(envelope("א".repeat(max / 2))),
  ).not.toBeNull();
  expect(
    readRitualVisualRecovery(envelope("א".repeat(max / 2 + 1))),
  ).toBeNull();
});
it("rejects unknown versions, fields, explicit undefined and inherited data", () => {
  for (const invalid of [
    undefined,
    { ...envelope("{}"), version: 2 },
    { ...envelope("{}"), extra: 0 },
    { ...envelope("{}"), editorJson: undefined },
    Object.create(envelope("{}")),
  ])
    expect(readRitualVisualRecovery(invalid)).toBeNull();
  expect(
    readRitualVisualRecovery(
      Object.assign(Object.create(null), envelope("{}")),
    ),
  ).toEqual(envelope("{}"));
});
it("does not evaluate property getters", () => {
  const getter = vi.fn(() => "{private content}"),
    value = envelope("{}");
  Object.defineProperty(value, "editorJson", { enumerable: true, get: getter });
  expect(readRitualVisualRecovery(value)).toBeNull();
  expect(getter).not.toHaveBeenCalled();
});
it("rejects non-enumerable and symbol keys", () => {
  const hidden = envelope("{}");
  Object.defineProperty(hidden, "version", { enumerable: false, value: 1 });
  expect(readRitualVisualRecovery(hidden)).toBeNull();
  expect(
    readRitualVisualRecovery({ ...envelope("{}"), [Symbol("hidden")]: true }),
  ).toBeNull();
});
it("copies descriptor values once without invoking a Proxy get trap", () => {
  const getter = vi.fn(() => "x".repeat(max + 1));
  const proxy = new Proxy(envelope("{}"), { get: getter });
  expect(readRitualVisualRecovery(proxy)).toEqual(envelope("{}"));
  expect(getter).not.toHaveBeenCalled();
});

it("bounds and copies each Proxy descriptor exactly once even when later descriptor reads change", () => {
  let editorReads = 0;
  const reads = vi.fn(
    (target: object, key: string | symbol): PropertyDescriptor => {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key)!;
      if (key === "editorJson") {
        const count = ++editorReads;
        return {
          ...descriptor,
          value: count === 1 ? "{}" : "x".repeat(max + 1),
        };
      }
      return descriptor;
    },
  );
  const value = new Proxy(envelope("{}"), { getOwnPropertyDescriptor: reads });
  expect(readRitualVisualRecovery(value)).toEqual(envelope("{}"));
  expect(reads).toHaveBeenCalledTimes(3);
  expect(
    reads.mock.calls.filter((call) => call[1] === "editorJson"),
  ).toHaveLength(1);
});
