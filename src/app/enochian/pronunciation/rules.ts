import type { WorkId } from "@/sources/works";
import type { FigureId } from "./agreement";

/**
 * The pronunciation rules (plan 111, D1): four styles, two traditions.
 * Every rule has an id the derivation's trace names, a short name and
 * its evidence: a page of a work in `works.ts`, a figure in
 * `agreement.ts`, or "convention" where it is our own (said so on the
 * rules pages). `pronounce.ts` applies them; the value tables below are
 * what each style says for each slot.
 */

export const STYLES = [
  "gd-regardie",
  "gd-crowley",
  "dee-modern",
  "dee-1580s",
] as const;
export type StyleId = (typeof STYLES)[number];

/** A page of a work (archive.org leaf and printed page), a figure, or ours. */
export type Evidence =
  | { work: WorkId; page: number; leaf: number }
  | { figure: FigureId }
  | "convention";

export interface Rule {
  name: string;
  evidence: readonly Evidence[];
}

const dee = (page: number, leaf: number): Evidence => ({
  work: "casaubon1659",
  page,
  leaf,
});
const hart = (page: number): Evidence => ({
  work: "jespersen1907",
  page,
  leaf: page + 9,
});
const bullokar = (page: number): Evidence => ({
  work: "plessow1906",
  page,
  leaf: page + 155,
});
const crowleyPrint: Evidence = { work: "equinox1912no8", page: 103, leaf: 133 };
const fig = (figure: FigureId): Evidence => ({ figure });

