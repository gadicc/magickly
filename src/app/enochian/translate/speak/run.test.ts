import { describe, expect, it } from "vitest";
import {
  CHARS_PER_UNIT,
  chargedUnits,
  MAX_LETTERS,
  MAX_WORDS,
  parseRun,
  REFUSAL_STATUS,
  runText,
  speakUnits,
} from "./run.ts";

describe("a run's grammar (plan 116, §3)", () => {
  it("reads words of A–Z joined by one mark each, in upper case", () => {
    expect(parseRun("zir Iad, GOHO. madriax")).toEqual({
      words: ["ZIR", "IAD", "GOHO", "MADRIAX"],
      marks: [" ", ", ", ". "],
    });
    expect(parseRun("Z")).toEqual({ words: ["Z"], marks: [] });
  });

  it.each([
    ["IPA", "ˈte.lok"],
    ["SSML", '<phoneme alphabet="ipa" ph="x">x</phoneme>'],
    ["a tag's bracket", "ZIR <IAD"],
    ["an accent", "ZÄR"],
    ["a hyphen", "Z-OL"],
    ["a semicolon", "ZIR; IAD"],
    ["a comma without its space", "ZIR,IAD"],
    ["two spaces", "ZIR  IAD"],
    ["a line break", "ZIR\nIAD"],
    ["a full stop at the end", "ZIR."],
    ["a space at the start", " ZIR"],
    ["a digit", "ZIR 1"],
    ["nothing", ""],
  ])("refuses %s", (_, text) => {
    expect(parseRun(text)).toBeUndefined();
  });

  it("refuses a word over 24 letters and a run over 200 words", () => {
    expect(parseRun("A".repeat(MAX_LETTERS))?.words).toHaveLength(1);
    expect(parseRun("A".repeat(MAX_LETTERS + 1))).toBeUndefined();
    const many = (n: number) => Array(n).fill("ZIR").join(" ");
    expect(parseRun(many(MAX_WORDS))?.words).toHaveLength(MAX_WORDS);
    expect(parseRun(many(MAX_WORDS + 1))).toBeUndefined();
  });

  it("refuses what isn't a string", () => {
    expect(parseRun(42 as unknown as string)).toBeUndefined();
  });

  it("is sent as the text it was read from", () => {
    const text = "ZIR IAD, GOHO. MADRIAX";
    expect(
      runText(parseRun(text) as NonNullable<ReturnType<typeof parseRun>>),
    ).toBe(text);
    expect(runText({ words: [], marks: [] })).toBe("");
  });
});

describe("a run's units (§4)", () => {
  it.each([
    [1, 1],
    [24, 1],
    [25, 2],
    [26, 2],
    [86, 4],
    [163, 7],
    [200, 9],
  ])("is %i words: %i units", (words, units) => {
    expect(speakUnits(words)).toBe(units);
  });

  it("is at least one per 2,250 characters sent to the voice", () => {
    expect(CHARS_PER_UNIT).toBe(2_250);
    // Real text, about 50 characters a word: the words' units.
    expect(chargedUnits(163, 163 * 52)).toBe(speakUnits(163));
    expect(chargedUnits(200, 200 * 52)).toBe(9);
    // Ten 24-letter words of W in Dee · Modern, 234 characters each.
    expect(chargedUnits(10, 2_349)).toBe(2);
    expect(chargedUnits(200, 46_999)).toBe(21);
  });

  it("answers each refusal with its status", () => {
    expect(REFUSAL_STATUS).toEqual({
      forbidden: 403,
      invalid: 400,
      off: 503,
      ceiling: 503,
      allowance: 429,
      unavailable: 503,
      failed: 502,
    });
  });
});
