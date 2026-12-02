import dictionary from "magick-data/enochian/dictionary";
import { describe, expect, it } from "vitest";
import { pronounce } from "../pronunciation/pronounce.ts";
import { buildKeysTable } from "./keysTable.ts";
import { createTranslator } from "./lookup.ts";
import {
  cappedCount,
  movedEnglish,
  respellRun,
  respellWord,
  shownEnglish,
} from "./shown.ts";
import {
  GAP_SHOWN,
  movedLatin,
  shownLatin,
  shownScript,
  spokenRun,
} from "./spoken.ts";
import { firstWords } from "./tokens.ts";

const translator = createTranslator(buildKeysTable(), dictionary);

describe("the output box's Latin and script lines", () => {
  it("joins the forms with the speaker's pauses, a gap as its English in quotes and a chip left out", () => {
    const text = "light of master, and fire";
    const result = translator.toEnochian(text);
    expect(shownLatin(result)).toBe("OLPIRT ‘master’, OD PRGE");
    // The script can't draw English: the gap is "…" there.
    expect(shownScript(result)).toBe(`OLPIRT ${GAP_SHOWN}, OD PRGE`);
    // The speaker says the same words, the gap a comma.
    expect(spokenRun(result, text)?.text).toBe("OLPIRT, OD PRGE");
  });

  it("quotes a gap's English as typed", () => {
    const result = translator.toEnochian("Light of MASTER");
    expect(shownLatin(result)).toBe("OLPIRT ‘MASTER’");
  });

  it("is empty with every word left out by rule", () => {
    expect(shownLatin(translator.toEnochian("the"))).toBe("");
    expect(shownScript(translator.toEnochian("the"))).toBe("");
  });

  it('keeps a full stop after a quoted gap, and shows one after "…" as a space', () => {
    const result = translator.toEnochian("light of master. And fire");
    expect(shownLatin(result)).toBe("OLPIRT ‘master’. OD PRGE");
    expect(shownScript(result)).toBe(`OLPIRT ${GAP_SHOWN} OD PRGE`);
  });
});

describe("what the swap moves into the box", () => {
  it("leaves English into Enochian's gaps out, keeping the pauses", () => {
    expect(movedLatin(translator.toEnochian("light of master, and fire"))).toBe(
      "OLPIRT, OD PRGE",
    );
    expect(movedLatin(translator.toEnochian("light of master. And fire"))).toBe(
      "OLPIRT. OD PRGE",
    );
    // A gap first: its pause goes with it, as nothing comes before.
    expect(movedLatin(translator.toEnochian("master, and fire"))).toBe(
      "OD PRGE",
    );
    expect(movedLatin(translator.toEnochian("the"))).toBe("");
  });

  it("keeps the reader's word for one not in our data, and drops one with no English", () => {
    const text = "torzu gohe L";
    const result = translator.toEnglish(text);
    expect(shownEnglish(result, text)).toBe("Arise [gohe?] of the first");
    expect(movedEnglish(result, text)).toBe("Arise gohe of the first");
    // PLOSI is a word we have, with no meaning known.
    const unknown = "torzu, PLOSI L.";
    const read = translator.toEnglish(unknown);
    expect(shownEnglish(read, unknown)).toBe(
      "Arise, (meaning unknown) of the first.",
    );
    expect(movedEnglish(read, unknown)).toBe("Arise, of the first.");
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
