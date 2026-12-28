import type { StyleId } from "./rules";

/**
 * Every figure plan 111 publishes (D5, H4), with its method and date.
 * The Golden Dawn's figures are measured by the scripts in
 * `scripts/enochian-pronunciation/` (the second landing, D4), which score
 * the engine's own readings (`pnpm enochian:pronounce`). Each records the
 * words it rests on (`data/figureWords.json`, written by `figure_words.py`:
 * word lists only, never what a reader was heard to say: decision A) and
 * the SHA-256 of their readings, so a rule change that alters them fails
 * the test until the figure is measured again; and each quotes its numbers
 * with their place in the scripts' results, which the test checks. Dee's
 * figures are computed in the repository from `deeNotes.ts` by its test,
 * which pins them here.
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
   * be measured again. The hash is over one sorted "word<TAB>style<TAB>ipa"
   * line each; `covers` adds what else the figure's script reads: each
   * reading's trace steps (kind, place, rule, sound) and the GD tables
   * (`gd-tables`, as `pnpm enochian:pronounce --json --tables` prints them).
   */
  words?: {
    set: string;
    styles: readonly StyleId[];
    sha256: string;
    covers?: readonly ("trace" | "gd-tables")[];
    measuredOn: "engine" | "spike";
    changed: readonly string[];
  };
  /**
   * Where the numbers come from: a file in the scripts' `results/`, and for
   * each passage of `value` quoted, the dotted paths of its numbers there,
   * in the order the passage gives them.
   */
  results?: {
    file: string;
    quotes: readonly (readonly [string, ...string[]])[];
  };
  /** Why the figure has no word hash. */
  unhashed?: string;
  /** Dee's figures: agreeing notes, of all judged, per style. */
  dee?: Readonly<Record<"dee-modern" | "dee-1580s", readonly [number, number]>>;
}

const GD: readonly StyleId[] = ["gd-regardie", "gd-crowley"];
const SCRIPTS = "scripts/enochian-pronunciation";
const RECORDINGS = `wav2vec2-xlsr-53-espeak-cv-ft CTC alignment (${SCRIPTS}, emit.py and align.py) of Regardie's Keys 1–11 (The World of Enochian Magic, CD 15) and Crowley's readings of Keys 1 and 2 (archive.org aleister-crowley-the-master-therion-speaks-restored), scoring the engine's readings; words heard clearly, GOP above −1.5`;
const RECORDING_WORDS = {
  set: "regardie-clear+crowley-clear",
  styles: GD,
  sha256: "e2949738f0990bb6645d0d8342f9a4ad5929acf2110a8d094196b90e46f7d044",
  // The scripts score each trace step's sound as a piece of its own.
  covers: ["trace"],
  measuredOn: "engine",
  changed: [],
} as const;

/** The paths in `results/gd-styles.json` of a pair's two counts, a's first unless `bFirst`. */
const pair = (reader: string, a: string, b: string, bFirst = false) => {
  const at = `readers.${reader}.pairs.${a}/${b}`;
  return bFirst
    ? ([`${at}.${b}`, `${at}.${a}`] as const)
    : ([`${at}.${a}`, `${at}.${b}`] as const);
};
/** The paths in `results/gd-finals.json` of a letter's counts, voiced first or bare first. */
const final = (reader: string, letter: string, bareFirst = false) => {
  const at = `readers.${reader}.final.${letter}`;
  return bareFirst
    ? ([`${at}.bare`, `${at}.voiced`] as const)
    : ([`${at}.voiced`, `${at}.bare`] as const);
};

