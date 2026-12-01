// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import dictionary from "magick-data/enochian/dictionary";
import { afterEach, describe, expect, it, vi } from "vitest";
import OtherSpellings, {
  forgetSpellings,
  SPELLINGS_URL,
} from "./OtherSpellings";
import { buildIndex, searchDictionary } from "./search";
import { buildSpellings, spelledAs } from "./spellings";
import { GET } from "./spellings.json/route";

const SPELLINGS = buildSpellings();
const of = (headword: string) =>
  (SPELLINGS[headword] ?? []).map((one) => `${one.from}:${one.form}`);

afterEach(() => {
  cleanup();
  forgetSpellings();
  vi.unstubAllGlobals();
});

describe("other spellings (plan 114, D2)", () => {
  it("gathers the table's forms, the dictated letters and Leitch's, never the headword itself", async () => {
    expect(of("ZOMD")).toEqual([
      "casaubon1659:ZOMDV",
      "dictated:XVDMOZ",
      "leitch:ZOMDUX",
    ]);
    expect(of("CAOSGO")).toEqual(["equinox1912no8:CAOSAGO"]);
    expect(SPELLINGS.ZOMD[0]).toMatchObject({ page: 83, leaf: 176 });
    // Cited by the page of the Enochian, not of the English.
    expect(SPELLINGS.BLIORAX[0]).toMatchObject({ form: "BLIORA", page: 121 });
    expect(SPELLINGS.LIALPRT[0]).toMatchObject({ form: "LALPRT", page: 200 });
    // A dictation of two words, under each, marked as joined.
    expect(SPELLINGS.OS[0]).toMatchObject({ form: "HODNOLSO", joined: true });
    expect(of("LONDOH")).toEqual(["dictated:HODNOLSO"]);
    // Leitch's joins are not spellings; his page is worked out.
    expect(SPELLINGS.CAOSGA.find((one) => one.from === "leitch")).toEqual({
      form: "FCAOSGA",
      from: "leitch",
      page: 243,
      places: [{ key: 4, row: 37 }],
      joined: true,
    });
    for (const [headword, list] of Object.entries(SPELLINGS)) {
      expect(Object.hasOwn(dictionary, headword), headword).toBe(true);
      for (const one of list) expect(one.form, headword).not.toBe(headword);
    }
    // Only 24 dictations are not the word backwards.
    const dictated = Object.values(SPELLINGS)
      .flat()
      .filter((one) => one.from === "dictated")
      .flatMap((one) => one.places.map((p) => `${p.key}.${p.row}`));
    expect(new Set(dictated).size).toBe(24);
    expect(await GET().json()).toEqual(JSON.parse(JSON.stringify(SPELLINGS)));
    // Search names one witness a form: a second would be mislabelled.
    const witnesses = new Map<string, Set<string>>();
    for (const one of Object.values(SPELLINGS).flat())
      witnesses.set(
        one.form,
        (witnesses.get(one.form) ?? new Set()).add(one.from),
      );
    for (const [form, from] of witnesses)
      expect([...from], form).toHaveLength(1);
  });

  it("shows each with its witness, its page and its places, marked as our reading", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === SPELLINGS_URL
          ? Response.json(SPELLINGS)
          : new Response(null, { status: 404 }),
      ),
    );
    render(<OtherSpellings word="ZOMD" />);
    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => li.querySelector("b")?.textContent)).toEqual([
      "ZOMDV",
      "XVDMOZ",
      "ZOMDUX",
    ]);
    const [print, , leitch] = items;
    expect(print.textContent).toContain(
      "Casaubon's print, read as this word (our reading)",
    );
    expect(print.textContent).toContain("Casaubon's V after E.K.'s doubtful X");
    expect(
      within(print).getByRole("link", { name: "Casaubon 1659, p. 83" }),
    ).toBeTruthy();
    expect(
      within(print)
        .getByRole("link", { name: "Key 1, word 65" })
        .getAttribute("href"),
    ).toBe("/enochian/keys#key-1-word-65");
    // Leitch's page, unlinked.
    expect(leitch.textContent).toContain("Leitch, vol. II, p. 529, about");
    expect(within(leitch).getAllByRole("link")).toHaveLength(1);
  });

  it("lets search find a headword by another spelling", () => {
    const index = buildIndex(dictionary, {}, spelledAs(SPELLINGS));
    const found = searchDictionary(index, "caosago").word;
    expect(found[0]).toMatchObject({
      word: "CAOSGO",
      form: "CAOSAGO",
      by: "equinox1912no8",
    });
    // The headword itself first, where the query is one too.
    expect(searchDictionary(index, "ZOMD").word.map((hit) => hit.word)).toEqual(
      ["ZOMD"],
    );
    expect(searchDictionary(index, "ZOMDV").word[0].word).toBe("ZOMD");
  });
});
