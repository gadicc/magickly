"use client";
/**
 * The 3D view's row of buttons and its hint (plans 101, 103 and 105),
 * outside `three/`: the view (`Tablet3D`) draws them live, and the box
 * standing in for it before its code arrives (`View3DStandIn`) draws
 * them disabled, so nothing below the view moves when it comes (plan
 * 104). No three.js here.
 */
import { Button, type ButtonProps, useMediaQuery } from "@mui/material";
import type React from "react";
import { useRef, useSyncExternalStore } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiRichText from "@/i18n/UiRichText";
import type { OrbitStep } from "@/three/orbit";
import { visuallyHidden } from "@/ui/visuallyHidden";
import styles from "./view3d.module.css";
import { view3dBoxStyle } from "./view3dBox";

/** A Mac, whose readers zoom with ⌘ and the wheel. */
const onMac = () => {
  const { userAgentData } = navigator as {
    userAgentData?: { platform: string };
  };
  return /mac/i.test(userAgentData?.platform || navigator.platform || "");
};

/** Whether the reader is on a Mac: false on the server and at hydration. */
export const useMac = () => useSyncExternalStore(noChange, onMac, () => false);
const noChange = () => () => {};

/**
 * The line under the view on how to turn and zoom it, inline or in the
 * window, and with a mouse how to move across it (plan 106): Shift-drag
 * first, which a Mac's trackpad has as readily as a mouse.
 */
export function useViewHint(full: boolean) {
  const { t } = useUiLanguage();
  const coarse = useMediaQuery("(pointer: coarse)");
  const mac = useMac();
  if (full)
    return coarse
      ? t(/*i18n*/ "One finger or two turn the tablet, and a pinch zooms.")
      : t(
          /*i18n*/ "Drag to turn the tablet, Shift-drag or right-drag to move, and use the wheel to zoom.",
        );
  return coarse
    ? t(
        /*i18n*/ "Turn the tablet with two fingers, pinch to zoom, and tap a square to choose it.",
      )
    : mac
      ? t(
          /*i18n*/ "Drag to turn the tablet, Shift-drag or right-drag to move, ⌘ and the wheel zoom, and a click chooses a square.",
        )
      : t(
          /*i18n*/ "Drag to turn the tablet, Shift-drag or right-drag to move, Ctrl and the wheel zoom, and a click chooses a square.",
        );
}

const KEYS_HINT = /*i18n*/ {
  id: "Keys: press <0>?</0>",
  comment:
    "Ends the hint under the 3D view; <0>?</0> is a small button showing the ? key, which opens a dialog listing the view's keyboard keys",
};

/**
 * The hint under the view (`useViewHint`), ending "Keys: press ?", the
 * "?" a small button that opens the keys' dialog as the key does (plan
 * 110). Left out by CSS where the only pointer is coarse, a touch screen
 * with no keyboard, so the line is rendered once whatever the pointer.
 * Without `onKeys`, the button is disabled: the view is on its way.
 */
export function ViewHint({
  instructions,
  full,
  className = "",
  onKeys,
  preload,
}: {
  full: boolean;
  instructions?: string;
  className?: string;
  /** Opens the dialog, from the button, to focus again when it closes. */
  onKeys?: (from: HTMLElement) => void;
  preload?: () => void;
}) {
  const { t } = useUiLanguage();
  const hint = useViewHint(full);
  // Its name holds what it shows (WCAG 2.5.3), for voice control.
  const name = t(/*i18n*/ "Show the keys (?)");
  return (
    <p className={`${styles.view3dHint} ${className}`}>
      {instructions ?? hint}{" "}
      <span className={styles.view3dKeysHint}>
        <UiRichText
          message={KEYS_HINT.id}
          components={{
            0: (
              <button
                type="button"
                className={styles.view3dKeysButton}
                aria-label={name}
                title={name}
                aria-haspopup="dialog"
                disabled={!onKeys}
                onClick={(event) => onKeys?.(event.currentTarget)}
                onPointerDown={preload}
                onFocus={preload}
              />
            ),
          }}
        />
      </span>
    </p>
  );
}

/**
 * "?" as typed, whatever key makes it on the layout (plan 110), which
 * opens and closes the keys' dialog; not with Ctrl or ⌘ (but AltGr),
 * which are the browser's, nor while composing text. Repeats included:
 * the caller swallows them without toggling again.
 */
