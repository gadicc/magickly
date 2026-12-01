"use client";
/**
 * A dictionary entry in place, for any page (plan 112, decision 1): the
 * shell, on the page's first load. It renders a status line and nothing
 * else until first asked for an entry; then it fetches the popup's view
 * (`EntryPopupView`, a popover or the dictionary's sheet) and every
 * entry (`entries.json`), both at once, unless a press or focus has
 * fetched them already (`preloadEntryPopup`). While they come the page's
 * button is busy (`onBusy`). If either fails to load, the popup closes
 * and, for the reader's current request, the page goes to the first
 * headword's address instead, or with none reports it; the next request
 * tries again. Back closes it.
 */
import { useTheme } from "@mui/material/styles";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { NotLoaded } from "@/ui/NotLoaded";
import { useBackToClose } from "@/ui/useBackToClose";
import { visuallyHidden } from "@/ui/visuallyHidden";
import type { StyleId } from "../pronunciation/rules";
import type { Absent, EntryPopupViewProps } from "./EntryPopupView";
import { loadEntries, NotFetched } from "./entries";
import { entryHref } from "./entryHref";
import { goTo, importEntryPopupView } from "./entryPopupImport";

const notFetched = (error: unknown): never => {
  throw new NotFetched("The entry popup could not be loaded", {
    cause: error,
  });
};

type Shown = (props: Omit<EntryPopupViewProps, "entries">) => React.ReactNode;

