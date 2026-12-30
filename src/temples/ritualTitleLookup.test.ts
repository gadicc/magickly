// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseRitualTitleLookup } from "./ritualTitleLookup";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const request = () => ({
  version: 1,
  expectedActorId: id(1),
  templeId: id(2),
  ritualIds: [id(3), id(4)],
});

describe("bounded current ritual title requests without database startup", () => {
  it("owns and freezes canonical scope and sorted IDs", () => {
    const input = request(),
      value = parseRitualTitleLookup(input);
    expect(value).toEqual(input);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value?.ritualIds)).toBe(true);
    input.ritualIds[0] = id(8);
    expect(value?.ritualIds).toEqual([id(3), id(4)]);
    expect(
      parseRitualTitleLookup({
        ...request(),
        ritualIds: Array.from({ length: 50 }, (_, i) => id(i + 3)),
      }),
    ).not.toBeNull();
  });
  it.each(
    [
      [],
      Array.from({ length: 51 }, (_, i) => id(i + 3)),
      [id(4), id(3)],
      [id(3), id(3)],
      [id(3).toUpperCase()],
      ["00000000-0000-4000-8000-000000000001"],
      [null],
      [1],
      [" " + id(3)],
      null,
    ].map((ritualIds) => ({ ritualIds })),
  )(
    "refuses an invalid, unsorted, repeated or out-of-budget ID set: $ritualIds",
    ({ ritualIds }) => {
      expect(parseRitualTitleLookup({ ...request(), ritualIds })).toBeNull();
    },
  );
  it.each(
    [
      null,
      [],
      {},
      { ...request(), version: 2 },
      { ...request(), expectedActorId: null },
      { ...request(), templeId: id(2).toUpperCase() },
      { ...request(), extra: true },
      { version: 1, expectedActorId: id(1), templeId: id(2) },
    ].map((input) => ({ input })),
  )(
    "refuses an inexact request or invalid account/scope: $input",
    ({ input }) => expect(parseRitualTitleLookup(input)).toBeNull(),
  );
  it("refuses sparse, inherited, symbolic and accessor data without executing getters", () => {
    let reads = 0;
    const getter = { ...request() };
    Object.defineProperty(getter, "templeId", {
      enumerable: true,
      get() {
        reads++;
        return id(2);
      },
    });
    const ids = [id(3), id(4)];
    Object.defineProperty(ids, "0", {
      enumerable: true,
      get() {
        reads++;
        return id(3);
      },
    });
    const sparse = [id(3), id(4)];
    Reflect.deleteProperty(sparse, "1");
    for (const value of [
      getter,
      { ...request(), ritualIds: ids },
      { ...request(), ritualIds: sparse },
      Object.create(request()),
      { ...request(), [Symbol("extra")]: true },
    ])
      expect(parseRitualTitleLookup(value)).toBeNull();
    expect(reads).toBe(0);
    const nullProto = Object.assign(Object.create(null), request());
    expect(parseRitualTitleLookup(nullProto)).toEqual(request());
  });
});