export const isKeysKey = (event: React.KeyboardEvent) =>
  event.key === "?" &&
  !event.metaKey &&
  !(event.ctrlKey && !event.getModifierState("AltGraph")) &&
  !event.nativeEvent.isComposing;

/** Keep one translated name when a narrow row switches to icons. */
function CameraButton({
  label,
  icon,
  ...props
}: ButtonProps & { label: string; icon: string }) {
  return (
    <Button
      {...props}
      className={styles.cameraButton}
      aria-label={label}
      title={label}
      size="small"
      variant="outlined"
    >
      <span className={styles.cameraLabel}>{label}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={icon} />
      </svg>
    </Button>
  );
}

/**
 * Full screen inline, Close in the window. While the window's code comes
 * (plan 104) it is busy: dimmed, marked `aria-disabled` to match how it
 * looks, and said by a polite status, since `aria-busy` on a button is
 * silent for most screen readers (plan 106, design 10). The code is
 * fetched as the reader presses or focuses it (`preload`), not as a
 * pointer passes over it, so that a page scrolled under a resting mouse
 * fetches nothing. With neither action, the view is still on its way.
 */
export function FullScreenButton({
  ref,
  open,
  close,
  busy = false,
  preload,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  open?: () => void;
  close?: () => void;
  busy?: boolean;
  preload?: () => void;
}) {
  const { t } = useUiLanguage();
  return (
    <>
      <CameraButton
        ref={ref}
        label={close ? t(/*i18n*/ "Close") : t(/*i18n*/ "Full screen")}
        icon={
          close
            ? "M6 6l12 12M18 6 6 18"
            : "M4 14v6h6M14 4h6v6M4 20l6-6M14 10l6-6"
        }
        onClick={close ?? open}
        disabled={!close && !open}
        onPointerDown={preload}
        onFocus={preload}
        aria-busy={busy}
        aria-disabled={busy || undefined}
      />
      <span role="status" style={visuallyHidden}>
        {busy && t(/*i18n*/ "Opening the full screen…")}
      </span>
    </>
  );
}

/** A step button held down (`on`) or let go: whether it glided. */
type Hold = (source: string, kind: OrbitStep, on: boolean) => boolean;

/**
 * The row: Reset, the second button (Full screen inline, Close in the
 * window), then the zoom and turn pairs, which glide while held (`hold`,
 * plan 107). Without `reset` and `step`, every button is disabled: the
 * view is still on its way.
 */
export function ViewRow({
  reset,
  step,
  hold,
  className = "",
  children,
}: {
  reset?: () => void;
  step?: (kind: OrbitStep) => void;
  hold?: Hold;
  className?: string;
  children: React.ReactNode;
}) {
  const { t } = useUiLanguage();
  return (
    <div className={`${styles.view3dRow} ${className}`}>
      <CameraButton
        label={t(/*i18n*/ "Reset")}
        icon="M12 2v3m0 14v3M2 12h3m14 0h3M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0"
        onClick={reset}
        disabled={!reset}
      />
      {children}
      <Steps step={step} hold={hold} />
    </div>
  );
}

/**
 * The zoom and turn buttons (plan 105, design 8): two joined pairs at the
 * row's end, zoom out and in, then turn anticlockwise and clockwise,
 * each pair a named group and each button named and titled, stepping as
 * the keys do. The turn pair keeps its order, and its arrows their way
 * round, right to left, so that anticlockwise is on the left in Hebrew
 * too.
 *
 * Held (plan 107, design 7): a tap is the click, which steps; the main
 * pointer held past about 0.3 s glides, as the key does, and the click
 * its release brings steps nothing. Without pointer capture, the hold
 * ends when the pointer comes up, is cancelled (a scroll), leaves or
 * loses its capture, and when the button held loses the focus; the view
 * lets every hold go when the window or the page is left. A long press
 * on a phone glides, rather than selecting or opening a menu. The
 * keyboard's Enter and Space, and a screen reader's click, step as
 * before.
 */
