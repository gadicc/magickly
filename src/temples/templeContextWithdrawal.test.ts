// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  parseTempleContextWithdrawalRequest,
  parseTempleContextWithdrawalScope,
} from "./templeContextWithdrawal";

const scope = {
  version: 1,
  expectedActorId: "019b085a-0000-7000-8000-000000000001",
  templeId: "019b085a-0000-7000-8000-000000000002",
};
describe("owned withdrawal command and bounded generation", () => {
  it("copies only exact owned scope and counter fields", () => {
    const input = { ...scope, expectedGeneration: 0 },
      parsed = parseTempleContextWithdrawalRequest(input);
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(parseTempleContextWithdrawalScope(scope)).toEqual(scope);
  });
  it.each([-1, 0.5, NaN, Infinity, 2147483648, "1", null, undefined])(
    "refuses invalid generation %j",
    (expectedGeneration) => {
      expect(
        parseTempleContextWithdrawalRequest({ ...scope, expectedGeneration }),
      ).toBeNull();
    },
  );
  it.each([0, 1, 2147483647])(
    "accepts bounded exact generation %i",
    (expectedGeneration) => {
      expect(
        parseTempleContextWithdrawalRequest({ ...scope, expectedGeneration })
          ?.expectedGeneration,
      ).toBe(expectedGeneration);
    },
  );
  it("never accepts request aliases, extra targets, inherited fields or accessors", () => {
    for (const value of [
      { ...scope, expectedGeneration: 0, memberId: scope.expectedActorId },
      { ...scope, expectedGeneration: 0, templeId: "slug" },
      Object.create({ ...scope, expectedGeneration: 0 }),
    ])
      expect(parseTempleContextWithdrawalRequest(value)).toBeNull();
    let calls = 0;
    expect(
      parseTempleContextWithdrawalRequest({
        ...scope,
        get expectedGeneration() {
          calls++;
          return 0;
        },
      }),
    ).toBeNull();
    expect(calls).toBe(0);
  });
});