export const RULES = {
  // The Golden Dawn (both readers unless named).
  "gd.vowel": {
    name: "A vowel says its own sound: A ah, E ay, I and Y ee, O oh, U oo",
    evidence: [crowleyPrint, fig("gd.final-e")],
  },
  "gd.consonant": {
    name: "A consonant before a vowel is said plainly",
    evidence: [crowleyPrint, fig("gd.crowley-print")],
  },
  "gd.u-consonant": {
    name: "U or V before a vowel is V",
    evidence: [crowleyPrint],
  },
  "gd.hebrew-vowel": {
    name: "A consonant before a consonant takes the vowel of its Hebrew letter's name",
    evidence: [crowleyPrint, fig("gd.crowley-print"), fig("gd.styles")],
  },
  "gd.z-zod": { name: "Z is zod", evidence: [crowleyPrint, fig("gd.styles")] },
  "gd.z-zoda": {
    name: "Crowley: Z before a consonant is zoda",
    evidence: [crowleyPrint],
  },
  "gd.g-soft": {
    name: "G before E, I or Y is soft",
    evidence: [crowleyPrint],
  },
  "gd.g-jee": {
    name: "G before a consonant or at the end is jee",
    evidence: [crowleyPrint, fig("gd.styles")],
  },
  "gd.x-ex": {
    name: "Regardie: X before a consonant or at the end is ex",
    evidence: [fig("gd.finals")],
  },
  "gd.x-tz": { name: "Crowley: X is tz", evidence: [crowleyPrint] },
  "gd.final-vowel": {
    name: "Regardie: a final consonant takes its vowel, except L, Q and F",
    evidence: [fig("gd.finals")],
  },
  "gd.final-bare": {
    name: "Regardie: a final L, Q or F is bare (Q as k)",
    evidence: [fig("gd.finals")],
  },
  "gd.final-vowel-crowley": {
    name: "Crowley: a final B, D, H, M, N, P, R, S or T takes its vowel in a word of more than one vowel",
    evidence: [crowleyPrint, fig("gd.finals")],
  },
  "gd.final-bare-crowley": {
    name: "Crowley: any other final consonant is bare (Q as k)",
    evidence: [crowleyPrint, fig("gd.finals")],
  },
  // Dee, both Englishes: syllables, letters and stress from his notes.
  "dee.syllables": {
    name: "Every vowel letter is its own syllable; consonants between go to the next as far as an English onset allows",
    evidence: [dee(100, 193), dee(127, 216), "convention"],
  },
  "dee.letter-name": {
    name: "A consonant no vowel can carry is said by its letter name (CH, SH and TH letter by letter)",
    evidence: [dee(97, 190), dee(110, 199), dee(121, 210), "convention"],
  },
  "dee.final-syllabic": {
    name: "A final L or M after a consonant is its own syllable",
    evidence: [dee(97, 190), dee(204, 287), dee(110, 199)],
  },
  "dee.z-zod": {
    name: "Z said by its name is zod",
    evidence: [dee(129, 218), dee(123, 212)],
  },
  "dee.vowelless-r": {
    name: "An R no vowel carries is ur",
    evidence: [dee(86, 179), dee(85, 178)],
  },
  "dee.q": { name: "Q and QU are kw", evidence: ["convention"] },
  "dee.q-alone": {
    name: "A Q no vowel follows is its own syllable, quu",
    evidence: [dee(86, 179), dee(100, 193), dee(131, 220), dee(137, 226)],
  },
  "dee.c-soft": {
    name: "C before E, I or Y is s",
    evidence: [dee(128, 217), bullokar(254), bullokar(255)],
  },
  "dee.c-hard": { name: "Any other C is k", evidence: [dee(128, 217)] },
  "dee.ch": { name: "CH is k", evidence: [dee(100, 193)] },
  "dee.ch-final": {
    name: "A final CH is tch",
    evidence: [dee(97, 190), dee(119, 208)],
  },
  "dee.g-soft": {
    name: "G before E, I or Y is soft",
    evidence: [dee(136, 225), bullokar(255), bullokar(256)],
  },
  "dee.g-final": {
    name: "A final G after a consonant is soft, except after G (Dee's own agg)",
    evidence: [dee(97, 190), dee(96, 189), dee(110, 199), dee(131, 220)],
  },
  "dee.g-hard": {
    name: "Any other G is hard",
    evidence: [dee(110, 199), dee(131, 220)],
  },
  "dee.i-consonant": {
    name: "An initial I or Y before a vowel is y",
    evidence: [dee(86, 179), dee(85, 178)],
  },
  "dee.u-consonant": {
    name: "U or V before a vowel, at the start or after a vowel, is v",
    evidence: ["convention"],
  },
  "dee.digraph": {
    name: "TH, SH and PH as in English",
    evidence: ["convention"],
  },
  "dee.consonant": {
    name: "Any other letter as in English (X ks)",
    evidence: ["convention"],
  },
  "dee.h-silent": {
    name: "H after a vowel, before a consonant or at the end, is silent",
    evidence: ["convention"],
  },
  "dee.final-e-silent": {
    name: "A final E after a consonant is silent",
    evidence: [dee(79, 172)],
  },
  "dee.final-a": {
    name: "An unstressed final open A is uh",
    evidence: ["convention"],
  },
  "dee.stress": {
    name: "Stress: of two syllables the last if a consonant closes it, else the first; of three the second-to-last; of four or more the third from the end",
    evidence: [fig("dee.accents")],
  },
  // Dee, modern English: vowels as English spelling reads them today.
  "dee.vowel-long": {
    name: "A vowel in an open syllable is long (ay, ee, eye, oh, yoo)",
    evidence: ["convention"],
  },
  "dee.vowel-short": {
    name: "A vowel in a closed syllable is short",
    evidence: ["convention"],
  },
  "dee.vowel-r": {
    name: "A vowel before R in a closed syllable is r-coloured (ar, ur, or)",
    evidence: ["convention"],
  },
  "dee.u-medial": {
    name: "An open U after the first letter is oo",
    evidence: ["convention"],
  },
  // Dee, 1580s English: the values of his contemporaries (spike 9).
  "early.a": {
    name: "A is a back ah, long in an open syllable",
    evidence: [hart(30), hart(31)],
  },
  "early.e": {
    name: "E is the Latin e: long ay, short e",
    evidence: [bullokar(255), hart(27)],
  },
  "early.i": {
    name: "I long is ei, short i",
    evidence: [hart(42), hart(43), hart(27)],
  },
  "early.o": {
    name: "O is open: long aw, short o",
    evidence: [hart(32), bullokar(258)],
  },
  "early.u": {
    name: "U ending a syllable is yoo, closed by a consonant uu",
    evidence: [bullokar(259), bullokar(260), hart(32), hart(33)],
  },
  "early.vowel-r": {
    name: "R is always sounded, and the vowel before it keeps its own sound",
    evidence: ["convention"],
  },
  "early.letter-names": {
    name: "Letter names: bee, dee, pee, tee; ef, el, em, en, es; ka",
    evidence: [bullokar(254), "convention"],
  },
  // Dee's word-specific notes (decision 12): they override the rules.
  "dee.word.ipamis": { name: "Ipamis: the A short", evidence: [dee(83, 176)] },
  "dee.word.loholo": {
    name: "Loholo: the first syllable accented",
    evidence: [dee(83, 176)],
  },
  "dee.word.ul": { name: "Ul: U as yew", evidence: [dee(83, 176)] },
  "dee.word.tage": {
    name: "Tagé: the E sounded and accented",
    evidence: [dee(99, 192)],
  },
  "dee.word.lansh": { name: "Lansh: as Lonsh", evidence: [dee(86, 179)] },
  "dee.word.znrza": { name: "Znrza: as Zurza", evidence: [dee(85, 178)] },
  "dee.word.abramg": {
    name: "Abramg: g, not as dg",
    evidence: [dee(134, 223)],
  },
  "dee.word.dsabramg": {
    name: "Dsabramg: g not as dg",
    evidence: [dee(125, 214)],
  },
} as const satisfies Record<string, Rule>;

