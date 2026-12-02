import dictionary from "magick-data/enochian/dictionary";
import { describe, expect, it } from "vitest";
import { buildKeysTable } from "./keysTable.ts";
import { createTranslator, type EnochianToken } from "./lookup.ts";
import { parseRun } from "./speak/run.ts";
import { letterWords, type Spoken, spokenRun } from "./spoken.ts";

const translator = createTranslator(buildKeysTable(), dictionary);

const base = (span: [number, number], pause?: "." | ",") => ({
  english: "",
  words: [],
  span,
  ...(pause ? { pause } : {}),
});
const form = (
  shown: string,
  span: [number, number],
  pause?: "." | ",",
  entries: string[] = [],
): EnochianToken => ({
  kind: "form",
  ...base(span, pause),
  form: shown,
  entries,
  source: { kind: "keys", rows: [] },
  chips: [],
  alternatives: [],
});
const chip = (span: [number, number], pause?: "." | ","): EnochianToken => ({
  kind: "chip",
  ...base(span, pause),
  rule: "G4",
});
const gap = (span: [number, number], pause?: "." | ","): EnochianToken => ({
  kind: "gap",
  ...base(span, pause),
  nearest: [],
  chips: [],
});
/** The run of hand-made tiles, its text checked against the route's grammar. */
function tiles(...tokens: EnochianToken[]): Spoken | undefined {
  return checked(spokenRun({ input: "english", tokens }, ""));
}
function checked(spoken: Spoken | undefined) {
  if (spoken) expect(parseRun(spoken.text)).toEqual(spoken.run);
  return spoken;
}
const enochian = (text: string) =>
  checked(spokenRun(translator.toEnglish(text), text));
const english = (text: string) =>
  checked(spokenRun(translator.toEnochian(text), text));

describe("English into Enochian (plan 116, §2)", () => {
  it("says each form tile in order: chips silent, a gap a comma", () => {
    expect(
      tiles(
        form("OL", [0, 1]),
        chip([1, 2]),
        form("LUCIFTIAS", [2, 3], "."),
        form("IAD", [3, 4]),
        gap([4, 5]),
        form("BALT", [5, 6]),
      )?.text,
    ).toBe("OL LUCIFTIAS. IAD, BALT");
  });

  it("takes the text's pauses, and none from inside a reordered group", () => {
    // "saw, his, son came": the possessive moved after its noun.
    const group = (first?: ",") =>
      tiles(
        form("SAW", [0, 1], first),
        form("SON", [2, 3]),
        form("HIS", [1, 2], ","),
        form("CAME", [3, 4]),
      )?.text;
    expect(group()).toBe("SAW SON HIS CAME");
    expect(group(",")).toBe("SAW, SON HIS CAME");
    // A full stop outweighs a gap's comma; a gap at either end says nothing.
    expect(
      tiles(
        gap([0, 1]),
        form("OL", [1, 2], "."),
        gap([2, 3]),
        form("I", [3, 4]),
        gap([4, 5]),
      )?.text,
    ).toBe("OL. I");
  });

  it("reads the lookup's own tiles", () => {
    expect(english("his son came")?.text).toBe("NOR TOX NIIS");
    expect(english("The light, of God. I am")?.text).toMatch(
      /^\S+, \S+\. \S+$/,
    );
  });

  it("finds the text's pauses past contractions", () => {
    // it is light | god's house | i can not | go: commas after 3 and 8
    // words, a full stop after 5.
    const pauses = translator
      .toEnochian("It's light, God's house. I can't, go")
      .tokens.filter((token) => token.pause)
      .map((token) => [token.span[1], token.pause]);
    expect(new Map(pauses as [number, string][])).toEqual(
      new Map([
        [3, ","],
        [5, "."],
        [8, ","],
      ]),
    );
  });

  it("makes letters as the route reads them", () => {
    expect(letterWords("Z-OL")).toEqual(["Z", "OL"]);
    expect(letterWords("Äb")).toEqual(["AB"]);
    expect(letterWords("123 שלום")).toEqual([]);
    expect(letterWords("a".repeat(30))).toEqual(["A".repeat(24), "AAAAAA"]);
    expect(tiles(form("Z-OL", [0, 1]), form("12", [1, 2]))?.text).toBe("Z OL");
  });

  it("has nothing to say for a result with no word of A–Z", () => {
    expect(tiles(gap([0, 1]), chip([1, 2]), gap([2, 3]))).toBeUndefined();
    expect(tiles()).toBeUndefined();
  });
});

describe("Enochian into English (plan 116, §2)", () => {
  it("says the reader's words as typed, with the text's pauses", () => {
    expect(enochian("adgt upaah; zong! om\nFAAIP sald")?.text).toBe(
      "ADGT UPAAH, ZONG. OM. FAAIP SALD",
    );
    expect(enochian("TULE ILRO")?.words).toBe(2);
    expect(enochian("?")).toBeUndefined();
  });
});

describe("the cap and the units (§4, §5)", () => {
  const many = (n: number) =>
    tiles(
      ...Array.from({ length: n }, (_, at) => form("OL", [at, at + 1])),
    ) as Spoken;

  it("reads the first 200 words, and says it cut", () => {
    expect(many(200)).toMatchObject({ words: 200, cut: false });
    expect(many(201)).toMatchObject({ words: 200, cut: true });
    expect(many(201).run.words).toHaveLength(200);
  });

  it("uses one unit, plus one per 25 words", () => {
    expect([1, 25, 26, 86, 200].map((n) => many(n).units)).toEqual([
      1, 2, 2, 4, 9,
    ]);
  });
});

describe("a single dictionary word (§4)", () => {
  it("goes to the say route when spelled as its key", () => {
    expect(enochian("fatesged")?.key).toBe("fatesged");
    expect(enochian("FATESGED")?.key).toBe("fatesged");
    expect(tiles(form("FATESGED", [0, 1], undefined, ["fatesged"]))?.key).toBe(
      "fatesged",
    );
  });

  it("goes by the counted route when spelled otherwise, or not a headword", () => {
    const other = translator.toEnglish("LVTVDAH");
    expect(other.tokens[0].readings[0]?.words[0].entries).toContain("lutudah");
    expect(spokenRun(other, "LVTVDAH")?.key).toBeUndefined();
    expect(enochian("FETHARZI")?.key).toBeUndefined();
    // Two words are never the free word.
    expect(enochian("fatesged fatesged")?.key).toBeUndefined();
  });
});
