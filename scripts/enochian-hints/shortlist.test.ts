import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { HintGloss } from "./glosses.ts";
import {
  cutRows,
  FUNCTION_WORDS,
  handColumns,
  readHandReading,
  shortlist,
  tableAt,
} from "./shortlist.ts";

const gloss = (shown: string, form: string): HintGloss => ({
  text: shown,
  shown,
  forms: [form],
});

describe("plan 117's shortlists and report", () => {
  it("lists glosses at or above the cut-off by z, best first, less those skipped", () => {
    // Unit glosses at these angles, and a query at 0.
    const angles = [0, 0.3, 0.6, 1.2, 3];
    const matrix = new Float32Array(
      angles.flatMap((at) => [Math.cos(at), Math.sin(at)]),
    );
    const query = new Float32Array([1, 0]);
    const all = shortlist(query, matrix, 2, -Infinity);
    expect(all.map((one) => one.gloss)).toEqual([0, 1, 2, 3, 4]);
    // z against all of them: mean 0, population deviation 1.
    expect(all.reduce((n, one) => n + one.z, 0)).toBeCloseTo(0, 5);
    expect(all.reduce((n, one) => n + one.z ** 2, 0) / 5).toBeCloseTo(1, 5);
    const cut = shortlist(query, matrix, 2, all[2].z, (at) => at === 0);
    expect(cut.map((one) => one.gloss)).toEqual([1, 2]);
  });

  it("counts, per cut-off, gaps with a list, those keeping a right or loose candidate, and the mean length", () => {
    const glosses = [
      gloss("sunrise", "RNAH"),
      gloss("sun", "ROR"),
      gloss("look", "DORPHA"),
    ];
    const reading = readHandReading(
      "# who\ndawn\tRNAH\tright\ndawn\tROR\twrong\nsee\tDORPHA\tloose\n",
    );
    const dawn = {
      word: "dawn",
      list: [
        { gloss: 0, z: 4.2 },
        { gloss: 1, z: 3.6 },
      ],
    };
    const see = { word: "see", list: [{ gloss: 2, z: 3.2 }] };
    const gaps = [dawn, { word: "dawn", list: [] }, see];
    expect(cutRows(gaps, glosses, reading, [3, 3.5, 5])).toEqual([
      { cutoff: 3, listed: 2, right: 1, near: 2, meanLength: 1.5 },
      { cutoff: 3.5, listed: 1, right: 1, near: 1, meanLength: 2 },
      { cutoff: 5, listed: 0, right: 0, near: 0, meanLength: 0 },
    ]);
    expect(tableAt(gaps, glosses, 3).words).toBe(2);
    expect(tableAt(gaps, glosses, 4).words).toBe(1);
    expect(tableAt(gaps, glosses, 4).raw).toBeLessThan(
      tableAt(gaps, glosses, 3).raw,
    );
  });

  it("reads the committed hand reading, refusing a bad or repeated line", () => {
    const text = readFileSync(
      new URL("./task3-right.tsv", import.meta.url),
      "utf8",
    );
    expect(text).toMatch(/^# .*\n# Who: Claude/);
    expect(readHandReading(text).size).toBeGreaterThan(700);
    // Every line carries what its verdict was made against.
    for (const line of text.split("\n"))
      if (line && !line.startsWith("#"))
        expect(line.split("\t")).toHaveLength(5);
    expect(() => readHandReading("dawn\tRNAH\tgood")).toThrow(/Not a word/);
    expect(() =>
      readHandReading("dawn\tRNAH\tright\ndawn\tRNAH\twrong"),
    ).toThrow(/Twice/);
  });

  it("reads a line with its z and gloss, a \\r or trailing blanks, and refuses a bad z", () => {
    const reading = readHandReading(
      "dawn\tRNAH\tright\t4.20\tsunrise\r\nsee\tDORPHA\tloose \t\r\nshow\tZAMRAN\tloose\t4.32 | 3.80\tshow yourselves | appear\n",
    );
    expect([...reading]).toEqual([
      ["dawn RNAH", "right"],
      ["see DORPHA", "loose"],
      ["show ZAMRAN", "loose"],
    ]);
    expect(() => readHandReading("dawn\tRNAH\tright\thigh\tsunrise")).toThrow(
      /Not a word/,
    );
    expect(() => readHandReading("dawn\tRNAH\tright\t4.20")).toThrow(
      /Not a word/,
    );
  });

  it("writes each pair's z and glosses from the lists, keeping verdicts, order and header", () => {
    const glosses = [
      gloss("sunrise", "RNAH"),
      { text: "dawn", shown: "dawn", forms: ["RNAH", "ROR"] },
      gloss("sun", "ROR"),
    ];
    const lists: Record<string, { gloss: number; z: number }[]> = {
      dawn: [
        { gloss: 0, z: 4.204 },
        { gloss: 1, z: 3.6 },
        { gloss: 2, z: 3.1 },
      ],
    };
    const text = "# who\ndawn\tROR\twrong\ndawn\tRNAH\tright\t9.99\told\n";
    const out = handColumns(text, (word) => lists[word] ?? [], glosses);
    expect(out).toBe(
      "# who\ndawn\tROR\twrong\t3.10\tsun\ndawn\tRNAH\tright\t4.20 | 3.60\tsunrise | dawn\n",
    );
    expect(readHandReading(out).get("dawn RNAH")).toBe("right");
    // Rewriting what is written changes nothing.
    expect(handColumns(out, (word) => lists[word] ?? [], glosses)).toBe(out);
    expect(() =>
      handColumns("see\tROR\twrong", (word) => lists[word] ?? [], glosses),
    ).toThrow(/Not on see's list/);
  });

  it("counts apart the grammar words isContent lets through", () => {
    for (const word of ["who", "what", "when", "so", "some", "every", "since"])
      expect(FUNCTION_WORDS.has(word)).toBe(true);
    for (const word of ["dawn", "master", "again", "home"])
      expect(FUNCTION_WORDS.has(word)).toBe(false);
  });
});