export const FIGURES = {
  "gd.crowley-print": {
    value:
      "The GD rules, spelled back, match Crowley's printed forms (Equinox I(8)) for 385 of 650 word pairs (59%) in Regardie's style and 344 (53%) in Crowley's: his print gives a final consonant its vowel more often than his reading does",
    method:
      "figure_crowley_print.py: the engine's readings spelled back from their traces, against the Keys' Casaubon words and Equinox forms (keys.json5); 650 distinct pairs on 612 words",
    date: "2026-11-30",
    words: {
      set: "crowley-print",
      styles: GD,
      sha256:
        "0f0f8266cf01151c6679fc57e919a9f60960d10aa2b70da1397df3bca02cf87f",
      // The spelling is made from the trace's letters and rules.
      covers: ["trace"],
      measuredOn: "engine",
      changed: [],
    },
    results: {
      file: "gd-crowley-print.json",
      quotes: [
        ["385 of 650", "styles.gd-regardie.same", "pairs"],
        ["(59%)", "styles.gd-regardie.same (%)"],
        ["344 (53%)", "styles.gd-crowley.same", "styles.gd-crowley.same (%)"],
      ],
    },
  },
  "gd.styles": {
    value:
      "On Regardie's Keys his style beats Crowley's 89:22; on Crowley's two Keys Crowley's wins 14:9, and his print fits him better than either (37:15 against Regardie's style, 32:13 against his own)",
    method: `${RECORDINGS}; figure_styles.py (words where the recogniser can tell the two readings apart)`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
    results: {
      file: "gd-styles.json",
      quotes: [
        ["89:22", ...pair("regardie", "gd-regardie", "gd-crowley")],
        ["14:9", ...pair("crowley", "gd-regardie", "gd-crowley", true)],
        ["37:15", ...pair("crowley", "print", "gd-regardie")],
        ["32:13", ...pair("crowley", "print", "gd-crowley")],
      ],
    },
  },
  "gd.finals": {
    value:
      "Regardie gives a final consonant its vowel (D 61:11, N 21:1, P 13:0, S 18:13), except L (14:8 bare), Q (3:1 bare) and F (3:0 bare), with B (1:2) and M (6:6) too few or too even to say; Crowley leaves finals bare a little more often than not (24:19); Regardie's X ex fits 5:0, on 5 words",
    method: `${RECORDINGS}; figure_finals.py (the reader's own style with only the final voiced or bare, or only the X said ex or tz)`,
    date: "2026-11-30",
    words: {
      ...RECORDING_WORDS,
      sha256:
        "f7e38a86af6c278669a01c89b793ff2832c648f47f5bf12b1256a1c79585b3f5",
      // The voiced and bare finals are made from the GD tables.
      covers: ["trace", "gd-tables"],
    },
    results: {
      file: "gd-finals.json",
      quotes: [
        ["D 61:11", ...final("regardie", "d")],
        ["N 21:1", ...final("regardie", "n")],
        ["P 13:0", ...final("regardie", "p")],
        ["S 18:13", ...final("regardie", "s")],
        ["L (14:8 bare)", ...final("regardie", "l", true)],
        ["Q (3:1 bare)", ...final("regardie", "q", true)],
        ["F (3:0 bare)", ...final("regardie", "f", true)],
        ["B (1:2)", ...final("regardie", "b")],
        ["M (6:6)", ...final("regardie", "m")],
        ["(24:19)", ...final("crowley", "all", true)],
        [
          "5:0, on 5 words",
          "readers.regardie.x.ex",
          "readers.regardie.x.tz",
          "readers.regardie.x.words",
        ],
      ],
    },
  },
  "gd.final-e": {
    value: "Final E is ay: Regardie 28 of 38, Crowley 11 of 13",
    method: `${RECORDINGS}; figure_final_e.py (words Crowley prints with a final E)`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
    results: {
      file: "gd-final-e.json",
      quotes: [
        [
          "Regardie 28 of 38",
          "readers.regardie.printed.ay",
          "readers.regardie.printed.words",
        ],
        [
          "Crowley 11 of 13",
          "readers.crowley.printed.ay",
          "readers.crowley.printed.words",
        ],
      ],
    },
  },
  "gd.stress": {
    value:
      "Stress is not fixed: the readers agree on 22 of 50 words; Regardie's second-to-last fits 40–41%, Crowley's last 59% (tentative)",
    method: `${SCRIPTS}, align.py and figure_stress.py (loudness, pitch and length per vowel of Crowley's printed form, words with GOP above −2.0; 40% without length, 41% with)`,
    date: "2026-11-30",
    // Stress is measured on the vowels of Crowley's print, not on the
    // engine's readings, so this hash guards only the word set.
    words: {
      set: "stress",
      styles: GD,
      sha256:
        "f65fb020f2369ac70d0c525558299fc0ec6ed5071aeb5c439e24de7911d16b3f",
      measuredOn: "engine",
      changed: [],
    },
    results: {
      file: "gd-stress.json",
      quotes: [
        [
          "22 of 50",
          "agree, Keys 1 and 2.all.same syllable",
          "agree, Keys 1 and 2.all.words",
        ],
        [
          "40–41%",
          "readers.regardie.no-length.rule right (%).second-to-last",
          "readers.regardie.all.rule right (%).second-to-last",
        ],
        ["last 59%", "readers.crowley.all.rule right (%).last"],
      ],
    },
  },
  "gd.added-vowels": {
    value: "Added vowels are long: Regardie 137 of 205 words, Crowley 27 of 38",
    method: `${RECORDINGS}; figure_added_vowels.py`,
    date: "2026-11-30",
    words: RECORDING_WORDS,
    results: {
      file: "gd-added-vowels.json",
      quotes: [
        [
          "Regardie 137 of 205",
          "readers.regardie.best.long",
          "readers.regardie.words",
        ],
        [
          "Crowley 27 of 38",
          "readers.crowley.best.long",
          "readers.crowley.words",
        ],
      ],
    },
  },
  "dee.accents": {
    value: "Dee's accents: the stress rule agrees with 70 of 93",
    method:
      "deeNotes.test.ts over data/deeNotes.json (stress), Dee's word rules off",
    date: "2026-11-30",
    dee: { "dee-modern": [70, 93], "dee-1580s": [70, 93] },
  },
  "dee.sound-notes": {
    value: "Dee's sound notes: the rules agree with 69 of 92 (1580s: 67)",
    method:
      "deeNotes.test.ts over data/deeNotes.json (sound), Dee's word rules off",
    date: "2026-11-30",
    dee: { "dee-modern": [69, 92], "dee-1580s": [67, 92] },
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
