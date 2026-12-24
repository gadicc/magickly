import { expect, it } from "vitest";
import { exactJsonRecovery } from "./ritualRecoveryJson";

it("preserves complete ordinary recovery data including incomplete Unicode via JSON escapes", () => {
  const value = {
    format: "synthetic-recovery",
    version: 1,
    source: "\ud800\r\nשלום 🌍",
    rows: [null, false, 0, "text"],
  };
  expect(exactJsonRecovery(value)).toBe(true);
  expect(JSON.parse(JSON.stringify(value))).toEqual(value);
});
it.each([
  undefined,
  NaN,
  Infinity,
  -0,
  BigInt(1),
  new Date(0),
  new Map([["source", "work"]]),
  new Set(["work"]),
  new Uint8Array([1]),
  new Array(2),
])("refuses complete-JSON claims for unsupported value %#", (value) =>
  expect(exactJsonRecovery({ value })).toBe(false),
);
it("refuses cyclic/shared references and invisible fields without invoking getters", () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  expect(exactJsonRecovery(cycle)).toBe(false);
  const shared = { source: "work" };
  expect(exactJsonRecovery([shared, shared])).toBe(false);
  let reads = 0;
  const getter = Object.defineProperty({}, "source", {
    enumerable: true,
    get() {
      reads++;
      return "work";
    },
  });
  expect(exactJsonRecovery(getter)).toBe(false);
  expect(reads).toBe(0);
  expect(
    exactJsonRecovery(Object.defineProperty({}, "hidden", { value: "work" })),
  ).toBe(false);
  expect(exactJsonRecovery({ [Symbol("hidden")]: "work" })).toBe(false);
});
