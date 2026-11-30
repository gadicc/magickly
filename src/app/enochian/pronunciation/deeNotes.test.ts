import keys from "magick-data/enochian/keys";
import { describe, expect, it } from "vitest";
import { FIGURES } from "./agreement";
import { agrees, DEE_NOTES, type DeeStyle, deeFigure } from "./deeNotes";
import { DEE_WORD_RULES } from "./rules";

const STYLES: DeeStyle[] = ["dee-modern", "dee-1580s"];

describe("Dee's notes", () => {
  it("quote Casaubon's column as keys.json5 has it, with the row's page", () => {
    const rows = keys.flatMap((key) => key.rows);
    for (const note of DEE_NOTES) {
      const row = rows.find(
        (r) =>
          r.readings.casaubon1659?.word === (note.row ?? note.word) &&
          r.readings.casaubon1659?.pronunciation === note.note,
      );
      expect(row, `${note.word}: ${note.note}`).toBeTruthy();
      const source = row?.sources?.find((s) => s.work === "casaubon1659");
      expect([source?.page, source?.leaf], note.word).toEqual([
        note.page,
        note.leaf,
      ]);
      const at = note.sound?.at ?? note.stress;
      if (at !== undefined)
        expect(at, note.word).toBeLessThan(note.word.length);
    }
  });

  it.each(STYLES)(
    "%s: the rules agree with every note but the listed misses",
    (style) => {
      const missed = DEE_NOTES.filter((note) => !agrees(note, style)).map(
        (n) => `${n.word} ${n.note}`,
      );
      const listed = DEE_NOTES.filter(
        (n) => n.miss && (!n.missIn || n.missIn === style),
      ).map((n) => `${n.word} ${n.note}`);
      expect(missed).toEqual(listed);
    },
  );

  it("are carried by Dee's word rules where one is listed", () => {
    for (const note of DEE_NOTES.filter((n) => n.miss === "word-rule")) {
      expect(DEE_WORD_RULES[note.word], note.word).toBeTruthy();
      for (const style of STYLES)
        expect(agrees(note, style, true), `${note.word} ${style}`).toBe(true);
    }
  });

  it("give the published figures", () => {
    for (const style of STYLES) {
      const figure = (kind: "stress" | "syllables" | "sound") => {
        const { agree, of } = deeFigure(kind, style);
        return [agree, of];
      };
      expect(figure("stress")).toEqual(FIGURES["dee.accents"].dee[style]);
      expect(figure("sound")).toEqual(FIGURES["dee.sound-notes"].dee[style]);
      expect(figure("syllables")).toEqual(
        FIGURES["dee.syllable-counts"].dee[style],
      );
    }
  });
});
