import dictionary from "magick-data/enochian/dictionary";
import {
  KEY_SPELLINGS,
  SPELLING_HEADWORDS,
} from "magick-data/enochian/keySpellings";
import keys, { keyVersion } from "magick-data/enochian/keys";
import { describe, expect, it } from "vitest";
import {
  findParts,
  findWord,
  keyHeadwords,
  keyWords,
  spellings,
} from "./keyEntries";
import { headwordsOf } from "./keyPage";

/** Every Keys word's headwords, as the page is sent them. */
const HEADWORDS = keyHeadwords();

describe("the Keys' dictionary entries", () => {
  it("spells a word with U and V both ways, itself first", () => {
    expect(spellings("URBS")).toEqual(["URBS", "VRBS"]);
    expect(spellings("GIUI")).toEqual(["GIUI", "GIVI"]);
    expect(spellings("VAV")).toEqual(["VAV", "UAU"]);
    expect(spellings("OL")).toEqual(["OL"]);
  });

  it("finds a word under the spelling the dictionary files it by", () => {
    expect(findWord(dictionary, "OL")).toBe("OL");
    // U and V are one letter in the sources.
    expect(findWord(dictionary, "URBS")).toBe("VRBS");
    expect(findWord(dictionary, "GIUI")).toBe("GIVI");
    // A hyphen in a key is a reading aid, not part of the word.
    expect(findWord(dictionary, "GRSAM")).toBe("G-RSAM");
    // The three words step 1 added, found exactly.
    for (const word of ["IZAZAZ", "BIAB", "VOMZARG"])
      expect(findWord(dictionary, word), word).toBe(word);
    expect(findWord(dictionary, "NOSUCHWORD")).toBeUndefined();
  });

  it("finds CASARMA, which CASARM's meaning used to carry", () => {
    // `CASARM` is a different word, and its second meaning read
    // "whom, unto whomCASARMA whom" until the two were parted.
    expect(findWord(dictionary, "CASARMA")).toBe("CASARMA");
    expect(dictionary.CASARM.meanings[1].meaning).toBe("whom, unto whom");
    expect(dictionary.CASARMA.meanings.map((one) => one.meaning)).toEqual([
      "whom",
      "whome",
    ]);
  });

  it("prefers an exact key to a normalised one", () => {
    const source = {
      GIUI: { gematria: [], meanings: [], pronounciations: [] },
      GIVI: { gematria: [], meanings: [], pronounciations: [] },
      "G-RSAM": { gematria: [], meanings: [], pronounciations: [] },
      GRSAM: { gematria: [], meanings: [], pronounciations: [] },
    };
    expect(findWord(source, "GIUI")).toBe("GIUI");
    expect(findWord(source, "GRSAM")).toBe("GRSAM");
    // The first key that strips to it wins, which is the file's own order.
    expect(findWord({ "A-B": source.GIUI, "AB-": source.GIVI }, "AB")).toBe(
      "A-B",
    );
    // A trailing hyphen marks an affix (`MEL-`, `PINZU-`), never a word.
    expect(findWord({ "MEL-": source.GIUI }, "MEL")).toBeUndefined();
  });

  it("maps only the words that are not their own headword", () => {
    const source = { VRBS: {}, OL: {} };
    const sent = keyHeadwords(["URBS", "MISSING", "OL"], source);
    expect(sent).toEqual({ URBS: ["VRBS"], MISSING: [] });
    // The browser reads a word missing from it as its own headword.
    expect(["URBS", "MISSING", "OL"].map((w) => headwordsOf(sent, w))).toEqual([
      ["VRBS"],
      [],
      ["OL"],
    ]);
  });

  it("finds a word as two entries when it is not one", () => {
    const entry = { gematria: [], meanings: [], pronounciations: [] };
    const source = { NOR: entry, MOLAP: entry, NORMO: entry, LA: entry };
    expect(findParts(source, "NORMOLAP")).toEqual(["NOR", "MOLAP"]);
    // The longest first part that leaves a word.
    expect(findParts({ ...source, LAP: entry }, "NORMOLAP")).toEqual([
      "NORMO",
      "LAP",
    ]);
    // The whole word first, and U for V in each part.
    expect(findParts({ ...source, NORMOLAP: entry }, "NORMOLAP")).toEqual([
      "NORMOLAP",
    ]);
    expect(findParts({ NOR: entry, QVASAHI: entry }, "NORQUASAHI")).toEqual([
      "NOR",
      "QVASAHI",
    ]);
    // Never a part of one letter, nor three parts: the table has those.
    expect(
      findParts({ DS: entry, I: entry }, "DSI", undefined, new Map()),
    ).toBeUndefined();
    expect(findParts({ DS: entry, I: entry }, "DSI")).toEqual(["DS", "I"]);
    expect(findParts({ AB: entry, CD: entry, EF: entry }, "ABCDEF")).toBe(
      undefined,
    );
    expect(keyHeadwords(["NORMOLAP"], source)).toEqual({
      NORMOLAP: ["NOR", "MOLAP"],
    });
  });

  it("files every word of the Keys under a headword, or lists it in the table", () => {
    const words = keyWords();
    expect(words).toContain("OL");
    for (const word of words)
      for (const headword of HEADWORDS[word] ?? [word])
        expect(Object.hasOwn(dictionary, headword), word).toBe(true);
    // A word with none is in the table, with its reason.
    const none = words.filter((word) => HEADWORDS[word]?.length === 0);
    for (const word of none)
      expect(SPELLING_HEADWORDS.get(word), word).toEqual([]);
    expect(Object.keys(dictionary).length).toBe(1917);
  });

  it("finds these words, and only these, as two entries", () => {
    // Pinned so that a change to the data or the lookup shows here.
    // By the rules: the table's joins are its own.
    const split = Object.entries(HEADWORDS)
      .filter(
        ([word, parts]) => parts.length > 1 && !SPELLING_HEADWORDS.has(word),
      )
      .map(([word, parts]) => `${word}=${parts.join("+")}`);
    expect(split).toEqual([
      "TAGE=TA+GE",
      "THILNOS=THILN+OS",
      "VIVDIV=VIV+DIV",
      "TALO=TA+LO",
      "NORQVASAHI=NOR+QUASAHI",
      "NORMOLAP=NOR+MOLAP",
      "TAQANIS=TA+QANIS",
      "TABLIOR=TA+BLIOR",
      "NAZARTH=NAZ+ARTH",
      "TAUIU=TA+VIV",
      "CHISTA=CHIS+TA",
      "ARCAOSGI=AR+CAOSGI",
      "TAVIV=TA+VIV",
      "CORSTA=CORS+TA",
      "VAULZIRN=VAUL+ZIRN",
      "TOLHAMI=TOL+HAMI",
      "OTHILRIT=OTHIL+RIT",
      "BAZMELO=BAZME+LO",
      "NAZAVABH=NAZ+AVABH",
      "DSABRAMG=DS+ABRAMG",
      "GOHOIAD=GOHO+IAD",
      "TALOLCIS=TA+LOLCIS",
      "DSPAAOX=DS+PAAOX",
      "DSCHIS=DS+CHIS",
      "OISALMAN=OI+SALMAN",
      "DSBRIN=DS+BRIN",
      "CHISHOLQ=CHIS+HOLQ",
      "LASOLLOR=LAS+OLLOR",
      "IADBALTOH=IAD+BALTOH",
      "UNALCHIS=UNAL+CHIS",
      "PAGEIP=PAGE+IP",
      "LONSHITOX=LONSHI+TOX",
      "SABAOOAONA=SABA+OOAONA",
      "BUSDIRTILB=BUSDIR+TILB",
      "ELZAPTILB=ELZAP+TILB",
      "AGTOLTORN=AG+TOLTORN",
      "OMPTILB=OMP+TILB",
      "OLCORDZIZ=OL+CORDZIZ",
      "CACOCASB=CA+COCASB",
      "ARTABAS=AR+TABAS",
      "ARCOAZIOR=AR+COAZIOR",
    ]);
    for (const { form, headwords } of KEY_SPELLINGS)
      if (!headwords.length)
        expect(findParts(dictionary, form), form).toBeUndefined();
  });

  it("takes the words from the Keys, by Dee's spelling, once each", () => {
    const words = keyWords();
    expect(new Set(words).size).toBe(words.length);
    // The first word Dee's version has, in the first Key.
    const dee = keyVersion(keys[0])?.find((word) => word.lookup)?.lookup;
    expect(dee).toBeTruthy();
    expect(words[0]).toBe(dee);
    // The Golden Dawn's forms are never looked up.
    expect(
      keyWords([
        {
          key: 1,
          sources: [],
          checked: { works: [], covered: [], notCovered: [] },
          rows: [
            {
              english: "I",
              readings: {
                casaubon1659: { word: "OL" },
                equinox1912no8: { word: "Ol" },
              },
            },
            { english: "and", readings: {} },
          ],
        },
      ]),
    ).toEqual(["OL"]);
  });

  it("looks up every Aethyr's name on Key 19", () => {
    const call = {
      key: 19,
      sources: [],
      checked: { works: [], covered: [], notCovered: [] },
      rows: [
        {
          english: "in the {ordinal} aire",
          readings: {
            casaubon1659: { word: "LIL" },
            equinox1912no8: { word: "LIL" },
          },
          slot: "aethyr" as const,
        },
        {
          english: "the second",
          readings: {
            casaubon1659: { word: "IDOIGO" },
            equinox1912no8: { word: "Idoigo" },
          },
          slot: "idoigo" as const,
        },
      ],
    };
    const table = ["LIL", "ARN"].map((name, index) => ({
      n: index + 1,
      readings: { equinox1912no8: name },
      sources: [],
    }));
    expect(keyWords([call], table)).toEqual(["LIL", "IDOIGO", "ARN"]);
    expect(keyWords([call], [])).toEqual(["LIL", "IDOIGO"]);
  });
});
