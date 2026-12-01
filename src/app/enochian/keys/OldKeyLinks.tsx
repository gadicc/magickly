"use client";
import React from "react";
import { readKeysHash } from "../dictionary/entryHref";

/**
 * Where a link into the old one-page Keys goes now (plan 115, D2):
 * `#key-7` to the Seventh Key's page, `#key-7-word-12` to its word, and
 * `#aethyr-3…` to Key 19's page with the same hash. Null for anything
 * else, or a Key or Aethyr there is not.
 */
export function oldKeysLink(hash: string): string | null {
  const { key, aethyr, row } = readKeysHash(hash) ?? {};
  const word = row ? `word-${row}` : "";
  if (aethyr)
    return aethyr <= 30
      ? `/enochian/keys/19#aethyr-${aethyr}${word && `-${word}`}`
      : null;
  if (!key || key > 19) return null;
  return `/enochian/keys/${key}${word && `#${word}`}`;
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
