import type { StyleId } from "./rules";

/**
 * Every figure plan 111 publishes (D5, H4), with its method and date.
 * Figures from the recordings were measured by the scripts in
 * `scripts/enochian-pronunciation/` (the second landing, D4), which score
 * the engine's own readings (`pnpm enochian:pronounce`); two still rest on
 * the spike's copy of the rules and say so. Each records the words it rests
 * on (`data/figureWords.json`, written by `figure_words.py`: word lists
 * only, never what a reader was heard to say: decision A) and the SHA-256
 * of their readings, one "word<TAB>style<TAB>ipa" line each, sorted. A
 * rule change that alters those readings fails the test until the figure
 * is measured again. Dee's figures are computed in the repository from
 * `deeNotes.ts` by its test, which pins them here.
 */
export interface Figure {
  /** The figure as the plan states it. */
  value: string;
  /** The script and its inputs. */
  method: string;
  date: string;
  /**
   * The word set (keys of `figureWords.json`, joined by "+"), the styles
   * read and the hash. `measuredOn` says whose readings the figure was
   * measured on: the engine's (the scripts) or the spike's rules
   * (`golden/*.json`). `changed` lists the words whose engine reading
   * differs from those: none for the engine's, by construction, and for
   * the spike's the words `golden/reasons.ts` lists, so the figure is to
   * be measured again.
   */
  words?: {
    set: string;
    styles: readonly StyleId[];
    sha256: string;
    measuredOn: "engine" | "spike";
    changed: readonly string[];
  };
  /** Why the figure has no word hash. */
  unhashed?: string;
  /** Dee's figures: agreeing notes, of all judged, per style. */
  dee?: Readonly<Record<"dee-modern" | "dee-1580s", readonly [number, number]>>;
}

const GD: readonly StyleId[] = ["gd-regardie", "gd-crowley"];
const SCRIPTS = "scripts/enochian-pronunciation";
const RECORDINGS = `wav2vec2-xlsr-53-espeak-cv-ft CTC alignment (${SCRIPTS}, emit.py and align.py) of Regardie's Keys 1–11 (The World of Enochian Magic, CD 15) and Crowley's cylinders, Keys 1 and 2 (archive.org aleister-crowley-the-master-therion-speaks-restored), scoring the engine's readings; words heard clearly, GOP above −1.5`;
const SPIKE_RECORDINGS =
  "wav2vec2-xlsr-53-espeak-cv-ft CTC alignment (spike 5): Regardie's Keys 1–11 (The World of Enochian Magic, CD 15) and Crowley's cylinders, Keys 1 and 2 (archive.org aleister-crowley-the-master-therion-speaks-restored); words heard clearly, GOP above −1.5";

const RECORDING_WORDS = {
  set: "regardie-clear+crowley-clear",
  styles: GD,
  sha256: "0fe37db131c0fde30854acf4032b27b1311bc02baa59df355bf93a4a02451a28",
  measuredOn: "engine",
  changed: [],
} as const;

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
      measuredOn: "spike",
      changed: ["IVMD", "TORGV", "TVRBS", "VRAN", "VRELP", "ZOMDV"],
    },
  },
  "gd.styles": {
    value:
      "On Regardie's Keys his style beats Crowley's 89:22; on Crowley's two Keys Crowley's wins 14:9, and his print fits him best (37:26)",
    method: `${RECORDINGS}; figure_styles.py (ties counted against the print)`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
  },
  "gd.finals": {
    value:
      "Regardie gives a final consonant its vowel (D 54:11, P 7:0, S 13:8), except L (14:8 bare) and Q (4:0 bare); Crowley leaves finals bare (19:10); X ex rests on two words",
    method: `${SPIKE_RECORDINGS}; align/score.py`,
    date: "2026-11-30",
    words: {
      ...RECORDING_WORDS,
      measuredOn: "spike",
      changed: ["ZOMDV"],
    },
  },
  "gd.final-e": {
    value: "Final E is ay: Regardie 27 of 37, Crowley 11 of 13",
    method: `${RECORDINGS}; figure_final_e.py (words Crowley prints with a final E)`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
  },
  "gd.stress": {
    value:
      "Stress is not fixed: the readers agree on 21 of 49 words; Regardie's second-to-last fits 40–42%, Crowley's last 58% (tentative)",
    method: `${SCRIPTS}, align.py and figure_stress.py (loudness, pitch and length per vowel of Crowley's printed form, words with GOP above −2.0; 40% without length, 42% with)`,
    date: "2026-11-30",
    words: {
      set: "stress",
      styles: GD,
      sha256:
        "39bbac2555d4306ac530ba7fc9c5b3f1379dcab4d68d93623cb69d114d94a5e5",
      measuredOn: "engine",
      changed: [],
    },
  },
  "gd.added-vowels": {
    value: "Added vowels are long: Regardie 136 of 204 words, Crowley 27 of 38",
    method: `${RECORDINGS}; figure_added_vowels.py`,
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
