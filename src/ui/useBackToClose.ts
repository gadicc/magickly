"use client";

import React from "react";

/**
 * Back closes what is shown, as Back closes the dictionary's entry and
 * the 3D view's full window (plan 112, decision 3), with no change of
 * URL: while `shown`, the history has an entry of its own, marked by
 * `key` in its state beside the page's (Next's included). Back leaves
 * it and calls `onClosed`; the returned `close`, for Close, Esc and a
 * click outside, goes back once, however often it is pressed before
 * Back lands. An entry left by a reload is neutralised in place, so that
 * the next Back leaves the page as the reader expects.
 */
export function useBackToClose(
  key: string,
  shown: boolean,
  onClosed: () => void,
) {
  const closing = React.useRef(false);
  const latest = React.useRef(onClosed);
  latest.current = onClosed;
  const ours = React.useCallback(
    () => Boolean(window.history.state?.[key]),
    [key],
  );
  React.useEffect(() => {
    const neutralise = () =>
      ours() &&
      window.history.replaceState(
        { ...window.history.state, [key]: false },
        "",
      );
    neutralise();
    const popped = () => {
      closing.current = false;
      if (!ours()) latest.current();
    };
    window.addEventListener("popstate", popped);
    return () => {
      window.removeEventListener("popstate", popped);
      neutralise();
    };
  }, [key, ours]);
  React.useEffect(() => {
    if (shown && !ours())
      window.history.pushState({ ...window.history.state, [key]: true }, "");
  }, [key, ours, shown]);
  return React.useCallback(() => {
    if (!ours()) latest.current();
    else if (!closing.current) {
      closing.current = true;
      window.history.back();
    }
  }, [ours]);
}
