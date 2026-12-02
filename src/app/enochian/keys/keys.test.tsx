import {
  type Aethyr,
  type EnochianKey,
  keyByNumber,
} from "magick-data/enochian/keys";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { keysLink } from "../dictionary/entryHref";
import { keyElsewhere, keyView } from "./keyEntries";
import { type PageHeadwords, pageAethyrs, pageKey } from "./keyPage";
import KeyView, {
  type EnochianLang,
  KeyContext,
  KeyText,
  placeHash,
  shownWords,
} from "./keys";

/** Every word its own headword. */
const NONE: PageHeadwords = {};

/** The text of server HTML, tags dropped. */
const text = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

/** A Key with both versions and each kind of Golden Dawn row. */
const KEY: EnochianKey = {
  key: 4,
  sources: [{ work: "casaubon1659", page: 109, leaf: 198 }],
  checked: {
    date: "2026-11-10",
    works: ["casaubon1659", "equinox1912no8"],
    covered: ["enochian", "english", "gd"],
    notCovered: ["a second reading"],
  },
  rows: [
    {
      english: "which is",
      readings: {
        casaubon1659: { word: "DSI" },
        equinox1912no8: { word: "das" },
      },
    },
    {
      english: "and",
      readings: {
        casaubon1659: { word: "OD" },
        equinox1912no8: { marker: "joined" },
      },
    },
    {
      english: "And",
      readings: {
        casaubon1659: { word: "OD" },
        equinox1912no8: { marker: "absent" },
      },
    },
    {
      english: "the sons of men",
      readings: {
        casaubon1659: { word: "NORMOLAP" },
        equinox1912no8: { word: "nor-mo-lapi" },
      },
      uncertain: true,
      note: "a doubtful letter, p.109",
    },
  ],
};

/** Key 19 in small. */
const CALL: EnochianKey = {
  key: 19,
  sources: [{ work: "casaubon1659", page: 201 }],
  checked: { works: [], covered: [], notCovered: ["x"] },
  rows: [
    {
      english: "in the {ordinal} aire",
      readings: {
        casaubon1659: { word: "LIL" },
        equinox1912no8: { word: "LIL" },
      },
      slot: "aethyr",
    },
  ],
};

const AETHYRS: Aethyr[] = [1, 2].map((n) => ({
  n,
  readings: { equinox1912no8: n === 1 ? "LIL" : "ARN" },
  sources: [{ work: "equinox1912no8", page: 125 }],
}));

const renderKeyText = (
  key: EnochianKey,
  lang: EnochianLang,
  version: "dee" | "gd",
  aethyr = 1,
) =>
  text(
    renderToString(
      <KeyText
        words={shownWords(pageKey(key, AETHYRS), version, aethyr)}
        keyNumber={key.key}
        lang={lang}
        enochianFont={false}
        open={null}
        marked={null}
        onOpen={() => {}}
      />,
    ),
  );