function Steps({
  step,
  hold,
}: {
  step?: (kind: OrbitStep) => void;
  hold?: Hold;
}) {
  const { t } = useUiLanguage();
  // The press on a step button: which, whether it still holds, and
  // whether its hold glided. Then the release of one that glided, whose
  // click steps nothing; and the last pointer pressed, for a menu that
  // does not say.
  const pressed = useRef<{
    kind: OrbitStep;
    holding: boolean;
    glided: boolean;
  } | null>(null);
  const swallow = useRef<{ kind: OrbitStep; at: number } | null>(null);
  const pressedBy = useRef("");
  // Only the button held: a press on another takes the focus from this
  // one, and its blur, which comes after that press, must not end it.
  const stop = (kind: OrbitStep) => {
    const press = pressed.current;
    if (press?.kind !== kind || !press.holding) return;
    press.holding = false;
    if (hold?.(`button:${kind}`, kind, false)) press.glided = true;
  };
  const button = (kind: OrbitStep, name: string, icon: string) => (
    <Button
      size="small"
      variant="outlined"
      aria-label={name}
      title={name}
      disabled={!step}
      onPointerDown={(event) => {
        pressedBy.current = event.pointerType;
        if (pressed.current) stop(pressed.current.kind);
        pressed.current = null;
        swallow.current = null;
        if (!hold || !event.isPrimary || event.button !== 0) return;
        pressed.current = { kind, holding: true, glided: false };
        hold(`button:${kind}`, kind, true);
      }}
      // Only a release brings a click: then, if the hold glided, the click
      // that follows soon on this button steps nothing.
      onPointerUp={(event) => {
        stop(kind);
        if (pressed.current?.kind === kind && pressed.current.glided)
          swallow.current = { kind, at: event.timeStamp };
        pressed.current = null;
      }}
      onPointerCancel={() => stop(kind)}
      onPointerLeave={() => stop(kind)}
      onLostPointerCapture={() => stop(kind)}
      onBlur={() => stop(kind)}
      onKeyDown={() => {
        swallow.current = null;
      }}
      onClick={(event) => {
        const after = swallow.current;
        swallow.current = null;
        if (after?.kind === kind && event.timeStamp - after.at < SWALLOW_MS)
          return;
        step?.(kind);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={icon} />
      </svg>
    </Button>
  );
  return (
    <div
      className={styles.view3dSteps}
      onContextMenu={(event) => {
        const by =
          (event.nativeEvent as Partial<PointerEvent>).pointerType ||
          pressedBy.current;
        if (by === "touch") event.preventDefault();
      }}
    >
      <div role="group" aria-label={t(/*i18n*/ "Zoom")}>
        {button("out", t(/*i18n*/ "Zoom out"), "M6 12h12")}
        {button("in", t(/*i18n*/ "Zoom in"), "M6 12h12M12 6v12")}
      </div>
      <div role="group" aria-label={t(/*i18n*/ "Turn")} dir="ltr">
        {button("right", t(/*i18n*/ "Turn anticlockwise"), ANTICLOCKWISE)}
        {button("left", t(/*i18n*/ "Turn clockwise"), CLOCKWISE)}
      </div>
    </div>
  );
}

/**
 * How soon after a hold's release its click comes: a click later than
 * this is another's (a screen reader's, say), and steps.
 */
const SWALLOW_MS = 1000;

/**
 * The turn buttons, named and drawn by how the tablet turns seen from
 * above (Gadi's choice from the built view, 29 November 2026): on the
 * left, an arrow against the clock (three quarters of a circle from 9
 * o'clock, its head at 12 pointing left), turning the tablet
 * anticlockwise, as E does (turning the viewer right, plan 109), the
 * near edge moving right; on the right, an arrow with the clock (from 3
 * o'clock, its head pointing right), turning it clockwise, as Q and a
 * drag to the left do.
 */
const ANTICLOCKWISE = "M5 13a7 7 0 1 0 7-7M14.5 3.5 12 6l2.5 2.5";
const CLOCKWISE = "M19 13a7 7 0 1 1-7-7M9.5 3.5 12 6l-2.5 2.5";

/**
 * The view's place before it is drawn: its box, saying it is loading,
 * with the row disabled and the hint under it, as the view will have
 * them. `waiting`: the view comes only when asked (Save-Data), so the
 * box says nothing is loading; `bare`: the box alone, where the view
 * will not come.
 */
export function View3DStandIn({
  bare = false,
  waiting = false,
}: {
  bare?: boolean;
  waiting?: boolean;
}) {
  const { t } = useUiLanguage();
  return (
    <>
      <div className={styles.view3d} style={view3dBoxStyle}>
        {!bare && !waiting && (
          <p className={styles.view3dStatus}>
            {t(/*i18n*/ "Loading the 3D view…")}
          </p>
        )}
      </div>
      {!bare && (
        <>
          <ViewRow>
            <FullScreenButton />
          </ViewRow>
          <ViewHint full={false} />
        </>
      )}
    </>
  );
}