export type RuleId = keyof typeof RULES;

/** "b=b c=k" as { b: "b", c: "k" }: a table of sounds, a line or two long. */
export const table = (pairs: string): Readonly<Record<string, string>> =>
  Object.fromEntries(pairs.split(" ").map((pair) => pair.split("=")));

/** A sound and the rule that gave it. */
export type Value = readonly [ipa: string, rule: RuleId];

/**
 * Dee's styles share every step; they differ in these values. Slots:
 * `<vowel>.long` (open syllable), `.short` (closed), `.r` (closed, before
 * R); `u.medial`, `a.final`; `r` and `q`, the vowels added to an R or a Q
 * alone; `name.<letter>`, a letter said by its name.
 */
export type DeeValues = Readonly<Record<string, Value>>;

const vowels = (
  long: string,
  short: string,
  r: string,
  rule: (slot: "long" | "short" | "r", letter: string) => RuleId,
  letter: string,
) => ({
  [`${letter}.long`]: [long, rule("long", letter)] as Value,
  [`${letter}.short`]: [short, rule("short", letter)] as Value,
  [`${letter}.r`]: [r, rule("r", letter)] as Value,
});

const modernRule = (slot: "long" | "short" | "r"): RuleId =>
  slot === "long"
    ? "dee.vowel-long"
    : slot === "short"
      ? "dee.vowel-short"
      : "dee.vowel-r";
const earlyRule = (slot: "long" | "short" | "r", letter: string): RuleId =>
  slot === "r"
    ? "early.vowel-r"
    : (`early.${letter === "y" ? "i" : letter}` as RuleId);

const names = (pairs: string, rule: RuleId): Record<string, Value> =>
  Object.fromEntries(
    Object.entries(table(pairs)).map(([letter, ipa]) => [
      `name.${letter}`,
      [ipa, letter === "z" ? "dee.z-zod" : rule] as Value,
    ]),
  );

/**
 * Letter names in both Dee styles; PH sounds as F, so is named as F. Ours
 * (convention): W's name, its syllables parted by "."; an initial I or Y
 * before a vowel, said by name, as I.
 */
const NAMES =
  "b=biː c=siː d=diː f=ɛf g=dʒiː l=ɛl m=ɛm n=ɛn p=piː ph=ɛf s=ɛs t=tiː v=viː x=ɛks";