describe("a Key's page", () => {
  it("shows its Key, in English, with the controls", () => {
    const first = keyByNumber(1)!;
    const view = keyView(first);
    const html = renderToString(<KeyView {...view} />);
    expect(html).toContain('name="keys-language"');
    expect(text(html)).toContain(view.pageKey.words[0].english);
  });

  it("opens in English, with only the view to choose", () => {
    // The version, pronunciation, differences and letters change only the
    // Enochian, so they show with it (the interaction tests choose it).
    const html = renderToString(
      <KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={NONE} />,
    );
    expect(html).toContain('name="keys-language"');
    for (const control of ["aria-pressed", 'id="key-say"', "key-switch"])
      expect(html).not.toContain(control);
  });

  it("offers the Aethyrs on Key 19 only", () => {
    const html = renderToString(
      <KeyView
        pageKey={pageKey(CALL, AETHYRS)}
        aethyrs={pageAethyrs(AETHYRS)}
        headwords={NONE}
      />,
    );
    const shown = text(html);
    expect(html).toContain('id="aethyr-select"');
    expect(html).toContain('id="aethyr-select-label"');
    expect(shown).toContain("1 LIL");
    expect(shown).toContain("Calls, 19 to 48");
    expect(shown).toContain("in the first aire");
    const without = renderToString(
      <KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={NONE} />,
    );
    expect(without).not.toContain('id="aethyr-select"');
  });

  it("shows each view in Dee's version", () => {
    expect(renderKeyText(KEY, "english", "dee")).toBe(
      " which is and And the sons of men ",
    );
    expect(renderKeyText(KEY, "enochian", "dee")).toBe(" DSI OD OD NORMOLAP ");
    const both = renderKeyText(KEY, "both", "dee");
    expect(both).toContain("4.1 DSI which is");
    expect(both).toContain("4.4 NORMOLAP the sons of men");
  });

  it("shows the Golden Dawn's forms, and says why a row has none", () => {
    // Dee's English in both versions.
    expect(renderKeyText(KEY, "english", "gd")).toBe(
      " which is and And the sons of men ",
    );
    // A joined or absent word is not said.
    expect(renderKeyText(KEY, "enochian", "gd")).toBe(" das nor-mo-lapi ");
    const both = renderKeyText(KEY, "both", "gd");
    expect(both).toContain("4.1 das which is");
    expect(both).toContain("4.2 (joined to the word before) and");
    expect(both).toContain("4.3 (not in this version) And");
  });

  it("shows a word given but not spoken as a gap", () => {
    const unspoken: EnochianKey = {
      ...KEY,
      rows: [
        KEY.rows[0],
        {
          english: "beginning",
          englishSplit: true,
          readings: { casaubon1659: { word: "" } },
          unspoken: true,
          note: "not printed: hummed",
        },
      ],
    };
    expect(renderKeyText(unspoken, "enochian", "dee")).toBe(" DSI ");
    expect(renderKeyText(unspoken, "both", "dee")).toContain(
      "4.2 (not spoken) beginning",
    );
  });

  it("draws the Enochian letters right to left, at the table column's end", () => {
    const html = (lang: EnochianLang, enochianFont: boolean) =>
      renderToString(
        <KeyText
          words={shownWords(pageKey(KEY), "dee", 1)}
          keyNumber={4}
          lang={lang}
          enochianFont={enochianFont}
          open={null}
          marked={null}
          onOpen={() => {}}
        />,
      );
    // The words' buttons draw right to left (`.key-letters .key-word`):
    // the cell or the text is marked, and the table's cell takes only the
    // face, so its direction stays the page's and the column ends align.
    const both = html("both", true);
    expect(both).toContain(
      'class="key-enochian key-letters" style="font-family:',
    );
    expect(both).not.toMatch(/<td[^>]*style="[^"]*direction/);
    expect(html("enochian", true)).toContain('class="key-text key-letters"');
    // In the Latin letters, neither.
    expect(html("both", false)).not.toContain("key-letters");
    expect(html("enochian", false)).not.toContain("key-letters");
  });

  it("marks an uncertain word, its note in the popup", () => {
    const html = renderToString(
      <KeyText
        words={shownWords(pageKey(KEY), "dee", 1)}
        keyNumber={4}
        lang="enochian"
        enochianFont={false}
        open={null}
        marked={null}
        onOpen={() => {}}
      />,
    );
    expect(html).toContain('data-uncertain="" title="Uncertain reading"');
    // Notes are the popup's: none in the text, and no style per word.
    expect(html).not.toContain("a doubtful letter");
    expect(html).not.toMatch(/<button[^>]*style=/);
    expect(html.match(/class="key-word"/g)).toHaveLength(4);
    // Each word is a button that opens a dialog, so the keyboard reaches it.
    expect(html.match(/<button type="button"/g)).toHaveLength(4);
    expect(
      html.match(/aria-haspopup="dialog" aria-expanded="false"/g),
    ).toHaveLength(4);
    expect(html).not.toContain("aria-pressed");
  });

  it("fills Key 19 for the Aethyr chosen", () => {
    expect(renderKeyText(CALL, "both", "dee", 2)).toContain(
      "19.1 ARN in the second aire",
    );
    expect(renderKeyText(CALL, "enochian", "gd", 2)).toBe(" ARN ");
  });
});