/** The view with the entries, once both have come. */
let ready: Shown | undefined;
let loading: Promise<Shown> | undefined;
const load = () => {
  loading ??= Promise.all([
    importEntryPopupView().catch(notFetched),
    loadEntries().catch(notFetched),
  ]).then(
    ([{ default: View }, entries]) => {
      ready = (props) => <View {...props} entries={entries} />;
      return ready;
    },
    (error) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
};

/**
 * Starts fetching the popup's code and the entries, as the reader presses
 * or focuses a button that opens one: not as a pointer passes over it, so
 * that a page scrolled under a resting mouse fetches nothing.
 */
export const preloadEntryPopup = () => {
  if (!ready) load().catch(() => {});
};

/** The style the reader picked, held for the visit (plan 112, decision 5). */
let picked: StyleId | undefined;
const pickers = new Set<() => void>();
const subscribe = (listener: () => void) => {
  pickers.add(listener);
  return () => {
    pickers.delete(listener);
  };
};

/**
 * The pronunciation style a page's popups show: the reader's pick, once
 * there is one, else `defaultStyle`. The pick lives here for the visit,
 * neither in the URL nor on the device, so it outlives the component that
 * made it and a change of the default.
 */
export function useSay(defaultStyle: StyleId) {
  const chosen = React.useSyncExternalStore(
    subscribe,
    () => picked,
    () => undefined,
  );
  const pick = React.useCallback((style: StyleId) => {
    picked = style;
    for (const listener of pickers) listener();
  }, []);
  return { style: chosen ?? defaultStyle, pick };
}

/** Forgets the pick and the loaded view, as a fresh page would (for tests). */
export function forgetEntryPopup() {
  picked = undefined;
  ready = undefined;
  loading = undefined;
}

/** One request for an entry: from a press until it closes. */
interface Request {
  id: number;
  word: string;
  headwords: readonly string[];
  /** The page's header and absent view, kept while it slides away. */
  context?: React.ReactNode;
  absent?: Absent;
  anchor: HTMLElement;
  /** A popover from MUI's `md`, else the sheet; kept until it closes. */
  wide: boolean;
  closed: boolean;
}
let requests = 0;

/** The history state's key for an open popup (`useBackToClose`). */
const BACK_KEY = "entryPopup";

export interface EntryPopupProps {
  /**
   * The headword to show, or `undefined` when closed; with `headwords`,
   * the word they are for (the Keys' NORMOLAP, for NOR and MOLAP).
   */
  word: string | undefined;
  /**
   * The headwords to show, zero to two, where they are not `word` itself
   * (plan 114, D3); with none, `word` is read from its spelling.
   */
  headwords?: readonly string[];
  /** The page's header above the entries (the Keys' place of the word). */
  context?: React.ReactNode;
  /** With no headword: what the page says of the word. */
  absent?: Absent;
  /** The button that opened it, which the popover hangs from. */
  anchor: HTMLElement | null | undefined;
  /** The pronunciation style shown (`useSay`). */
  say: StyleId;
  onSay: (style: StyleId) => void;
  /** Asks the page to close it: Close, Esc, outside, Back or a failure. */
  onClose: () => void;
  /** Whether a request is waiting for the popup's code or the entries. */
  onBusy?: (busy: boolean) => void;
}

export default function EntryPopup({
  word,
  headwords,
  context,
  absent,
  anchor,
  say,
  onSay,
  onClose,
  onBusy,
}: EntryPopupProps) {
  const { t } = useUiLanguage();
  const theme = useTheme();
  const [request, setRequest] = React.useState<Request>();
  const asked =
    word && anchor
      ? { word, anchor, headwords: headwords ?? [word], context, absent }
      : undefined;
  if (
    asked &&
    (!request ||
      request.closed ||
      request.word !== asked.word ||
      request.anchor !== asked.anchor)
  )
    setRequest({
      ...asked,
      id: ++requests,
      wide:
        window.matchMedia?.(theme.breakpoints.up("md").replace("@media ", ""))
          .matches ?? true,
      closed: false,
    });
  if (!asked && request && !request.closed)
    setRequest({ ...request, closed: true });
  const open = Boolean(asked && request && !request.closed);

  // Each request takes the view as it is when it starts: drawn at once
  // once loaded, else a fresh `lazy`, since React keeps a rejection and a
  // page restored from the back-forward cache must be able to try again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one per request
  const View = React.useMemo(
    () =>
      request
        ? (ready ??
          React.lazy(() => load().then((view) => ({ default: view }))))
        : null,
    [request?.id],
  );
  const [shownId, setShownId] = React.useState<number>();
  const shown = open && shownId === request?.id;
  const busy = open && !shown;

  // A link to a place on this page (the Keys' "Key 1, word 65") closes
  // the popup by its own way out, its history entry going with it, and
  // then follows the link, which the page reads from the hash.
  const following = React.useRef<string | null>(null);
  const followed = React.useRef(false);
  const closed = React.useCallback(() => {
    onClose();
    const hash = following.current;
    following.current = null;
    if (hash) window.location.hash = hash;
  }, [onClose]);
  const close = useBackToClose(BACK_KEY, shown, closed);
  const follow = (event: React.MouseEvent) => {
    const link = (event.target as Element).closest?.("a[href]");
    if (!link || event.button || event.metaKey || event.ctrlKey) return;
    const url = new URL((link as HTMLAnchorElement).href);
    if (!url.hash || url.pathname !== window.location.pathname) return;
    event.preventDefault();
    following.current = url.hash;
    followed.current = true;
    close();
  };
  React.useEffect(() => onBusy?.(busy), [busy, onBusy]);

  // A reader who moves on while it loads cancels it, so that no popup
  // opens over what they went to: Esc, a press elsewhere, or the focus
  // leaving the button (not for the popup's own heading, as it opens).
  const arrived = React.useRef<number>(undefined);
  React.useEffect(() => {
    const anchor = request?.anchor;
    if (!busy || !anchor) return;
    const id = request.id;
    const cancel = () => {
      if (arrived.current !== id) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) cancel();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!anchor.contains(event.target as Node)) cancel();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    anchor.addEventListener("blur", cancel);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      anchor.removeEventListener("blur", cancel);
    };
  }, [busy, request, onClose]);

  // The focus back on the button once a shown popup closes, as Safari
  // does not focus a button it clicks.
  const wasShown = React.useRef(false);
  React.useEffect(() => {
    // Not after following a link: the page moves the reader there.
    if (wasShown.current && !shown && request?.anchor.isConnected)
      if (!followed.current) request.anchor.focus();
    if (!shown) followed.current = false;
    wasShown.current = shown;
  }, [shown, request]);

  const failed = React.useCallback(
    (error: unknown) => {
      // Only this request's subtree is mounted, so a failure is always
      // the reader's current request: a cancelled or replaced one has
      // gone with its boundary.
      const first = request?.headwords[0];
      if (error instanceof NotFetched && first) goTo(entryHref(first, say));
      else (window.reportError ?? console.error)(error);
      onClose();
    },
    [request, say, onClose],
  );

  const status = (
    <span role="status" style={visuallyHidden}>
      {busy && t(/*i18n*/ "Opening the entry…")}
    </span>
  );
  // Kept after closing while it slides away, unless it never showed.
  if (!View || !request || (request.closed && shownId !== request.id))
    return status;
  return (
    <>
      {status}
      <NotLoaded key={request.id} failed={failed}>
        <React.Suspense fallback={null}>
          <View
            word={request.word}
            headwords={request.headwords}
            context={request.context}
            absent={request.absent}
            anchor={request.anchor}
            wide={request.wide}
            open={open}
            say={say}
            onSay={onSay}
            onClose={close}
            onLink={follow}
            onShown={() => {
              arrived.current = request.id;
              setShownId(request.id);
            }}
          />
        </React.Suspense>
      </NotLoaded>
    </>
  );
}
