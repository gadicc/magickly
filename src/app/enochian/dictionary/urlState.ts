"use client";

import * as React from "react";
import { STYLES, type StyleId } from "../pronunciation/rules";

/**
 * The dictionary's state in its URL (plan 074, decision 8): `?q=` the query
 * and `?w=` the open word, so a search or an entry can be shared and Back
 * closes an entry; and `?say=` the pronunciation's style (plan 111,
 * decision 8), left out for the default.
 *
 * It is read from `window.location` rather than `useSearchParams`, which
 * would render the list in the browser only and drop it from the
 * prerendered HTML that search engines read (decision 7). The server
 * snapshot is empty, so a shared link first renders the whole list, then
 * its query and entry once hydrated.
 */

/** Marks the history entry pushed when a word opens, so closing goes back. */
const MARK = "dictionaryEntry";
/** Fired after this module changes the URL; `popstate` covers the rest. */
const CHANGED = "dictionary-url";

function subscribe(callback: () => void) {
  window.addEventListener("popstate", callback);
  window.addEventListener(CHANGED, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(CHANGED, callback);
  };
}

const getSnapshot = () => window.location.search;
const getServerSnapshot = () => "";

/** The URL with its `q` and `w` changed; `null` removes one. */
function withParams(changes: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(changes))
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  return url.pathname + url.search + url.hash;
}

/**
 * Writes the URL with only our own state: Next's patched history methods
 * copy its internals in and sync its router (`useSearchParams`, the
 * sign-in link's return URL), but skip state that already carries them.
 */
function write(how: "push" | "replace", url: string, mark: boolean) {
  const state = mark ? { [MARK]: true } : null;
  if (how === "push") window.history.pushState(state, "", url);
  else window.history.replaceState(state, "", url);
  window.dispatchEvent(new Event(CHANGED));
}

/** The style a pronunciation is shown in unless the URL names another. */
export const DEFAULT_SAY: StyleId = "gd-regardie";

/** The URL's `say`, or the default for none or one we don't know. */
export const sayOf = (value: string | null): StyleId =>
  STYLES.find((style) => style === value) ?? DEFAULT_SAY;

const urlSay = () =>
  sayOf(new URLSearchParams(window.location.search).get("say"));

/** The URL with `say` set to a style; the default is left out. */
const withSay = (style: StyleId) =>
  withParams({ say: style === DEFAULT_SAY ? null : style });

/** The query, open word and style in the URL, and ways to change them. */
export function useDictionaryUrl() {
  const search = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const params = React.useMemo(() => new URLSearchParams(search), [search]);
  const query = params.get("q") ?? "";
  const word = params.get("w");
  const say = sayOf(params.get("say"));

  /** Keeps the query in the URL, without a history entry per keystroke. */
  const setQuery = React.useCallback((text: string) => {
    const marked = Boolean(window.history.state?.[MARK]);
    write("replace", withParams({ q: text.trim() || null }), marked);
  }, []);

  /**
   * Opens a word: one history entry, however many words follow it. On a
   * link that arrived with a word, the new word replaces it, so one close
   * leaves the entries.
   */
  const open = React.useCallback((key: string) => {
    const marked = Boolean(window.history.state?.[MARK]);
    const arrived =
      !marked && new URL(window.location.href).searchParams.has("w");
    write(
      marked || arrived ? "replace" : "push",
      withParams({ w: key }),
      !arrived,
    );
  }, []);

  /**
   * The style chosen, which outlives history (plan 111, M1): a style is
   * chosen in place, so the entry before an open has none, and going back
   * to it, by Close or by Back, would drop the choice. After each
   * traversal that lands on the dictionary, the style is written back in
   * place; one that leaves it is another page's entry.
   */
  const chosen = React.useRef<StyleId | null>(null);
  const setSay = React.useCallback((style: StyleId) => {
    chosen.current = style;
    write("replace", withSay(style), Boolean(window.history.state?.[MARK]));
  }, []);

  // Set while a close goes back, until the traversal lands.
  const closing = React.useRef(false);
  React.useEffect(() => {
    chosen.current = urlSay();
    const path = window.location.pathname;
    const done = () => {
      closing.current = false;
      const style = chosen.current;
      if (window.location.pathname !== path) return;
      if (style && style !== urlSay())
        write("replace", withSay(style), Boolean(window.history.state?.[MARK]));
    };
    window.addEventListener("popstate", done);
    return () => window.removeEventListener("popstate", done);
  }, []);

  /**
   * Closes the word: back past the entry this page pushed, or, on a link
   * that arrived with `?w=`, drops it, so closing never leaves the site.
   */
  const close = React.useCallback(() => {
    // A double tap must not go back twice and leave the page.
    if (closing.current) return;
    if (window.history.state?.[MARK]) {
      closing.current = true;
      window.history.back();
    } else write("replace", withParams({ w: null }), false);
  }, []);

  return { query, word, say, setQuery, open, close, setSay };
}

/** The link to share for a word, in the style shown (none for the default). */
export function wordLink(key: string, say: StyleId = DEFAULT_SAY) {
  const url = new URL("/enochian/dictionary", window.location.origin);
  url.searchParams.set("w", key);
  if (say !== DEFAULT_SAY) url.searchParams.set("say", say);
  return url.toString();
}
