import { afterEach, describe, expect, it, vi } from "vitest";
import golden from "./fixtures/semanticV2BrowserFloor.json";
import * as attributes from "./ritualPugCanonicalAttrs";
import { lexRitualPug, ritualPugRawMessageBlocks } from "./ritualPugLex";
import { parseRitualPugV2, printRitualPugV2 } from "./ritualPugV2";
import { parseRitualSemanticV2Json } from "./semanticV2";

const read = attributes.readRitualCanonicalAttributes;
afterEach(() => vi.restoreAllMocks());

function outcome(source: string, v2 = true) {
  try {
    const tokens = lexRitualPug(source, { rawMessages: v2 });
    return {
      ok: true as const,
      tokens,
      blocks: ritualPugRawMessageBlocks(tokens),
    };
  } catch (error) {
    const failure = error as Error & {
      code?: string;
      line?: number;
      column?: number;
    };
    return {
      ok: false as const,
      name: failure.name,
      message: failure.message,
      code: failure.code,
      line: failure.line,
      column: failure.column,
    };
  }
}

/** Same V2 closure and metadata; the dependency seam disables only the fast path. */
function compare(source: string) {
  const fast = outcome(source);
  const disabled = vi
    .spyOn(attributes, "readRitualCanonicalAttributes")
    .mockReturnValue(null);
  try {
    expect(fast).toEqual(outcome(source));
  } finally {
    disabled.mockRestore();
  }
  return fast;
}

const values: unknown[] = [
  null,
  false,
  true,
  0,
  1,
  -1,
  1e21,
  5e-7,
  2.125,
  "",
  "simple",
  "שלום 🜁",
  ") , ] } '",
  "` ${ #{ // /*",
  '\\"/',
  "trailing\\",
  "line\n\r\ttab",
  "raw\u2028line\u2029paragraph",
  { nested: ["\u2028", "\u2029"] },
  [1, ")", { nested: [true, null] }],
  { constructor: "data", toJSON: { ordinary: true }, value: "[,]()" },
  "\ud800",
];

describe("canonical JSON attribute prefix", () => {
  it.each(values.map((value, index) => [index, value] as const))(
    "retains exact literals and offsets (case %s)",
    (_index, value) => {
      const raw = JSON.stringify(value),
        source = `(value=${raw}, other=false)/suffix`;
      const result = read(source, 10)!;
      expect(result).toEqual({
        end: source.indexOf(")/suffix") + 1,
        attributes: [
          { name: "value", value: raw, from: 1, to: 7 + raw.length },
          {
            name: "other",
            value: "false",
            from: 9 + raw.length,
            to: 20 + raw.length,
          },
        ],
      });
      expect(source.slice(result.end)).toBe("/suffix");
    },
  );

  it.each([
    "",
    "(",
    "text",
    "()",
    "(value)",
    "(value =true)",
    "(value=true,other=false)",
    "(value=true, )",
    "(value=true ",
    "(value='x')",
    '(value="\\/x")',
    '("value"="x")',
    "(value=-0)",
    "(value=01)",
    "(value=1e21)",
    "(value=undefined)",
    "(value=NaN)",
    '(value={"x":1,"x":2})',
    '(value={"2":1,"1":2})',
    '(value="x" + "y")',
    '(value="x"/*comment*/)',
    "(value!=true)",
    "(value={])",
    "(value=]",
    '(value="unterminated)',
    '(value="escape\\',
    "(value=true, other=false",
  ])("leaves noncanonical or invalid input untouched (case %#)", (source) => {
    expect(read(source, 10)).toBeNull();
  });

  it.each(["\n", "\r"])(
    "stops on the first physical line separator (case %#)",
    (separator) => {
      const parse = vi.spyOn(JSON, "parse");
      expect(
        read(`(value="unclosed${separator}${"x".repeat(1024 * 1024)}")`, 10),
      ).toBeNull();
      expect(
        read(`(value="escaped\\${separator}${"x".repeat(1024 * 1024)}")`, 10),
      ).toBeNull();
      expect(parse).not.toHaveBeenCalled();
    },
  );

  it.each(["\u2028", "\u2029"])(
    "keeps unquoted and escaped LS/PS with the generic lexer (case %#)",
    (separator) => {
      expect(read(`(value=${separator}true)`, 10)).toBeNull();
      expect(read(`(value="escaped\\${separator}")`, 10)).toBeNull();
    },
  );

  it("keeps rejected data from mutating prototypes", () => {
    const result = read('(raw={"__proto__":{"syntheticPollution":true}})', 10);
    expect(result?.attributes[0].value).toBe(
      '{"__proto__":{"syntheticPollution":true}}',
    );
    expect(Object.hasOwn(Object.prototype, "syntheticPollution")).toBe(false);
    expect(() =>
      parseRitualPugV2(
        '//- magickli-ritual-pug 2\nritualLegacy#Upgrade000000001(raw={"__proto__":{"syntheticPollution":true}})/\n',
      ),
    ).toThrow();
  });

  it("bounds attribute allocation using the caller's existing token allowance", () => {
    expect(read("(a=1)", 1)?.attributes).toHaveLength(1);
    expect(() => read("(a=1)", 0)).toThrow("Ritual source is too large");
    expect(() => read("(a=1, b=2)", 1)).toThrow("Ritual source is too large");
  });
});

