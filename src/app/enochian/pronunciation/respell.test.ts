import { describe, expect, it } from "vitest";
import words from "./golden/gd-regardie.json";
import { pronounce } from "./pronounce";
import { ipaTokens, RESPELLING, respell } from "./respell";
import {
  DEE_CONSONANTS,
  DEE_VALUES,
  DEE_WORD_RULES,
  GD,
  STYLES,
} from "./rules";

describe("the respelling", () => {
  it("has a spelling for every value a style can produce", () => {
    const values = [
      ...Object.values(DEE_VALUES).flatMap((table) =>
        Object.values(table).map(([ipa]) => ipa),
      ),
      ...Object.values(DEE_CONSONANTS),
      ...Object.values(DEE_WORD_RULES).flatMap((rule) =>
        rule.sound ? [rule.sound.modern, rule.sound.early] : [],
      ),
      ...Object.values(GD).flatMap((table) => Object.values(table)),
      // Every sound the engine wrote for any word, the literals in pronounce.ts among them.
      ...STYLES.flatMap((style) =>
        Object.keys(words).flatMap((word) =>
          (pronounce(word, style)?.trace ?? []).flatMap((step) =>
            "sound" in step ? [step.sound] : [],
          ),
        ),
      ),
    ];
    const missing = [...new Set(values)].filter(
      (ipa) => ipaTokens(ipa) === null,
    );
    expect(missing).toEqual([]);
    expect(Object.values(RESPELLING).every(Boolean)).toBe(true);
  });

  it("capitalises Dee's stressed syllable and marks none in the GD", () => {
    expect(respell("maː.ˈdrei.aks", "dee-1580s")).toBe("mah-DREI-aks");
    expect(respell("ɡoʊhoʊ", "gd-regardie")).toBe("goh-hoh");
    expect(respell("ɑːm", "dee-modern")).toBe("ahm");
  });

  it("follows the key's special cases", () => {
    // r after a vowel: modern ar/or/ur, the 1580s r always sounded
    expect(respell("bæl.ˈzɑːrdʒ", "dee-modern")).toBe("bal-ZARJ");
    expect(respell("bal.ˈzardʒ", "dee-1580s")).toBe("bal-ZARRJ");
    expect(respell("ˈzʊr.zə", "dee-1580s")).toBe("ZUUR-zuh");
    expect(respell("vɔːrsdʒ", "dee-modern")).toBe("vorsj");
    // eye alone, y after a consonant; hard g before e, i, y is gh
    expect(respell("aɪ.ˈpæ.mɪs", "dee-modern")).toBe("eye-PA-mis");
    expect(respell("meɪ.ˈdraɪ.æks", "dee-modern")).toBe("may-DRY-aks");
    expect(respell("ɡiː", "dee-modern")).toBe("ghee");
    // final CH tch; y before yoo once
    expect(respell("tiː.ˈlɒtʃ", "dee-modern")).toBe("tee-LOTCH");
    expect(respell("ˈjiu.drə", "dee-1580s")).toBe("YOO-druh");
  });

  it("refuses a sound it has no spelling for", () => {
    expect(ipaTokens("ʒ")).toBeNull();
    expect(() => respell("ʒa", "dee-modern")).toThrow();
  });
});
