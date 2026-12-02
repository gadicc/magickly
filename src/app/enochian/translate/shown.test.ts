import dictionary from "magick-data/enochian/dictionary";
import { describe, expect, it } from "vitest";
import { pronounce } from "../pronunciation/pronounce.ts";
import { buildKeysTable } from "./keysTable.ts";
import { createTranslator } from "./lookup.ts";
import { cappedCount, respellRun, respellWord, shownEnglish } from "./shown.ts";
import { GAP_SHOWN, shownLatin, spokenRun } from "./spoken.ts";
import { firstWords } from "./tokens.ts";

const translator = createTranslator(buildKeysTable(), dictionary);

describe("the output box's Latin line", () => {
  it("joins the forms with the speaker's pauses, a gap shown and a chip left out", () => {
    const text = "light of master, and fire";
    const result = translator.toEnochian(text);
    expect(shownLatin(result)).toBe(`OLPIRT ${GAP_SHOWN}, OD PRGE`);
    // The speaker says the same words, the gap a comma.
    expect(spokenRun(result, text)?.text).toBe("OLPIRT, OD PRGE");
  });

  it("is empty with every word left out by rule", () => {
    expect(shownLatin(translator.toEnochian("the"))).toBe("");
  });
});

describe("respellings", () => {
  it("respell a run with its own marks, in the style", () => {
    const text = "I reign over you, says the God of justice.";
    const run = spokenRun(translator.toEnochian(text), text)?.run;
    if (!run) throw new Error("no run");
    expect(respellRun(run, "gd-regardie")).toBe(
      "ohl soh-noof voh-ray-sah-jee, goh-hoh ee-ah-dah bah-lah-tah",
    );
    expect(respellRun(run, "dee-modern")).toContain(
      pronounce("SONF", "dee-modern")?.respelling,
    );
  });

  it("respell each run of letters in a word, and nothing for none", () => {
    expect(respellWord("Z-OL", "gd-regardie")).toBe(
      `${pronounce("Z", "gd-regardie")?.respelling} ${pronounce("OL", "gd-regardie")?.respelling}`,
    );
    expect(respellWord("123", "gd-regardie")).toBe("");
  });
});

describe("the output box's English line", () => {
  it("joins the first readings with the reader's punctuation", () => {
    const text = "Micma, goho Piad, zir comselh";
    expect(shownEnglish(translator.toEnglish(text), text)).toBe(
      "behold, saith your God, I am a Circle",
    );
  });

  it("keeps a closing mark, and marks a word not in our data", () => {
    const text = "OL SONF VORSG. SALMANX?";
    expect(shownEnglish(translator.toEnglish(text), text)).toBe(
      "I Raign over you. [SALMANX?]?",
    );
  });
});

describe("the input box's count", () => {
  it("counts as the cap does", () => {
    for (const text of [
      "",
      "fire, and light!",
      "I'm 3 words? 123",
      "naïve café — שלום",
    ]) {
      const count = cappedCount(text);
      expect(firstWords(text, count).cut).toBe(false);
      if (count) expect(firstWords(text, count - 1).cut).toBe(true);
    }
    expect(cappedCount("fire, and light!")).toBe(3);
  });
});
