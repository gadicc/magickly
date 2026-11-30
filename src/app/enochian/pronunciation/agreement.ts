import type { StyleId } from "./rules";

/**
 * Every figure plan 111 publishes (D5, H4), with its method and date.
 * Figures from the recordings and the private lexicon were measured
 * outside the repository (the spike's scripts, plan 111's second landing
 * commits them); each records the words it rests on (`data/figureWords.json`,
 * word lists only, never what a reader was heard to say: decision A) and
 * the SHA-256 of their readings, one "word<TAB>style<TAB>ipa" line each,
 * sorted. A rule change that alters those readings fails the test until
 * the figure is measured again. Dee's figures are computed in the
 * repository from `deeNotes.ts` by its test, which pins them here.
 */
export interface Figure {
  /** The figure as the plan states it. */
  value: string;
  /** The script and its inputs. */
  method: string;
  date: string;
  /**
   * The word set (keys of `figureWords.json`, joined by "+"), the styles
   * read and the hash; `changed`, the words whose reading the engine has
   * changed since the figure was measured (`golden/reasons.ts`), so the
   * figure is to be measured again (the second landing, D4).
   */
  words?: {
    set: string;
    styles: readonly StyleId[];
    sha256: string;
    changed: readonly string[];
  };
  /** Why the figure has no word hash. */
  unhashed?: string;
  /** Dee's figures: agreeing notes, of all judged, per style. */
  dee?: Readonly<Record<"dee-modern" | "dee-1580s", readonly [number, number]>>;
}

const GD: readonly StyleId[] = ["gd-regardie", "gd-crowley"];
const RECORDINGS =
  "wav2vec2-xlsr-53-espeak-cv-ft CTC alignment (spike 5): Regardie's Keys 1–11 (The World of Enochian Magic, CD 15) and Crowley's cylinders, Keys 1 and 2 (archive.org aleister-crowley-the-master-therion-speaks-restored); words heard clearly, GOP above −1.5";

const RECORDING_WORDS = {
  set: "regardie-clear+crowley-clear",
  styles: GD,
  sha256: "0fe37db131c0fde30854acf4032b27b1311bc02baa59df355bf93a4a02451a28",
  changed: ["ZOMDV"],
};

export const FIGURES = {
  "gd.crowley-print": {
    value:
      "The GD rules match Crowley's printed forms (Equinox I(8)) for 389 of 650 word pairs (60%)",
    method:
      "spike 1, gd2.py (its own copy of the GD rules) over the Keys' Casaubon words and Equinox forms (keys.json5); 650 distinct pairs on 612 words",
    date: "2026-11-29",
    words: {
      set: "crowley-print",
      styles: ["gd-crowley"],
      sha256:
        "edf7df7e9191fefc2424775c83d949261c9b706b30d1e1f529e4fb1c8ad499fa",
      changed: ["IVMD", "TORGV", "TVRBS", "VRAN", "VRELP", "ZOMDV"],
    },
  },
  "gd.styles": {
    value:
      "On Regardie's Keys his style beats Crowley's 89:22; on Crowley's two Keys Crowley's wins 14:9, and his print fits him best (37:26)",
    method: `${RECORDINGS}; align/score.py, compare.py`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
  },
  "gd.finals": {
    value:
      "Regardie gives a final consonant its vowel (D 54:11, P 7:0, S 13:8), except L (14:8 bare) and Q (4:0 bare); Crowley leaves finals bare (19:10); X ex rests on two words",
    method: `${RECORDINGS}; align/score.py`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
  },
  "gd.final-e": {
    value: "Final E is ay: Regardie 27 of 37, Crowley 11 of 13",
    method: `${RECORDINGS}; align/compare.py`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
  },
  "gd.stress": {
    value:
      "Stress is not fixed: the readers agree on 22 of 51 words; Regardie's second-to-last fits 40–42%, Crowley's last 58% (tentative)",
    method:
      "spike 6, align/stress.py (loudness, pitch and length per vowel, words with GOP above −2.0) and stress_stats.py",
    date: "2026-11-30",
    words: {
      set: "stress",
      styles: GD,
      sha256:
        "39bbac2555d4306ac530ba7fc9c5b3f1379dcab4d68d93623cb69d114d94a5e5",
      changed: ["ZOMDV"],
    },
  },
  "gd.added-vowels": {
    value: "Added vowels are long: Regardie 136 of 204 words, Crowley 27 of 38",
    method: `${RECORDINGS}; spike 7, align/vowel_length.py`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
  },
  "dee.accents": {
    value: "Dee's accents: the stress rule agrees with 70 of 93",
    method:
      "deeNotes.test.ts over data/deeNotes.json (stress), Dee's word rules off",
    date: "2026-11-30",
    dee: { "dee-modern": [70, 93], "dee-1580s": [70, 93] },
  },
  "dee.sound-notes": {
    value: "Dee's sound notes: the rules agree with 67 of 92 (1580s: 65)",
    method:
      "deeNotes.test.ts over data/deeNotes.json (sound), Dee's word rules off",
    date: "2026-11-30",
    dee: { "dee-modern": [67, 92], "dee-1580s": [65, 92] },
  },
  "dee.syllable-counts": {
    value: "Dee's syllable counts: the rules agree with 3 of 7",
    method: "deeNotes.test.ts over data/deeNotes.json (syllables)",
    date: "2026-11-30",
    dee: { "dee-modern": [3, 7], "dee-1580s": [3, 7] },
  },
  "dee.lexicon": {
    value:
      "A modern reference lexicon (870 words): exact 51%, syllable count 86%, consonants 76%, stress 160 of 234 (68%)",
    method: "checked privately against a modern reference lexicon (spike 8)",
    date: "2026-11-30",
    unhashed:
      "its words are the lexicon's own list, which stays private (decision 13), so the set cannot be committed or rebuilt here",
  },
} as const satisfies Record<string, Figure>;

export type FigureId = keyof typeof FIGURES;
