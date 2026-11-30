import dictionary from "magick-data/enochian/dictionary";
import { buildAttested } from "../attested";
import type { ServedEntry } from "../entries";

/**
 * Every headword's entry as the dictionary has it, for a page that shows
 * one in place (plan 112, decision 2), with `witnessed` on the words the
 * Keys' witnesses read, so that the entry fetches `attested.json` only for
 * those. Built once, at build time, and fetched the first time a page asks
 * for an entry: no request renders anything.
 */
export const dynamic = "force-static";

export function GET() {
  const attested = buildAttested();
  const entries: Record<string, ServedEntry> = {};
  for (const [word, entry] of Object.entries(dictionary))
    entries[word] = attested[word] ? { ...entry, witnessed: true } : entry;
  return Response.json(entries);
}
