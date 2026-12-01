import type { StyleId } from "../pronunciation/rules";

/**
 * Each pronunciation style's chip and the line that says what its reading
 * is (plan 111, decisions 10 and 16), in the chips' order. A module of
 * its own, a type import only, so that a page naming the styles (a Key's
 * Pronunciation dropdown, plan 115) loads neither the entry nor the rules.
 */
export const STYLE_WORDS: Readonly<
  Record<StyleId, { chip: string; label: string }>
> = {
  "gd-regardie": {
    chip: /*i18n*/ "GD · Regardie",
    label: /*i18n*/ "Derived by the Golden Dawn rules, as Regardie reads them",
  },
  "gd-crowley": {
    chip: /*i18n*/ "GD · Crowley",
    label: /*i18n*/ "Derived by the Golden Dawn rules, as Crowley reads them",
  },
  "dee-modern": {
    chip: /*i18n*/ "Dee · Modern",
    label: /*i18n*/ "Derived by Dee's rules, in modern English",
  },
  "dee-1580s": {
    chip: /*i18n*/ "Dee · 1580s",
    label: /*i18n*/ "Derived by Dee's rules, in the English of the 1580s",
  },
};