export const DEE_VALUES: Record<"dee-modern" | "dee-1580s", DeeValues> = {
  "dee-modern": {
    ...vowels("eɪ", "æ", "ɑː", modernRule, "a"),
    ...vowels("iː", "ɛ", "ɜː", modernRule, "e"),
    ...vowels("aɪ", "ɪ", "ɜː", modernRule, "i"),
    ...vowels("aɪ", "ɪ", "ɜː", modernRule, "y"),
    ...vowels("oʊ", "ɒ", "ɔː", modernRule, "o"),
    ...vowels("juː", "ʌ", "ɜː", modernRule, "u"),
    "u.medial": ["uː", "dee.u-medial"],
    "a.final": ["ə", "dee.final-a"],
    r: ["ɜː", "dee.vowelless-r"],
    q: ["uː", "dee.q-alone"],
    ...names(
      `${NAMES} h=eɪtʃ k=keɪ r=ɑːr w=dʌb.əl.juː y=aɪ z=zɒd`,
      "dee.letter-name",
    ),
  },
  "dee-1580s": {
    ...vowels("aː", "a", "a", earlyRule, "a"),
    ...vowels("eː", "ɛ", "ɛ", earlyRule, "e"),
    ...vowels("ei", "ɪ", "ɪ", earlyRule, "i"),
    ...vowels("ei", "ɪ", "ɪ", earlyRule, "y"),
    ...vowels("ɔː", "ɔ", "ɔ", earlyRule, "o"),
    ...vowels("iu", "ʊ", "ʊ", earlyRule, "u"),
    "u.medial": ["iu", "early.u"],
    "a.final": ["ə", "dee.final-a"],
    r: ["ʊ", "dee.vowelless-r"],
    q: ["iu", "dee.q-alone"],
    ...names(
      `${NAMES} h=aːtʃ k=kaː r=ɛr w=dʊb.əl.iu y=ei z=zɔd`,
      "early.letter-names",
    ),
  },
};

/** Consonants in both Dee styles: plain letters are themselves. */
export const DEE_CONSONANTS = table(
  "c=k ch=k th=θ sh=ʃ ph=f qu=kw x=ks y=j g=ɡ",
);

/** English onsets a run of consonants may begin a syllable with. */
export const ONSETS = new Set(
  "bl br cl cr dr fl fr gl gr pl pr tr sc sk sl sm sn sp st sw tw qu ch th sh ph thr str spr scr spl kn gn chr phr".split(
    " ",
  ),
);

/**
 * A note of Dee's on one word, overriding the rules there (decision 12):
 * a letter's sound (`sound`, by style), a letter silent, the final E
 * sounded, or the stressed syllable.
 */
export interface WordRule {
  rule: RuleId;
  sound?: { at: number; modern: string; early: string };
  silent?: number;
  sounded?: number;
  stress?: number;
}

export const DEE_WORD_RULES: Readonly<Record<string, WordRule>> = {
  IPAMIS: {
    rule: "dee.word.ipamis",
    sound: { at: 2, modern: "æ", early: "a" },
  },
  LOHOLO: { rule: "dee.word.loholo", stress: 0 },
  UL: { rule: "dee.word.ul", sound: { at: 0, modern: "juː", early: "iu" } },
  TAGE: { rule: "dee.word.tage", sounded: 3, stress: 1 },
  LANSH: { rule: "dee.word.lansh", sound: { at: 1, modern: "ɒ", early: "ɔ" } },
  ZNRZA: { rule: "dee.word.znrza", silent: 1 },
  ABRAMG: {
    rule: "dee.word.abramg",
    sound: { at: 5, modern: "ɡ", early: "ɡ" },
  },
  DSABRAMG: {
    rule: "dee.word.dsabramg",
    sound: { at: 7, modern: "ɡ", early: "ɡ" },
  },
};

/**
 * The Golden Dawn's table (H1): the vowel of each consonant's Hebrew
 * letter name, which both readers follow; not `letters.json5`'s
 * `sounds.gd`, Westcott's letter-by-letter list, which fits neither.
 */
export const GD = {
  vowels: table("a=ɑː e=eɪ i=iː y=iː o=oʊ u=uː"),
  consonants: table(
    "b=b c=k k=k d=d f=f g=ɡ h=h l=l m=m n=n p=p q=kw r=r s=s t=t v=v w=w x=ks z=z",
  ),
  hebrew: table(
    "b=eɪ c=ɑː k=ɑː d=ɑː f=eɪ g=iː h=eɪ l=ɑː m=eɪ n=uː p=eɪ q=oʊ r=eɪ s=ɑː t=ɑː x=ɑː",
  ),
};
