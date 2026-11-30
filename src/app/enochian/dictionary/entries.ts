import type { EnochianEntry } from "magick-data/enochian/dictionary";

/**
 * Every headword's entry, for a page that shows one in place (plan 112,
 * decision 2): served once, prerendered, by `entries.json/route.ts`, and
 * fetched the first time a page asks for an entry, so that no page carries
 * the dictionary on its first load.
 */

/** An entry as the file has it: `witnessed` on a word the Keys' witnesses read. */
export type ServedEntry = EnochianEntry & { witnessed?: true };

/** Every headword's entry, by the dictionary's spelling. */
export type ServedEntries = Readonly<Record<string, ServedEntry>>;

/** Where the page fetches the entries. */
export const ENTRIES_URL = "/enochian/dictionary/entries.json";

let loading: Promise<ServedEntries> | undefined;

/** The entries, fetched once a page load; a failure is forgotten. */
export function loadEntries() {
  loading ??= fetch(ENTRIES_URL, { referrerPolicy: "origin" })
    .then((response) => {
      if (!response.ok) throw new Error(`${ENTRIES_URL}: ${response.status}`);
      return response.json() as Promise<ServedEntries>;
    })
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

/** Forgets the entries, so the next load fetches again (for tests). */
export function forgetEntries() {
  loading = undefined;
}
