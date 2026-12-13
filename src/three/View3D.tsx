/** The shared inline and full-window shell. The scene owns its renderer and controls. */
import { Button } from "@mui/material";
import React from "react";
import { flushSync } from "react-dom";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import FullWindow, { preloadFullWindow } from "@/ui/view3d/FullWindow";
import { Cover, type CoverHandle } from "@/ui/view3d/GestureCover";
import KeysWindow, { preloadKeys, useKeys } from "@/ui/view3d/KeysWindow";
import {
  FullScreenButton,
  isKeysKey,
  useMac,
  ViewHint,
  ViewRow,
} from "@/ui/view3d/View3DControls";
import styles from "@/ui/view3d/view3d.module.css";
import { view3dBoxStyle } from "@/ui/view3d/view3dBox";
import type { Orbit, OrbitStep } from "./orbit";
import type { Viewer } from "./viewer";

export function useViewBox() {
  const box = React.useRef<HTMLDivElement>(null);
  const cover = React.useRef<CoverHandle>(null);
  const fullRef = React.useRef(false);
  return { box, cover, fullRef };
}

export function View3D({
  label,
  drawn,
  live,
  stage: { box, cover, fullRef },
  historyKey: FULL,
  controls,
  hint,
  description,
  moveLabel,
  touchHint,
}: {
  label: string;
  drawn: boolean;
  live: React.RefObject<{ viewer?: Viewer; orbit?: Orbit }>;
  stage: ReturnType<typeof useViewBox>;
  historyKey: string;
  controls?: React.ReactNode;
  hint?: string;
  description?: string;
  moveLabel?: string;
  touchHint?: string;
}) {
  const { t } = useUiLanguage();
  // The full window, shown to the reader as Full screen (plan 101): the
  // browser's full screen where it gives one, else a window-filling
  // dialog. Its own history entry, so that Back closes it, merged with
  // the page's own state (`tabletsTab`); Close, Esc and leaving the full
  // screen go back. The canvas moves into it and back: one context.
  const [full, setFull] = React.useState(false);
  // Whether the window's box is there: `full` without it is loading.
  const [shown, setShown] = React.useState(false);

  const asking = React.useRef(false);
  const closing = React.useRef(false);
  const fullButton = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const isFull = () => Boolean(window.history.state?.[FULL]);
    // An entry left open by a reload, or by the view closing under it,
    // is neutralised rather than navigated away from.
    const neutralise = () =>
      isFull() &&
      window.history.replaceState(
        { ...window.history.state, [FULL]: false },
        "",
      );
    neutralise();
    const popped = () => {
      closing.current = false;
      asking.current = false;
      setFull(isFull());
    };
    window.addEventListener("popstate", popped);
    return () => {
      window.removeEventListener("popstate", popped);
      neutralise();
    };
  }, [FULL]);
  const open = () => {
    // Once: a press while the window's code comes adds no second entry.
    if (window.history.state?.[FULL]) return;
    asking.current = true;
    window.history.pushState({ ...window.history.state, [FULL]: true }, "");
    // Mounted at once once the window's code has come, so that the full
    // screen is asked for in the click (`fullBox`); the first time, as
    // soon as it comes, within the click's activation.
    flushSync(() => setFull(true));
  };
  // Back once, however often Close or Esc is pressed before it lands.
  const close = React.useCallback(() => {
    if (!window.history.state?.[FULL]) setFull(false);
    else if (!closing.current) {
      closing.current = true;
      window.history.back();
    }
  }, [FULL]);
  // The keys' dialog (plan 110), in the window's paper while it is open.
  const fullNode = React.useRef<HTMLDivElement | null>(null);
  const keys = useKeys(() => fullNode.current);
  // The full screen left by the browser (Esc, Android's Back): closed too,
  // but for Esc in the keys' dialog over it, which the browser takes, or
  // gives the dialog too: that closes the dialog alone, the window left
  // filling the browser's.
  const { hide: hideKeys, isOpen: keysOpen, lately: keysLately } = keys;
  React.useEffect(() => {
    const left = () =>
      !document.fullscreenElement &&
      fullRef.current &&
      (keysLately() ? hideKeys() : close());
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, [close, hideKeys, keysLately, fullRef]);
  const fullBox = React.useCallback(
    (node: HTMLDivElement | null) => {
      fullRef.current = Boolean(node);
      setShown(Boolean(node));
      fullNode.current = node;
      // Into the window, so that its keys work at once, and back to its
      // button, which Safari does not focus when it is clicked: once out of
      // the full screen, which leaves nothing else focusable. Closed by
      // Close, Esc or Back, the full screen goes too, and its change, the
      // window already gone, closes nothing more.
      // The button only if the window has not opened again meanwhile.
      const focus = () =>
        (node ?? (fullRef.current ? null : fullButton.current))?.focus();
      // Back closes the window under the keys' dialog, which goes with it:
      // the focus once it has, or its trap would take the focus back.
      const keysToo = !node && keysOpen();
      if (keysToo) hideKeys();
      if (!node && document.fullscreenElement)
        Promise.resolve(document.exitFullscreen()).then(focus, focus);
      else if (keysToo) Promise.resolve().then(focus);
      else focus();
      // Asked for by Full screen only, not by Forward; an older browser's
      // request returns nothing.
      const paper = node?.parentElement;
      if (
        asking.current &&
        document.fullscreenEnabled &&
        paper?.requestFullscreen
      )
        Promise.resolve(paper.requestFullscreen()).catch(() => {});
      asking.current = false;
      // No cover left over the inline view while the window is open.
      cover.current?.settled();
      const { viewer, orbit: controls } = live.current;
      const into = node ?? box.current;
      if (!viewer || !into) return;
      viewer.moveTo(into);
      controls?.setFull(Boolean(node));
    },
    [hideKeys, keysOpen, box, fullRef, live, cover],
  );
  const keyed = (event: React.KeyboardEvent) => {
    // "?" opens the keys' dialog, once however long it is held (plan 110).
    if (isKeysKey(event)) {
      event.preventDefault();
      if (!event.repeat) keys.show();
    } else if (live.current.orbit?.key(event.nativeEvent))
      event.preventDefault();
  };
  const reset = () => live.current.orbit?.reset();
  const step = (kind: OrbitStep) => live.current.orbit?.step(kind);
  const hold = (source: string, kind: OrbitStep, on: boolean) =>
    live.current.orbit?.hold(source, kind, on) ?? false;
  const mac = useMac();
  const keysId = React.useId();
  // The view inline and in the window: focusable, named, its keys told.
  const viewProps = {
    role: "group",
    tabIndex: 0,
    "aria-roledescription": t(/*i18n*/ "3D view"),
    "aria-label": label,
    "aria-describedby": keysId,
    onKeyDown: keyed,
    // Its keys' releases may go elsewhere now (plan 107, design 4).
    onBlur: () => live.current.orbit?.letGo("keys"),
    style: view3dBoxStyle,
  };

  return (
    <>
      <div ref={box} className={styles.view3d} {...viewProps}>
        {!drawn && (
          <p className={styles.view3dStatus}>
            {t(/*i18n*/ "Loading the 3D view…")}
          </p>
        )}
        <Cover ref={cover} mac={mac} touchHint={touchHint} />
      </div>
      {/* Under the view, not over the tablet (Gadi's choice). */}
      <ViewRow reset={reset} step={step} hold={hold}>
        <FullScreenButton
          ref={fullButton}
          open={open}
          busy={full && !shown}
          preload={preloadFullWindow}
        />
      </ViewRow>
      {!shown && controls}
      {!full && (
        <ViewHint
          instructions={hint}
          full={false}
          onKeys={keys.show}
          preload={preloadKeys}
        />
      )}
      <span id={keysId} hidden>
        {description ??
          t(
            /*i18n*/ "The keys where W, A, S and D sit on an English keyboard, or the arrows, move across the tablet; those where Q and E sit turn the view, and R and F tilt it; + and − zoom. Press a key for one step, or hold it to keep going. 0 resets the view, and in full screen Esc leaves it.",
          )}{" "}
        {t(/*i18n*/ "Press ? to see the keys.")}
      </span>
      <FullWindow open={full} onClose={close} label={label}>
        {/* Its row above the tablet and its hint below, nothing over it
            (plan 105, Gadi's choice). */}
        <ViewRow
          reset={reset}
          step={step}
          hold={hold}
          className={styles.view3dFullRow}
        >
          {/* Beside Reset, as Full screen is inline, so that on a phone
              the pairs share the second line. */}
          <Button size="small" variant="outlined" onClick={close}>
            {t(/*i18n*/ "Close")}
          </Button>
        </ViewRow>
        {shown && controls}
        <div
          ref={fullBox}
          className={`${styles.view3d} ${styles.view3dFull}`}
          {...viewProps}
        />
        <ViewHint
          instructions={hint}
          full
          className={styles.view3dFullHint}
          onKeys={keys.show}
          preload={preloadKeys}
        />
      </FullWindow>
      <KeysWindow
        moveLabel={moveLabel}
        open={keys.open}
        onClose={keys.hide}
        container={() => fullNode.current?.parentElement ?? null}
      />
    </>
  );
}
