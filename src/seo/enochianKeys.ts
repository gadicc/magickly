import keys, {
  type EnochianKey,
  keyByNumber,
  keyVersion,
} from "magick-data/enochian/keys";
import type { EntityPage } from "./entities";

/**
 * The Keys' pages, one per Key (plan 115, D1): `/enochian/keys/1` to `/19`,
 * under the index at `/enochian/keys`. Modelled on `lenain.ts`, a book's
 * numbered parts.
 */

export const KEYS_PATH = "/enochian/keys";

const ORDINALS = [
  "First",
  "Second",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
  "Seventh",
  "Eighth",
  "Ninth",
  "Tenth",
  "Eleventh",
  "Twelfth",
  "Thirteenth",
  "Fourteenth",
  "Fifteenth",
  "Sixteenth",
  "Seventeenth",
  "Eighteenth",
];

/** A Key's page. */
export const keyPath = (n: number) => `${KEYS_PATH}/${n}`;

/** The Key's name, its page's heading: "The First Key"; Key 19 by what it is. */
export const keyName = (n: number) =>
  n === 19 ? "The Call of the Thirty Aethyrs" : `The ${ORDINALS[n - 1]} Key`;

/**
 * A Key's opening in Dee's version: its first `count` words that have an
 * Enochian form, each with its English. Keys 14 to 16 open with
 * Crowley's forms (`from`), where Casaubon's print lost Dee's.
 */
export function keyOpening(key: EnochianKey, count: number) {
  return (keyVersion(key, "dee") ?? [])
    .filter((word) => word.word)
    .slice(0, count);
}

/** A Key's first `count` words of English, in Dee's version. */
export function keyEnglish(key: EnochianKey, count: number) {
  return (keyVersion(key, "dee") ?? [])
    .map((word) => word.english)
    .join(" ")
    .split(/\s+/)
    .slice(0, count)
    .join(" ");
}

const MAX_DESCRIPTION = 160;

/**
 * A Key's search entry: "The First Enochian Key", and as its snippet the
 * line on when it was received, then as many of its opening words, with
 * their English, as fit.
 */
export function keyPage(n: number): EntityPage | null {
  const key = keyByNumber(n);
  if (!key) return null;
  const received = key.received?.text ?? "";
  let description = received;
  for (let count = 1; count <= 12; count++) {
    const words = keyOpening(key, count);
    const enochian = words.map((word) => word.word).join(" ");
    const english = words.map((word) => word.english).join(" ");
    const next = `${received} It opens ${enochian}, “${english}…”`;
    if (next.length > MAX_DESCRIPTION) break;
    description = next;
  }
  return {
    path: keyPath(n),
    // "The First Enochian Key"; Key 19 "The Enochian Call of the Thirty Aethyrs".
    title: keyName(n).replace(/^The (.*?)\b(Key|Call)\b/, "The $1Enochian $2"),
    description,
  };
}

/** Every Key's page, in order, for the sitemap and site search. */
export function keyPages(): EntityPage[] {
  return keys.map((key) => keyPage(key.key) as EntityPage);
}
