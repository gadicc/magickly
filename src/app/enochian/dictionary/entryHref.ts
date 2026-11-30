import type { StyleId } from "../pronunciation/rules";

/**
 * The dictionary's addresses, in a plain module that any page can import
 * without the dictionary (plan 112, decision 1): `urlState.ts` is a client
 * module and brings the pronunciation's rules with it.
 */

/** The style a pronunciation is shown in unless the URL names another. */
export const DEFAULT_SAY: StyleId = "gd-regardie";

/**
 * A headword's entry in the dictionary, relative so that a page can be
 * prerendered with it: `?w=` the headword and `?say=` the style, left out
 * for the default. Written as the dictionary writes its own URL, so
 * "GO (LE)" is `?w=GO+%28LE%29`.
 */
export function entryHref(key: string, say: StyleId = DEFAULT_SAY) {
  const params = new URLSearchParams({ w: key });
  if (say !== DEFAULT_SAY) params.set("say", say);
  return `/enochian/dictionary?${params}`;
}
