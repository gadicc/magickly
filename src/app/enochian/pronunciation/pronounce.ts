import { respell } from "./respell";
import {
  DEE_CONSONANTS,
  DEE_VALUES,
  DEE_WORD_RULES,
  type DeeValues,
  GD,
  ONSETS,
  type RuleId,
  type StyleId,
} from "./rules";

/**
 * One step of a derivation (I1: what the entry shows is this trace).
 * `letters` gives the sound of a letter or letter group at index `at` of
 * the word; `added` a vowel the rules add there; `syllables` the
 * division (Dee only); `stress` the stressed syllable (Dee only).
 */
export type Step =
  | { kind: "syllables"; rule: RuleId; syllables: readonly string[] }
  | {
      kind: "letters";
      at: number;
      letters: string;
      sound: string;
      rule: RuleId;
    }
  | { kind: "added"; at: number; sound: string; rule: RuleId }
  | { kind: "stress"; rule: RuleId; syllable: number };

/** A word's reading in one style. */
export interface Reading {
  style: StyleId;
  /** Dee styles: each syllable's letters and IPA. */
  syllables?: readonly { letters: string; at: number; ipa: string }[];
  /** Dee styles: the stressed syllable (marked only when there are two or more). */
  stress?: number;
  /** IPA: Dee's syllables joined by "." with ˈ before the stressed one; GD flat. */
  ipa: string;
  respelling: string;
  trace: readonly Step[];
}

export interface PronounceOptions {
  /** Apply Dee's word-specific notes (default true); off to measure the rules alone. */
  wordRules?: boolean;
}

/**
 * A word's reading in a style, or null when it is not a single word of
 * the letters A to Z ("A-", "TULE ILRO"): those get no reading. Every
 * such word reads (a test tries thousands); were one not to, it would get
 * none rather than break its entry.
 */
export function pronounce(
  word: string,
  style: StyleId,
  options: PronounceOptions = {},
): Reading | null {
  if (!/^[A-Za-z]+$/.test(word)) return null;
  const upper = word.toUpperCase();
  try {
    if (style === "gd-regardie" || style === "gd-crowley")
      return gd(upper, style);
    const rule = options.wordRules === false ? undefined : DEE_WORD_RULES;
    return dee(upper, style, rule?.[upper]);
  } catch {
    return null;
  }
}

const VOWEL = "aeiouy";
const isVowel = (ch: string | undefined) => !!ch && VOWEL.includes(ch);

function finish(
  style: StyleId,
  trace: Step[],
  syllables?: Reading["syllables"],
  stress?: number,
): Reading {
  const ipa = syllables
    ? syllables
        .map(
          (s, i) => (i === stress && syllables.length > 1 ? "ˈ" : "") + s.ipa,
        )
        .join(".")
    : trace.map((step) => ("sound" in step ? step.sound : "")).join("");
  return {
    style,
    syllables,
    stress,
    ipa,
    respelling: respell(ipa, style),
    trace,
  };
}