describe("the popup's header (plan 114, D3)", () => {
  const words = shownWords(pageKey(KEY), "gd", 1);
  const header = (
    index: number,
    headwords: string[],
    place: { key: number; row: number; aethyr?: number } = {
      key: 4,
      row: index + 1,
    },
  ) =>
    text(
      renderToString(
        <KeyContext
          place={place}
          word={words[index]}
          gd
          headwords={headwords}
        />,
      ),
    );

  it("gives the place, the version, Dee's English and the Golden Dawn's form", () => {
    const shown = header(0, ["DS", "I"]);
    expect(shown).toContain("Key 4, word 1 · The Golden Dawn's version");
    expect(shown).toContain("“which is” Dee's English");
    expect(shown).toContain("The Golden Dawn reads das.");
    expect(shown).toContain("DSI, read as two words: DS and I (our reading).");
  });

  it("names the headword a spelling is filed under, and the note always", () => {
    const shown = header(3, ["NOR"]);
    expect(shown).toContain("NORMOLAP, read as NOR (our reading).");
    expect(shown).toContain("Uncertain reading.");
    expect(shown).toContain("a doubtful letter, p.109");
    // Its own headword, or none: nothing to say of it here.
    expect(header(3, ["NORMOLAP"])).not.toContain("read as");
    expect(header(3, [])).not.toContain("read as");
  });

  it("says in a plain line each way the witnesses differ (plan 115, D5)", () => {
    const shown = text(
      renderToString(
        <KeyContext
          place={{ key: 4, row: 3 }}
          word={words[2]}
          gd
          headwords={[]}
          difference={{ of: ["damaged", "absent"], printed: "O." }}
        />,
      ),
    );
    expect(shown).toContain(
      "Damaged or misprinted in Casaubon's print, which reads “O.”.",
    );
    expect(shown).toContain("Left out by the Golden Dawn.");
  });

  it("names Key 19 by its Aethyr's Call", () => {
    expect(header(3, [], { key: 19, row: 4, aethyr: 3 })).toContain(
      "Key 19, the Call of Aethyr 3, word 4",
    );
  });
});

describe("words the page has no Enochian for", () => {
  /** A Key with a row not yet read, and one Casaubon's print lost. */
  const PARTLY: EnochianKey = {
    key: 14,
    sources: [{ work: "casaubon1659", page: 133 }],
    checked: { works: [], covered: [], notCovered: ["x"] },
    rows: [
      { english: "O you sons of fury", readings: {} },
      {
        english: "the daughters",
        readings: { equinox1912no8: { word: "Noromi baghie" } },
        notInCasaubon: true,
        note: "lost in Casaubon's print",
      },
    ],
  };

  it("shows a placeholder, not an empty button, for a row with none", () => {
    const html = renderToString(
      <KeyText
        words={shownWords(pageKey(PARTLY), "dee", 1)}
        keyNumber={14}
        lang="both"
        enochianFont={false}
        open={null}
        marked={null}
        onOpen={() => {}}
      />,
    );
    expect(text(html)).toContain("14.1 (no Enochian yet) O you sons of fury");
    // One button, the word that has a form; none left empty.
    expect(html.match(/<button[^>]*>/g)).toHaveLength(1);
    expect(html).not.toMatch(/<button[^>]*><\/button>/);
  });

  it("marks Crowley's form standing in for Casaubon's", () => {
    const [, lost] = shownWords(pageKey(PARTLY), "dee", 1);
    expect(lost).toMatchObject({
      word: "Noromi baghie",
      lookup: "NOROMIBAGHIE",
      from: "equinox1912no8",
    });
    const shown = text(
      renderToString(
        <KeyContext
          place={{ key: 14, row: 2 }}
          word={lost}
          gd={false}
          headwords={[]}
        />,
      ),
    );
    expect(shown).toContain(
      "Crowley's form, from The Equinox: not in Casaubon's print.",
    );
    expect(shown).toContain("lost in Casaubon's print");
  });

  it("shows Crowley's form in italic where it stands in, in each view", () => {
    const render = (lang: EnochianLang, version: "dee" | "gd") =>
      renderToString(
        <KeyText
          words={shownWords(pageKey(PARTLY), version, 1)}
          keyNumber={14}
          lang={lang}
          enochianFont={false}
          open={null}
          marked={null}
          onOpen={() => {}}
        />,
      );
    const marked =
      /<button[^>]*data-crowley=""[^>]*title="Crowley&#x27;s form: not in Casaubon&#x27;s print"[^>]*>Noromi baghie</;
    expect(render("enochian", "dee")).toMatch(marked);
    expect(render("both", "dee")).toMatch(marked);
    // The English is Casaubon's, so nothing there is Crowley's.
    expect(render("english", "dee")).not.toContain("data-crowley");
  });
});

