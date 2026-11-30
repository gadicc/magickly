import type { StyleId } from "./rules";

/**
 * IPA to a respelling a reader without IPA can say (decisions 10 and 14):
 * Wikipedia's pronunciation respelling, with the 1580s sounds given their
 * nearest familiar spelling, explained in the key. Dee styles put the
 * stressed syllable in capitals; the GD styles mark no stress.
 */

/** Each IPA sound and its respelling. */
export const RESPELLING: Readonly<Record<string, string>> = {
  // vowels
  æ: "a",
  a: "a",
  ɑː: "ah",
  aː: "ah",
  eɪ: "ay",
  eː: "ay",
  ɛ: "e",
  iː: "ee",
  ɪ: "i",
  aɪ: "eye",
  ei: "ei",
  ɒ: "o",
  ɔ: "o",
  oʊ: "oh",
  ɔː: "aw",
  ʌ: "u",
  ʊ: "uu",
  uː: "oo",
  juː: "yoo",
  iu: "yoo",
  ɜː: "ur",
  ə: "uh",
  // consonants
  b: "b",
  d: "d",
  f: "f",
  ɡ: "g",
  h: "h",
  dʒ: "j",
  k: "k",
  kw: "kw",
  l: "l",
  m: "m",
  n: "n",
  p: "p",
  r: "r",
  s: "s",
  t: "t",
  ts: "ts",
  tʃ: "ch",
  θ: "th",
  ʃ: "sh",
  v: "v",
  w: "w",
  j: "y",
  z: "z",
};

const VOWELS = new Set(
  "æ a ɑː aː eɪ eː ɛ iː ɪ aɪ ei ɒ ɔ oʊ ɔː ʌ ʊ uː juː iu ɜː ə".split(" "),
);
const R_VOWELS: Readonly<Record<string, string>> = {
  ɑː: "a",
  ɔː: "o",
  ɜː: "u",
};
const BY_LENGTH = Object.keys(RESPELLING).sort((a, b) => b.length - a.length);

/** An IPA string as its sounds, or null where a sound has no respelling. */
export function ipaTokens(ipa: string): string[] | null {
  const out: string[] = [];
  for (let i = 0; i < ipa.length; ) {
    const token = BY_LENGTH.find((t) => ipa.startsWith(t, i));
    if (!token) return null;
    out.push(token);
    i += token.length;
  }
  return out;
}

/** GD readings come flat: a consonant between vowels starts the next syllable. */
function syllablesOf(tokens: string[]): string[][] {
  const out: string[][] = [[]];
  tokens.forEach((t, i) => {
    const vowelAhead = VOWELS.has(tokens[i + 1] ?? "");
    const hasVowel = out.at(-1)?.some((x) => VOWELS.has(x));
    if (hasVowel && (VOWELS.has(t) || vowelAhead)) out.push([]);
    out.at(-1)?.push(t);
  });
  return out;
}

/** A Dee or GD IPA string as its respelling: "teː.ˈlɔtʃ" → "tay-LOTCH". */
export function respell(ipa: string, style: StyleId): string {
  const early = style === "dee-1580s";
  const dee = style.startsWith("dee");
  const parts = dee ? ipa.split(".") : [ipa];
  const syllables = parts.flatMap((part) => {
    const stressed = part.startsWith("ˈ");
    const tokens = ipaTokens(part.replace("ˈ", ""));
    if (!tokens) throw new Error(`No respelling for /${ipa}/ (${style})`);
    return (dee ? [tokens] : syllablesOf(tokens)).map((s) => ({ s, stressed }));
  });
  const last = syllables.length - 1;
  return syllables
    .map(({ s, stressed }, n) => {
      let out = "";
      const codaR = (i: number) =>
        s[i] === "r" && VOWELS.has(s[i - 1]) && !VOWELS.has(s[i + 1] ?? "");
      s.forEach((t, i) => {
        const next = s[i + 1];
        // A vowel's R: modern ar, or, ur; in the 1580s always sounded, rr.
        if (codaR(i)) {
          out += early && s[i - 1] !== "ʊ" ? "rr" : "r";
          return;
        }
        let spelled = (codaR(i + 1) && R_VOWELS[t]) || RESPELLING[t];
        if (t === "aɪ" && i > 0) spelled = "y";
        if (t === "tʃ" && n === last && i === s.length - 1) spelled = "tch";
        if (t === "ɡ" && next && /^[eiy]/.test(RESPELLING[next]))
          spelled = "gh";
        if (t === "j" && /^y/.test(RESPELLING[next ?? ""])) spelled = "";
        out += spelled;
      });
      return stressed && dee && syllables.length > 1 ? out.toUpperCase() : out;
    })
    .join("-");
}
