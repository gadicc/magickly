import { ipaTokens, RESPELLING } from "./respell";
import type { RuleId } from "./rules";

/**
 * Where a rule is explained (plan 111, decision 11): the Golden Dawn's
 * rules on its page, Dee's (both Englishes, and his word notes) on his,
 * each under an anchor named by the rule's id.
 */
export function ruleHref(rule: RuleId): string {
  const page = rule.startsWith("gd.") ? "golden-dawn" : "dee";
  return `/enochian/pronunciation/${page}#${rule}`;
}

/**
 * One sound of a derivation as the respelling spells it ("kw", "ah"), for
 * the entry's table: sound by sound, without the whole word's adjustments
 * (`respell`'s "tch" at the end, "gh" before e); a name's syllables
 * hyphenated (W "dub-uhl-yoo"). Empty for a silent letter.
 */
export function soundRespelled(ipa: string): string {
  const one = (part: string) =>
    ipaTokens(part)
      ?.map((token) => RESPELLING[token])
      .join("") ?? part;
  return ipa.split(".").map(one).join("-");
}
