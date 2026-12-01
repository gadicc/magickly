"use client";
import React from "react";

/**
 * Where a link into the old one-page Keys goes now (plan 115, D2):
 * `#key-7` to the Seventh Key's page, `#key-7-word-12` to its word, and
 * `#aethyr-3…` to Key 19's page with the same hash. Null for anything
 * else, or a Key or Aethyr there is not.
 */
export function oldKeysLink(hash: string): string | null {
  const found = /^#(key|aethyr)-(\d+)(-word-\d+)?$/.exec(hash);
  if (!found) return null;
  const [, kind, number, word = ""] = found;
  const n = Number(number);
  if (kind === "aethyr")
    return n >= 1 && n <= 30 ? `/enochian/keys/19#aethyr-${n}${word}` : null;
  return n >= 1 && n <= 19
    ? `/enochian/keys/${n}${word && `#${word.slice(1)}`}`
    : null;
}

/**
 * Sends an old link's reader on to the Key it names. A hash never reaches
 * the server, so the index does it once hydrated, replacing the old
 * address in the history; without JavaScript the reader has the list.
 */
export default function OldKeyLinks() {
  React.useEffect(() => {
    const to = oldKeysLink(window.location.hash);
    if (to) window.location.replace(to);
  }, []);
  return null;
}
