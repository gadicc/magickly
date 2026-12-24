import { describe, expect, it } from "vitest";
import { parseUniqueRitualJson } from "./ritualJson";

describe("unique-key ritual JSON", () => {
  it("retains ordinary JSON grammar and values", () => {
    for (const source of [
      "null",
      "false",
      "1e3",
      '"a"',
      '{"a":[{"b":"a,b:{\\\"a\\\":2}"},"a"],"b":{"a":1}}',
      '{"a":{},"b":[],"c":true,"d":null}',
    ])
      expect(parseUniqueRitualJson(source)).toEqual(JSON.parse(source));
    for (const source of ['{"a":}', "[1,]", "{a:1}", '"unterminated'])
      expect(() => parseUniqueRitualJson(source)).toThrow(SyntaxError);
  });

  it("rejects duplicate decoded keys at every object depth", () => {
    for (const source of [
      '{"a":1,"a":2}',
      '{"a":1,"\\u0061":2}',
      '[{"a":1,"a":2}]',
      '{"outer":{"a":1,"a":2}}',
      '{"__proto__":{},"__proto__":null}',
      '{"😀":1,"\\ud83d\\ude00":2}',
      '{"a\\\"b":1,"a\\\"b":2}',
    ])
      expect(() => parseUniqueRitualJson(source)).toThrow(/Duplicate/);
  });

  it("does not confuse literal values, arrays or sibling keys with duplicates", () => {
    const source = '{"a":"a","b":["a","a",{"a":"a"},{"a":"a"}],"c":{"a":0}}';
    expect(parseUniqueRitualJson(source)).toEqual(JSON.parse(source));
  });
});
