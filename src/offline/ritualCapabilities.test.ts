import { describe, expect, it } from "vitest";
import {
  CURRENT_RITUAL_CAPABILITIES,
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  canDeliverRitualOutputV1,
  parseRitualCapabilitiesHeader,
  RITUAL_CAPABILITIES_HEADER_LIMIT,
} from "./ritualCapabilities";

const descriptor = { outputFormat: "json-rich-text", outputFormatVersion: "1" };
const header = (contracts: unknown, version: unknown = 1) =>
  JSON.stringify({ version, contracts });

describe("ritual capability declarations", () => {
  it("treats an absent header as exactly legacy read support", () => {
    const parsed = parseRitualCapabilitiesHeader(null)!;
    expect(parsed).toEqual({
      version: 1,
      contracts: ["json-rich-text/1", "magickli-ritual-runtime/1"],
    });
    expect(canDeliverRitualOutputV1(parsed, descriptor)).toBe(true);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.contracts)).toBe(true);
  });

  it("roundtrips the current declaration without advertising unfinished profile 2", () => {
    const parsed = parseRitualCapabilitiesHeader(
      CURRENT_RITUAL_CAPABILITIES_HEADER,
    );
    expect(parsed).toEqual(CURRENT_RITUAL_CAPABILITIES);
    expect(parsed).not.toBe(CURRENT_RITUAL_CAPABILITIES);
    expect(parsed!.contracts).not.toBe(CURRENT_RITUAL_CAPABILITIES.contracts);
    expect(parsed!.contracts.some((contract) => contract.endsWith("/2"))).toBe(
      false,
    );
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed!.contracts)).toBe(true);
  });

  it("requires the exact output and runtime contracts with no version implication", () => {
    for (const contracts of [
      [],
      ["json-rich-text/1"],
      ["magickli-ritual-runtime/1"],
      ["json-rich-text/2", "magickli-ritual-runtime/2"],
      ["json-rich-text/1", "magickli-ritual-runtime/2"],
      ["magickli-semantic-json/1", "magickli-ritual-pug/1"],
    ]) {
      expect(
        canDeliverRitualOutputV1(
          parseRitualCapabilitiesHeader(header(contracts))!,
          descriptor,
        ),
      ).toBe(false);
    }
    expect(
      canDeliverRitualOutputV1(
        parseRitualCapabilitiesHeader(
          header([
            "json-rich-text/1",
            "magickli-ritual-runtime/1",
            "json-rich-text/2",
            "magickli-ritual-runtime/2",
            "future-runtime/42",
          ]),
        )!,
        descriptor,
      ),
    ).toBe(true);
  });

  it("never widens an old response envelope even for an optimistic future client", () => {
    const parsed = parseRitualCapabilitiesHeader(
      header([
        ...CURRENT_RITUAL_CAPABILITIES.contracts,
        "json-rich-text/2",
        "magickli-ritual-runtime/2",
      ]),
    )!;
    for (const value of [
      { ...descriptor, outputFormatVersion: "2" },
      { ...descriptor, outputFormat: "other" },
      { ...descriptor, outputFormatVersion: 1 },
    ])
      expect(canDeliverRitualOutputV1(parsed, value)).toBe(false);
  });

  it("rejects malformed or oversized wire input", () => {
    for (const value of [
      undefined,
      {},
      "",
      "{",
      "null",
      "[]",
      "true",
      CURRENT_RITUAL_CAPABILITIES_HEADER.repeat(2),
      `${CURRENT_RITUAL_CAPABILITIES_HEADER}${" ".repeat(RITUAL_CAPABILITIES_HEADER_LIMIT)}`,
      `${header([])}${" ".repeat(2)}\ud800`,
      // A short UTF-16 string can still exceed the byte limit.
      `${header([])}${"é".repeat(RITUAL_CAPABILITIES_HEADER_LIMIT / 2)}`,
    ])
      expect(parseRitualCapabilitiesHeader(value), String(value)).toBeNull();
  });

  it("narrows unrecognized object schemas to no output across version skew", () => {
    for (const value of [
      "{}",
      '{"version":1}',
      '{"contracts":[]}',
      '{"version":1,"contracts":[],"extra":1}',
      header([], 2),
      header([], "1"),
      header(null),
      header({}),
      header([null]),
      header([1]),
      header(["json-rich-text/1", "json-rich-text/1"]),
      header(Array.from({ length: 17 }, (_, i) => `future/${i}`)),
      ...[
        "",
        "json-rich-text",
        "json-rich-text/",
        "Json-rich-text/1",
        "json-rich-text/1 ",
        "json-rich-text/1\n",
        "json-rich-text/1/2",
        "json-rich-text/*",
        "json-rich-text/é",
        `${"a".repeat(65)}/1`,
        `future/${"1".repeat(33)}`,
      ].map((id) => header([id])),
    ])
      expect(parseRitualCapabilitiesHeader(value), String(value)).toEqual({
        version: 1,
        contracts: [],
      });
  });

  it("uses ordinary JSON last-value semantics without granting capabilities", () => {
    expect(
      parseRitualCapabilitiesHeader(
        '{"version":1,"contracts":["json-rich-text/1"],"contracts":[]}',
      ),
    ).toEqual({ version: 1, contracts: [] });
  });
});
