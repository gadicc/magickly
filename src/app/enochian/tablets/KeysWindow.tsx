"use client";
/**
 * The keys' dialog (plan 110) as the 3D view holds it: whether it is
 * open, where the focus goes back to, and its code, fetched the first
 * time it is asked for (or a moment before, as the "?" button is pressed
 * or focused). Outside `three/`, so the dialog's chunk holds no 3D
 * module and stays out of the view's lazy JS. If its code cannot be
 * loaded, it closes again, and the next open fetches it afresh.
 */
import React from "react";
import { NotLoaded } from "@/ui/NotLoaded";
import { importKeys } from "./fullWindowDialog";
import type { KeysCloseReason, KeysDialogProps } from "./KeysDialog";

/** Starts fetching the dialog's code before the reader opens it. */
export const preloadKeys = () => {
  importKeys().catch(() => {});
};

/**
 * The dialog's state: `show` opens it, from the element to focus again
 * when it closes (by default the one focused now), `hide` closes it,
 * with MUI's reason where there is one. `isOpen` and `lately` read it
 * outside a render: `lately` is also true for a second after Esc closed
 * it, as the browser may give Esc to the dialog as well as leaving its
 * full screen with it. `inside`, if given, is the view in the full
 * window while it is open: the focus goes there instead when the
 * element the dialog came from is not in the window (the window opened
 * while the dialog's code came).
 */
export function useKeys(inside?: () => HTMLElement | null) {
  const [open, setOpen] = React.useState(false);
  const state = React.useRef({ open: false, escaped: -Infinity });
  const from = React.useRef<HTMLElement | null>(null);
  const show = React.useCallback((opener?: HTMLElement | null) => {
    from.current =
      opener ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    state.current.open = true;
    setOpen(true);
  }, []);
  const hide = React.useCallback((reason?: KeysCloseReason) => {
    if (state.current.open && reason === "escapeKeyDown")
      state.current.escaped = performance.now();
    state.current.open = false;
    setOpen(false);
  }, []);
  const isOpen = React.useCallback(() => state.current.open, []);
  const lately = React.useCallback(
    () =>
      state.current.open || performance.now() - state.current.escaped < 1000,
    [],
  );
  // Back where it came from, if that is still on the page and in the
  // window where one is open: not the full window's box after Back has
  // closed the window under it, nor the inline view under the window.
  const was = React.useRef(false);
  const latest = React.useRef(inside);
  latest.current = inside;
  React.useEffect(() => {
    if (was.current && !open) {
      const view = latest.current?.();
      const pane = view?.parentElement;
      const back = pane && !pane.contains(from.current) ? view : from.current;
      if (back?.isConnected) back.focus();
    }
    was.current = open;
  }, [open]);
  return { open, show, hide, isOpen, lately };
}

export default function KeysWindow(props: KeysDialogProps) {
  const [attempt, setAttempt] = React.useState(0);
  const [asked, setAsked] = React.useState(props.open);
  if (props.open && !asked) setAsked(true);
  // A fresh `lazy` for each attempt, since React keeps a rejection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one per attempt
  const Dialog = React.useMemo(
    () => (asked ? React.lazy(importKeys) : null),
    [asked, attempt],
  );
  const { onClose } = props;
  const failed = React.useCallback(() => {
    setAsked(false);
    setAttempt((count) => count + 1);
    onClose();
  }, [onClose]);
  if (!Dialog) return null;
  return (
    <NotLoaded key={attempt} failed={failed}>
      <React.Suspense fallback={null}>
        <Dialog {...props} />
      </React.Suspense>
    </NotLoaded>
  );
}