describe("V2 lexer parity", () => {
  it.each(values.map((value, index) => [index, value] as const))(
    "matches the original V2 tokens and every location (case %s)",
    (_index, value) => {
      const header = `(a=${JSON.stringify(value)}, other=true)`;
      for (const suffix of [
        "/",
        ".",
        ": br",
        '&attributes({"b":2})',
        "(b=2)",
        "",
      ]) {
        compare(`//- synthetic\nnote#Upgrade000000001${header}${suffix}\n`);
        compare(`note#Upgrade000000001${header}${suffix}`);
      }
    },
  );

  it.each([
    "(value = true)",
    "(value=true,other=false)",
    "(value=true )",
    "(value='single')",
    '(value="x" + "y")',
    '(value="x"/*comment*/)',
    '(value="\\/x")',
    '("value"="x")',
    "(value!=true)",
    "(value=-0)",
    '(value={"x":1,"x":2})',
    '(value="raw\u2028separator")',
    '(value="raw\u2029separator")',
    '(value={\n  "a":1\n})',
    '(value="escaped\\\nnewline")',
    "(value={])",
    '(value="unterminated)',
  ])("preserves generic fallback errors and coordinates (case %#)", (value) => {
    compare(`//- synthetic\nnote#Upgrade000000001${value}/\n`);
  });

  it.each(golden.cases.map((item) => [item.name, item.source] as const))(
    "retains existing V2 fixture tokens and raw metadata: %s",
    (_name, source) => {
      const document = parseRitualSemanticV2Json(source)!;
      const printed = printRitualPugV2(document);
      const result = compare(printed);
      expect(result.ok).toBe(true);
      expect(parseRitualPugV2(printed)).toEqual(document);
    },
  );

  it("retains message raw-body coordinates after a canonical header", () => {
    const item = golden.cases.find((item) => item.name === "message-branches")!;
    const source = printRitualPugV2(parseRitualSemanticV2Json(item.source)!);
    const result = compare(source);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.blocks.length).toBeGreaterThan(0);
  });

  it("does not optimize filter, include-filter or mixin attribute contexts", () => {
    const fast = vi.spyOn(attributes, "readRitualCanonicalAttributes");
    for (const source of [
      ':synthetic(a="b")\n  body\n',
      'note: include:synthetic(a="b") synthetic.pug\n',
      'mixin synthetic(a="b")\n  body\n',
    ]) {
      fast.mockClear();
      const actual = outcome(source);
      expect(fast).not.toHaveBeenCalled();
      expect(actual).toEqual(outcome(source, false));
    }
  });

  it("retains tag, class and ID header positions", () => {
    for (const owner of [
      "note",
      "note.synthetic",
      "note#Upgrade000000001",
      "note.synthetic#Upgrade000000001",
    ]) {
      const calls = vi.spyOn(attributes, "readRitualCanonicalAttributes");
      try {
        const source = `${owner}(value="synthetic")/\n`;
        expect(outcome(source).ok).toBe(true);
        expect(calls.mock.calls.length).toBeGreaterThan(0);
      } finally {
        calls.mockRestore();
      }
      compare(`${owner}(value="synthetic")/\n`);
    }
  });

  it.each([
    '| a #[note#Upgrade000000001(a="]", b=[1])] tail',
    "| a #[note#Upgrade000000001(a=']', b=[1])] tail",
    '| a #[note#Upgrade000000001(a="]", b=[1])] #[b(a="next")] tail',
    "| a #[note#Upgrade000000001(a=']', b=[1])] #[b(a=\"next\")] tail",
    'note\n  | before #[b(a="שלום\u2028🜁")] after\n',
    '| a #[b(a="[")] #[i(a="]")] #[b(a="nested") #[i(a="inner")]] end',
  ])(
    "retains child interpolation tokens and coordinates (case %#)",
    (source) => {
      const calls = vi.spyOn(attributes, "readRitualCanonicalAttributes");
      try {
        expect(outcome(source).ok).toBe(true);
        expect(calls.mock.calls.length).toBeGreaterThan(0);
      } finally {
        calls.mockRestore();
      }
      compare(source);
    },
  );

  it("never calls the helper for V1 mode", () => {
    const fast = vi
      .spyOn(attributes, "readRitualCanonicalAttributes")
      .mockImplementation(() => {
        throw new Error("V2-only helper trap");
      });
    expect(
      outcome('note#Upgrade000000001(value="synthetic")/\n', false).ok,
    ).toBe(true);
    expect(fast).not.toHaveBeenCalled();
    expect(outcome('note#Upgrade000000001(value="synthetic")/\n').ok).toBe(
      false,
    );
    expect(fast).toHaveBeenCalled();
  });

  it("takes the fast path for eligible canonical printer attributes", () => {
    let attempts = 0;
    for (const item of golden.cases) {
      const source = printRitualPugV2(parseRitualSemanticV2Json(item.source)!);
      const calls = vi.spyOn(attributes, "readRitualCanonicalAttributes");
      try {
        expect(outcome(source).ok).toBe(true);
        attempts += calls.mock.calls.length;
        expect(
          calls.mock.results.every(
            (result) => result.type === "return" && result.value !== null,
          ),
        ).toBe(true);
      } finally {
        calls.mockRestore();
      }
    }
    expect(attempts).toBeGreaterThan(0);
  });
});
