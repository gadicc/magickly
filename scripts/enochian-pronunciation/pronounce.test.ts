import { describe, expect, it } from "vitest";
import { pronounce } from "../../src/app/enochian/pronunciation/pronounce";
import { keyRows, run, UsageError } from "./pronounce";

describe("pnpm enochian:pronounce", () => {
  it("reads words in every style, with the trace", () => {
    const out = JSON.parse(run(["--json", "OD", "A-"]));
    expect(Object.keys(out.OD)).toEqual([
      "gd-regardie",
      "gd-crowley",
      "dee-modern",
      "dee-1580s",
    ]);
    expect(out.OD["gd-regardie"]).toEqual(
      JSON.parse(JSON.stringify(pronounce("OD", "gd-regardie"))),
    );
    expect(out.OD["gd-regardie"].trace.at(-1)).toMatchObject({
      kind: "added",
      rule: "gd.final-vowel",
    });
    expect(out["A-"]["gd-crowley"]).toBeNull();
  });

  it("prints one line per word and style without --json", () => {
    const lines = run(["OD"]).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      `OD\tgd-regardie\t${pronounce("OD", "gd-regardie")?.ipa}\t${pronounce("OD", "gd-regardie")?.respelling}`,
    );
  });

  it("gives every Key row with Dee's word, Crowley's form and the readings", () => {
    const rows = keyRows();
    const first = rows[0];
    expect(first).toMatchObject({ key: 1, row: 0, dee: "OL", print: "OL" });
    expect(first.readings["gd-crowley"]?.ipa).toBe(
      pronounce("OL", "gd-crowley")?.ipa,
    );
    // Keys 1 to 11, the ones the recordings read: Crowley's form on 669 rows.
    const printed = rows.filter(
      (row) =>
        row.key <= 11 &&
        row.print &&
        row.marker !== "absent" &&
        row.marker !== "joined",
    );
    expect(printed).toHaveLength(669);
  });

  it.each([
    [["--keys"], /JSON only/],
    [["--json", "--keys", "OD"], /no words/],
    [["--json", "--keys", "--tables"], /not both/],
    [["--jsn", "OD"], /unknown: --jsn/],
    [[], /no words given/],
    [["--json"], /no words given/],
  ])("refuses %j with the usage", (args, problem) => {
    expect(() => run(args)).toThrow(UsageError);
    expect(() => run(args)).toThrow(problem);
    expect(() => run(args)).toThrow(/usage: pnpm -s enochian:pronounce/);
  });

  it("gives the GD tables a figure needs to try a final both ways", () => {
    const { gdConsonants, gdHebrew } = JSON.parse(run(["--json", "--tables"]));
    const od = pronounce("OD", "gd-regardie");
    expect(od?.ipa).toBe(`oʊ${gdConsonants.d}${gdHebrew.d}`);
  });
});