/** The Golden Dawn's two readers (spikes 1, 2, 5; `rules.ts` GD). */
function gd(word: string, style: "gd-regardie" | "gd-crowley"): Reading {
  const regardie = style === "gd-regardie";
  const w = word.toLowerCase().replace(/j/g, "i");
  const n = w.length;
  // U or V is a consonant before a vowel, after a vowel or at the start
  // (V anywhere); otherwise a vowel, and the letter before it is before a
  // vowel (H3: the spike read a consonant before vocalic V as before a
  // consonant).
  const consonantal = [...w].map(
    (ch, i) =>
      "uv".includes(ch) &&
      isVowel(w[i + 1]) &&
      (i === 0 || isVowel(w[i - 1]) || ch === "v"),
  );
  const vowelAt = (i: number) =>
    i < n && (isVowel(w[i]) || (w[i] === "v" && !consonantal[i]));
  const vowelCount = [...w].filter(
    (_, i) => vowelAt(i) && !consonantal[i],
  ).length;
  const trace: Step[] = [];
  const say = (at: number, sound: string, rule: RuleId) =>
    trace.push({ kind: "letters", at, letters: word[at], sound, rule });
  const add = (at: number, sound: string, rule: RuleId) =>
    trace.push({ kind: "added", at, sound, rule });
  for (let i = 0; i < n; i++) {
    const ch = w[i];
    const final = i === n - 1;
    const beforeVowel = vowelAt(i + 1);
    if ("uv".includes(ch)) {
      if (consonantal[i]) say(i, "v", "gd.u-consonant");
      else say(i, "uː", "gd.vowel");
    } else if (ch in GD.vowels) say(i, GD.vowels[ch], "gd.vowel");
    else if (ch === "z") {
      say(i, "zoʊd", "gd.z-zod");
      if (!final && !beforeVowel && !regardie) add(i, "ɑː", "gd.z-zoda");
    } else if (beforeVowel) {
      if (ch === "g" && "eiy".includes(w[i + 1])) say(i, "dʒ", "gd.g-soft");
      else say(i, GD.consonants[ch], "gd.consonant");
    } else if (ch === "x" && regardie) say(i, "ɛks", "gd.x-ex");
    else if (ch === "g") {
      say(i, "dʒ", "gd.g-jee");
      add(i, "iː", "gd.g-jee");
    } else if (ch === "x") {
      say(i, "ts", "gd.x-tz");
      if (!final) add(i, "ɑː", "gd.hebrew-vowel");
    } else {
      const vowel = GD.hebrew[ch] ?? "";
      if (!final) {
        say(i, GD.consonants[ch], "gd.consonant");
        if (vowel) add(i, vowel, "gd.hebrew-vowel");
        continue;
      }
      const keep =
        ch !== "f" &&
        (regardie
          ? !"lq".includes(ch)
          : "bdhmnprst".includes(ch) && vowelCount > 1);
      const sound = ch === "q" ? "k" : GD.consonants[ch];
      if (!keep)
        say(i, sound, regardie ? "gd.final-bare" : "gd.final-bare-crowley");
      else {
        say(i, sound, "gd.consonant");
        if (vowel)
          add(i, vowel, regardie ? "gd.final-vowel" : "gd.final-vowel-crowley");
      }
    }
  }
  return finish(style, trace);
}

/**
 * A unit of Dee's spelling: V a vowel, C a consonant, R a vowelless R,
 * Q a Q no vowel follows, N a letter said by its name, E a silent final
 * E, H a silent H, S a letter Dee's note silences.
 */
interface Unit {
  kind: "V" | "C" | "R" | "Q" | "N" | "E" | "H" | "S";
  t: string;
  at: number;
  /** Letters of the word it spells (QU two, a Q alone one). */
  len: number;
  /** A final L or M split off as its own syllable. */
  tail?: true;
}

function units(w: string, wordRule?: (typeof DEE_WORD_RULES)[string]): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < w.length; ) {
    const ch = w[i];
    const next = w[i + 1];
    const two = w.slice(i, i + 2);
    if (wordRule?.silent === i) {
      out.push({ kind: "S", t: ch, at: i++, len: 1 });
    } else if (["ch", "th", "sh", "ph"].includes(two)) {
      out.push({ kind: "C", t: two, at: i, len: 2 });
      i += 2;
    } else if (ch === "q") {
      const len = next && "uv".includes(next) ? 2 : 1;
      out.push({ kind: "C", t: "qu", at: i, len });
      i += len;
    } else if ("uv".includes(ch)) {
      const consonant =
        isVowel(next) &&
        !"uv".includes(next) &&
        (i === 0 || isVowel(w[i - 1]) || ch === "v");
      out.push({
        kind: consonant ? "C" : "V",
        t: consonant ? "v" : "u",
        at: i++,
        len: 1,
      });
    } else if ("iy".includes(ch) && i === 0 && isVowel(next)) {
      out.push({ kind: "C", t: "y", at: i++, len: 1 });
    } else out.push({ kind: isVowel(ch) ? "V" : "C", t: ch, at: i++, len: 1 });
  }
  // The kinds below read past a silenced letter.
  const live = out.filter((u) => u.kind !== "S");
  live.forEach((u, k) => {
    if (u.t === "r" && u.kind === "C" && live[k - 1]?.kind === "C") {
      const next = live[k + 1]?.kind;
      if (next === undefined || next === "C") u.kind = "R";
    }
  });
  const kinds = live.map((u) => u.kind);
  live.forEach((u, k) => {
    if (
      u.t === "h" &&
      kinds[k - 1] === "V" &&
      (k + 1 === live.length || kinds[k + 1] === "C")
    )
      u.kind = "H";
  });
  const last = live.at(-1);
  if (
    live.length > 2 &&
    last?.kind === "V" &&
    last.t === "e" &&
    live.at(-2)?.kind === "C" &&
    live.slice(0, -1).some((u) => u.kind === "V" || u.kind === "R") &&
    wordRule?.sounded !== last.at
  )
    last.kind = "E";
  live.forEach((u, k) => {
    const next = live[k + 1]?.kind;
    if (u.t === "qu" && (next === undefined || next === "C")) u.kind = "Q";
  });
  return out;
}

