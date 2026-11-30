import { describe, expect, it } from "vitest";
import dee1580s from "./golden/dee-1580s.json";
import deeModern from "./golden/dee-modern.json";
import gdCrowley from "./golden/gd-crowley.json";
import gdRegardie from "./golden/gd-regardie.json";
import { GOLDEN_REASONS } from "./golden/reasons";
import { pronounce, type Step } from "./pronounce";
import { RULES, type RuleId, STYLES, type StyleId } from "./rules";

const GOLDEN: Record<StyleId, Record<string, string>> = {
  "gd-regardie": gdRegardie,
  "gd-crowley": gdCrowley,
  "dee-modern": deeModern,
  "dee-1580s": dee1580s,
};
const WORDS = Object.keys(gdRegardie);
const read = (word: string, style: StyleId) => {
  const reading = pronounce(word, style);
  if (!reading) throw new Error(`${word} refused`);
  return reading;
};

describe("the engine against the spike's readings", () => {
  it.each(STYLES)(
    "%s equals the fixture except the listed differences",
    (style) => {
      expect(Object.keys(GOLDEN[style]).sort()).toEqual([...WORDS].sort());
      const differ = WORDS.filter(
        (w) => read(w, style).ipa !== GOLDEN[style][w],
      );
      const listed = Object.values(GOLDEN_REASONS)
        .filter((reason) => reason.styles.includes(style))
        .flatMap((reason) => reason.words);
      expect(differ.sort()).toEqual([...new Set(listed)].sort());
    },
  );
});

describe("the trace", () => {
  it.each(STYLES)(
    "%s: the sounds join to the IPA, and every step's rule exists",
    (style) => {
      for (const word of WORDS) {
        const { ipa, trace } = read(word, style);
        const sounds = trace
          .map((step) => ("sound" in step ? step.sound : ""))
          .join("");
        expect(sounds, word).toBe(ipa.replace(/[.ˈ]/g, ""));
        for (const step of trace)
          expect(RULES[step.rule], `${word} ${step.rule}`).toBeTruthy();
      }
    },
  );

  it("covers every letter once, in order", () => {
    for (const style of STYLES)
      for (const word of WORDS) {
        const letters = read(word, style).trace.flatMap((s) =>
          s.kind === "letters" ? [s] : [],
        );
        expect(letters.map((s) => s.letters).join(""), `${word} ${style}`).toBe(
          word.toUpperCase(),
        );
      }
  });

  it("divides and stresses in Dee's styles only", () => {
    const kinds = (style: StyleId) =>
      new Set(read("MADRIAX", style).trace.map((s) => s.kind));
    expect(kinds("dee-1580s")).toEqual(
      new Set(["syllables", "letters", "stress"]),
    );
    expect(kinds("gd-regardie").has("stress")).toBe(false);
    expect(read("MADRIAX", "dee-modern").trace[0]).toEqual({
      kind: "syllables",
      rule: "dee.syllables",
      syllables: ["MA", "DRI", "AX"],
    });
    expect(
      read("OD", "dee-modern").trace.some((s) => s.kind === "stress"),
    ).toBe(false);
  });

  it("names a word rule where Dee's note overrides", () => {
    const ul: Step[] = [...read("UL", "dee-modern").trace];
    expect(ul).toContainEqual({
      kind: "letters",
      at: 0,
      letters: "U",
      sound: "juː",
      rule: "dee.word.ul",
    });
    expect(read("LOHOLO", "dee-1580s").trace.at(-1)).toEqual({
      kind: "stress",
      rule: "dee.word.loholo",
      syllable: 0,
    });
    expect(pronounce("UL", "dee-modern", { wordRules: false })?.ipa).toBe("ʌl");
  });
});

describe("the rules", () => {
  it("each have a name and evidence, and the 1580s cites its witnesses", () => {
    for (const [id, rule] of Object.entries(RULES)) {
      expect(rule.name, id).toBeTruthy();
      expect(rule.evidence.length, id).toBeGreaterThan(0);
    }
    const works = (id: RuleId) =>
      RULES[id].evidence.flatMap((e) =>
        typeof e === "object" && "work" in e ? [e.work] : [],
      );
    expect(works("early.e")).toEqual(["plessow1906", "jespersen1907"]);
    expect(works("dee.i-consonant")).toContain("casaubon1659");
  });

  it("are each used by some word", () => {
    const used = new Set(
      STYLES.flatMap((style) =>
        WORDS.flatMap((w) => read(w, style).trace.map((s) => s.rule)),
      ),
    );
    expect(Object.keys(RULES).filter((id) => !used.has(id as RuleId))).toEqual(
      [],
    );
  });
});

describe("pronounce", () => {
  it("gives the plan's examples", () => {
    const say = (word: string, style: StyleId) => {
      const { ipa, respelling } = read(word, style);
      return `${ipa} ${respelling}`;
    };
    expect(say("TELOCH", "dee-1580s")).toBe("teː.ˈlɔtʃ tay-LOTCH");
    expect(say("MADRIAX", "dee-1580s")).toBe("maː.ˈdrei.aks mah-DREI-aks");
    expect(say("GOHO", "dee-1580s")).toBe("ˈɡɔː.hɔː GAW-haw");
    expect(say("BUSDIR", "dee-1580s")).toBe("bʊs.ˈdɪr buus-DIRR");
    expect(say("TELOCH", "dee-modern")).toBe("tiː.ˈlɒtʃ tee-LOTCH");
    expect(say("OD", "gd-regardie")).toBe("oʊdɑː oh-dah");
    expect(say("OD", "gd-crowley")).toBe("oʊd ohd");
    expect(say("CASARMG", "dee-modern")).toBe("keɪ.ˈsɑːrmdʒ kay-SARMJ");
    expect(say("AG", "dee-modern")).toBe("æɡ ag");
  });

  it("reads every word of A to Z in every style (seeded)", () => {
    let seed = 110;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const letter = () => String.fromCharCode(65 + random(26));
    const words = ["CHLA", "THSA", "SHNA", "WSA", "KW", "W", "SH", "JUYNT"];
    for (let i = 0; i < 3000; i++)
      words.push(Array.from({ length: 1 + random(10) }, letter).join(""));
    for (const word of words)
      for (const style of STYLES)
        expect(pronounce(word, style)?.respelling, word + style).toBeTruthy();
  });

  it("reads any case, and refuses anything but one word of A to Z", () => {
    expect(read("teloch", "dee-modern").ipa).toBe(
      read("TELOCH", "dee-modern").ipa,
    );
    for (const word of ["A-", "TULE ILRO", "", "ÁG", "OD2"])
      for (const style of STYLES)
        expect(pronounce(word, style), word).toBeNull();
  });
});
