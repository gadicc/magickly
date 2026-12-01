import keys from "magick-data/enochian/keys";
import { describe, expect, it } from "vitest";
import {
  DIFF_CATEGORIES,
  keyDifferences,
  printedKind,
  printedReading,
} from "./differences";

describe("where the witnesses differ (plan 115, D5)", () => {
  it("classifies every printed value as one of three kinds", () => {
    const kinds: Record<string, number> = {};
    for (const key of keys)
      for (const row of key.rows) {
        const casaubon = row.readings.casaubon1659;
        if (!casaubon?.printed) continue;
        const kind = printedKind(casaubon.word, casaubon.printed);
        kinds[kind] = (kinds[kind] ?? 0) + 1;
      }
    // Measured on 1 December 2026, as revised in review (the plan's table).
    expect(kinds).toEqual({ damaged: 59, runTogether: 43, stray: 22 });
    expect(printedKind("DS", "DS.")).toBe("stray");
    // Not damage: U and V as one letter, apart from division (19.140);
    // a stray token beside the word (18.21, 5.47); our own note (14.17);
    // Dee's siglum Δ for D (19.24).
    expect(printedKind("UML", "V ML")).toBe("stray");
    expect(printedKind("MOZ", "QZ MOZ (stray QZ before MOZ)")).toBe("stray");
    expect(printedKind("FETHARZI", "S, FETHARZI")).toBe("stray");
    expect(printedKind("QUAR", "Quar. (margin)")).toBe("stray");
    expect(printedKind("DS", "ΔS")).toBe("stray");
    expect(printedKind("OD", "ODCHIF")).toBe("runTogether");
    expect(printedKind("CORMP", "CORM.")).toBe("damaged");
    expect(printedKind("FBLIARD", "TBLIARD")).toBe("damaged");
    // A kind not seen before fails, so that it is looked at.
    expect(() => printedKind("OD", "ZAMRAN")).toThrow(/unknown kind/);
  });

  it("counts each category, a row in each of its own", () => {
    const rows = keys.flatMap((key) => Object.values(keyDifferences(key)));
    const count = Object.fromEntries(
      DIFF_CATEGORIES.map((category) => [
        category,
        rows.filter((row) => row.of.includes(category)).length,
      ]),
    );
    expect(count).toEqual({
      crowley: 51,
      damaged: 59,
      uncertain: 17,
      absent: 12,
    });
    expect(rows).toHaveLength(131);
    expect(rows.filter((row) => row.of.length > 1)).toHaveLength(8);
    // Each row's categories in precedence; the print only where damaged.
    for (const row of rows) {
      expect(row.of).toEqual(
        DIFF_CATEGORIES.filter((category) => row.of.includes(category)),
      );
      expect(Boolean(row.printed)).toBe(row.of.includes("damaged"));
      // The print alone, never our notes on it.
      expect(row.printed ?? "").not.toMatch(/[()]/);
    }
    expect(printedReading("..... (lost)")).toBe(".....");
    expect(printedReading("TELOC.. (damaged)")).toBe("TELOC..");
  });

  it("marks no division: a run-together print or a stray mark", () => {
    const key = {
      ...keys[0],
      rows: [
        {
          english: "and",
          readings: { casaubon1659: { word: "OD", printed: "ODCHIF" } },
        },
        {
          english: "which",
          readings: { casaubon1659: { word: "DS", printed: "DS." } },
        },
        {
          english: "joined",
          readings: {
            casaubon1659: { word: "OD" },
            equinox1912no8: { marker: "joined" as const },
          },
        },
      ],
    };
    expect(keyDifferences(key)).toEqual({});
  });
});