const joined = (us: readonly Unit[]) =>
  us
    .filter((u) => u.kind !== "S")
    .map((u) => u.t)
    .join("");

/** A unit said by its name, each a syllable: CH, SH and TH letter by letter. */
const named = (x: Unit): Unit[][] =>
  ["ch", "sh", "th"].includes(x.t)
    ? [...x.t].map((t, k) => [{ kind: "N", t, at: x.at + k, len: 1 }])
    : [[{ ...x, kind: "N" }]];

function syllabify(u: Unit[]): Unit[][] {
  const nuclei = u.flatMap((x, k) => ("VRQ".includes(x.kind) ? [k] : []));
  if (!nuclei.length) return u.flatMap(named);
  const out: Unit[][] = [];
  let start = 0;
  // Leading consonants no onset allows are said by name.
  const lead = () => u.slice(start, nuclei[0]);
  while (
    lead().filter((x) => x.kind !== "S").length > 1 &&
    !ONSETS.has(joined(lead()))
  )
    out.push(...named(u[start++]));
  nuclei.forEach((k, j) => {
    const next = nuclei[j + 1];
    if (next === undefined) {
      const tail = u.slice(start);
      const [a, b, c] = [tail.at(-3), tail.at(-2), tail.at(-1)];
      if (
        a &&
        b &&
        c &&
        "lm".includes(c.t) &&
        b.kind === "C" &&
        c.kind === "C" &&
        "CV".includes(a.kind) &&
        tail.some((x) => x.kind === "V")
      )
        out.push(tail.slice(0, -1), [{ ...c, kind: "N", tail: true }]);
      else out.push(tail);
      return;
    }
    const cluster = u.slice(k + 1, next);
    let take = 0;
    for (let m = cluster.length; m > 0; m--)
      if (m === 1 || ONSETS.has(joined(cluster.slice(-m)))) {
        take = m;
        break;
      }
    if (u[next].kind === "R") take = Math.min(take, 1);
    if (u[next].kind === "Q") take = 0;
    out.push(u.slice(start, k + 1 + cluster.length - take));
    start = k + 1 + cluster.length - take;
  });
  return out;
}

const heavy = (s: readonly Unit[]) => {
  const k = s.findIndex((x) => x.kind === "V" || x.kind === "R");
  return (
    k < 0 ||
    s[k].kind === "R" ||
    s.slice(k + 1).some((x) => x.kind === "C" || x.kind === "H")
  );
};