describe("Key 19's words by Aethyr", () => {
  it("replaces a word whole, so nothing of the first Aethyr's stays", () => {
    // The first Aethyr's name is Crowley's (`from`); the second's is Dee's.
    const lost: EnochianKey = {
      ...CALL,
      rows: [
        {
          english: "in the {ordinal} aire",
          readings: { equinox1912no8: { word: "LIL" } },
          notInCasaubon: true,
          slot: "aethyr",
        },
      ],
    };
    const table: Aethyr[] = [
      { n: 1, readings: { equinox1912no8: "LIL" }, sources: [] },
      {
        n: 2,
        readings: { casaubon1659: "Arn", equinox1912no8: "ARN" },
        sources: [],
      },
    ];
    const page = pageKey(
      {
        ...lost,
        rows: [
          ...lost.rows,
          { english: "are", readings: { casaubon1659: { word: "CHIS" } } },
        ],
      },
      table,
    );
    // Only the words that change are sent.
    expect(Object.keys(page.aethyrs?.[2].dee ?? {})).toEqual(["0"]);
    expect(page.words[0].from).toBe("equinox1912no8");
    // Whole, and without a lookup that is the word itself.
    expect(page.aethyrs?.[2].dee[0]).toEqual({
      word: "ARN",
      english: "in the second aire",
    });
    const [second] = shownWords(page, "dee", 2);
    expect(second.word).toBe("ARN");
    expect(second.from).toBeUndefined();
  });
});

describe("what the page sends", () => {
  it("leaves out a lookup that is the word, and empty fields", () => {
    const page = pageKey(KEY);
    expect(page.words[0]).toEqual({ word: "DSI", english: "which is" });
    // A Golden Dawn word without a form is its marker alone.
    expect(page.gd?.[1]).toEqual({ marker: "joined" });
    // Dee's note is not sent again with the Golden Dawn's word.
    expect(page.words[3].note).toBe("a doubtful letter, p.109");
    expect(page.gd?.[3]).toEqual({ word: "nor-mo-lapi" });
  });

  it("cites Crowley's form where it stands in, by its row's page", () => {
    const lost: EnochianKey = {
      ...KEY,
      rows: [
        {
          english: "the daughters",
          readings: { equinox1912no8: { word: "Noromi" } },
          notInCasaubon: true,
          sources: [
            { work: "equinox1912no8", page: 120, leaf: 150, field: "gd" },
          ],
        },
      ],
    };
    expect(pageKey(lost).words[0].cite).toEqual({ page: 120, leaf: 150 });
    expect(pageKey(KEY).words[0].cite).toBeUndefined();
  });
});

describe("links to a place in the Keys (plan 115, D2)", () => {
  it("go to the Key's page and the word, on Key 19 with its Aethyr", () => {
    expect(keysLink({ key: 7, row: 12 })).toBe("/enochian/keys/7#word-12");
    expect(keysLink({ key: 19, row: 4, aethyr: 3 })).toBe(
      "/enochian/keys/19#aethyr-3-word-4",
    );
  });

  it("are the hash alone on the Key shown, else the other Key's page", () => {
    expect(placeHash({ key: 4, row: 2 }, 4)).toBe("#word-2");
    expect(placeHash({ key: 7, row: 2 }, 4)).toBe("/enochian/keys/7#word-2");
  });

  it("find a word's places in every Key, Key 19 once", () => {
    const places = keyElsewhere(["OD"]).OD;
    expect(places.length).toBeGreaterThan(10);
    expect(new Set(places.map((one) => one.key)).size).toBeGreaterThan(5);
    expect(keyElsewhere(["NOT-A-WORD"])).toEqual({});
  });
});
