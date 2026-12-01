import type { StyleId } from "../pronunciation/rules";

/**
 * The dictionary's addresses, and the Keys', in a plain module that any
 * page can import without the dictionary (plan 112, decision 1):
 * `urlState.ts` is a client module and brings the pronunciation's rules
 * with it.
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

/** A place in the Keys: the Key, the word's row from 1, and on Key 19 an Aethyr. */
export interface KeyPlace {
  key: number;
  row: number;
  aethyr?: number;
}

/**
 * A place's link: its Key's page and the word (plan 115, D2), on Key 19
 * with the Aethyr whose Call it is.
 */
export function keysLink(use: KeyPlace) {
  const aethyr = use.aethyr === undefined ? "" : `aethyr-${use.aethyr}-`;
  return `/enochian/keys/${use.key}#${aethyr}word-${use.row}`;
}

/** A Keys hash, read: the Key (old links) or Aethyr, and the word's row. */
export interface KeysHash {
  key?: number;
  aethyr?: number;
  row?: number;
}

/**
 * Reads a hash into the Keys (plan 115, D2): a Key page's `#word-12`,
 * `#aethyr-3` and `#aethyr-3-word-4`, and the old one-page Keys'
 * `#key-7` and `#key-7-word-12`. Null for anything else.
 */
export function readKeysHash(hash: string): KeysHash | null {
  const found = /^#(?:(key|aethyr)-(\d+)(?:-word-(\d+))?|word-(\d+))$/.exec(
    hash,
  );
  if (!found) return null;
  const [, kind, n, word, alone] = found;
  const out: KeysHash = {};
  if (kind) out[kind as "key" | "aethyr"] = Number(n);
  if (word ?? alone) out.row = Number(word ?? alone);
  return out;
}

/** "Key 4, word 12", or on Key 19 the Aethyr's Call, in the page's language. */
export const placeName = (
  t: (message: string, values: Record<string, number>) => string,
  { key, row, aethyr }: KeyPlace,
) =>
  aethyr === undefined
    ? t(/*i18n*/ "Key {key}, word {row}", { key, row })
    : t(/*i18n*/ "Key 19, the Call of Aethyr {aethyr}, word {row}", {
        aethyr,
        row,
      });