/** Dee's words as English spelling, in modern or 1580s values (spikes 8, 9). */
function dee(
  word: string,
  style: "dee-modern" | "dee-1580s",
  wordRule?: (typeof DEE_WORD_RULES)[string],
): Reading {
  const values: DeeValues = DEE_VALUES[style];
  const w = word.toLowerCase().replace(/j/g, "i");
  const sy = syllabify(units(w, wordRule));
  const flat = sy.flat().filter((x) => x.kind !== "S");
  const trace: Step[] = [
    {
      kind: "syllables",
      rule: "dee.syllables",
      syllables: sy.map((s) =>
        s.map((x) => word.slice(x.at, x.at + x.len)).join(""),
      ),
    },
  ];
  const syllables = sy.map((s) => {
    const steps: Step[] = [];
    const say = (x: Unit, sound: string, rule: RuleId) =>
      steps.push({
        kind: "letters",
        at: x.at,
        letters: word.slice(x.at, x.at + x.len),
        sound,
        rule,
      });
    const v = (slot: string) => values[slot];
    const nucleus = s.findIndex((x) => x.kind === "V" || x.kind === "R");
    const closed =
      nucleus >= 0 && s.slice(nucleus + 1).some((x) => x.kind === "C");
    const lastLive = s.filter((x) => x.kind !== "S").at(-1);
    const after = lastLive ? flat.slice(flat.indexOf(lastLive) + 1) : [];
    const final = after.every((x) => x.kind === "E" || x.kind === "H");
    s.forEach((x, k) => {
      const g = flat.indexOf(x);
      const prev = flat[g - 1];
      const next = flat[g + 1];
      const own =
        wordRule?.sound?.at === x.at
          ? ([
              style === "dee-modern"
                ? wordRule.sound.modern
                : wordRule.sound.early,
              wordRule.rule,
            ] as const)
          : undefined;
      if (x.kind === "S")
        return say(x, "", wordRule?.rule ?? "dee.letter-name");
      if (own) return say(x, own[0], own[1]);
      if (x.kind === "N") {
        const [ipa, rule] = v(`name.${x.t}`);
        return say(x, ipa, x.tail ? "dee.final-syllabic" : rule);
      }
      if (x.kind === "E")
        return say(
          x,
          "",
          wordRule?.sounded === x.at ? wordRule.rule : "dee.final-e-silent",
        );
      if (x.kind === "H") return say(x, "", "dee.h-silent");
      if (x.kind === "R") {
        steps.push({
          kind: "added",
          at: x.at,
          sound: v("r")[0],
          rule: "dee.vowelless-r",
        });
        return say(x, "r", "dee.vowelless-r");
      }
      if (x.kind === "Q") {
        say(x, "kw", "dee.q");
        return steps.push({
          kind: "added",
          at: x.at,
          sound: v("q")[0],
          rule: "dee.q-alone",
        });
      }
      if (x.kind === "V") {
        const sounded = wordRule?.sounded === x.at;
        const [ipa, rule] =
          closed && s[k + 1]?.t === "r"
            ? v(`${x.t}.r`)
            : x.t === "u" && !closed && g > 0
              ? v("u.medial")
              : !closed && final && x.t === "a"
                ? v("a.final")
                : v(`${x.t}.${closed ? "short" : "long"}`);
        return say(x, ipa, (sounded && wordRule?.rule) || rule);
      }
      const t = x.t;
      if (t === "c")
        return next && "eiy".includes(next.t)
          ? say(x, "s", "dee.c-soft")
          : say(x, "k", "dee.c-hard");
      if (t === "ch")
        return next ? say(x, "k", "dee.ch") : say(x, "tʃ", "dee.ch-final");
      if (t === "g") {
        if (next && "eiy".includes(next.t) && "VE".includes(next.kind))
          return say(x, "dʒ", "dee.g-soft");
        if (next?.kind === "E") return say(x, "dʒ", "dee.g-soft");
        if (!next && prev && prev.kind !== "V" && prev.t !== "g")
          return say(x, "dʒ", "dee.g-final");
        return say(x, "ɡ", "dee.g-hard");
      }
      if (t === "y") return say(x, "j", "dee.i-consonant");
      if (t === "v" && w[x.at] === "u") return say(x, "v", "dee.u-consonant");
      if (t === "qu") return say(x, "kw", "dee.q");
      if (["th", "sh", "ph"].includes(t))
        return say(x, DEE_CONSONANTS[t], "dee.digraph");
      say(x, DEE_CONSONANTS[t] ?? t, "dee.consonant");
    });
    trace.push(...steps);
    const first = s[0];
    return {
      letters: s.map((x) => word.slice(x.at, x.at + x.len)).join(""),
      at: first.at,
      ipa: steps.map((step) => ("sound" in step ? step.sound : "")).join(""),
    };
  });
  const n = sy.length;
  const ruleStress =
    n === 1 ? 0 : n === 2 ? (heavy(sy[1]) ? 1 : 0) : n === 3 ? 1 : n - 3;
  const stress = wordRule?.stress ?? ruleStress;
  if (n > 1)
    trace.push({
      kind: "stress",
      rule: wordRule?.stress === undefined ? "dee.stress" : wordRule.rule,
      syllable: stress,
    });
  return finish(style, trace, syllables, stress);
}
