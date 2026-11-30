/**
 * The tablet as pyramids in 3D, in the page's tablet box (plan 101), which
 * `Tablet3DLoader` loads only when the reader asks for it. One renderer
 * for as long as the view is open: another tablet, version or theme
 * changes what it draws, never the WebGL context.
 */
import { Button } from "@mui/material";
import { useColorScheme } from "@mui/material/styles";
import type { TabletHighlights } from "magick-components/enochian/Tablet";
import type { TabletView } from "magick-data/enochian/tablets";
import React from "react";
import { flushSync } from "react-dom";
import {
  PerspectiveCamera,
  Raycaster,
  Scene,
  type Texture,
  Vector2,
} from "three";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import {
  type Orbit,
  type OrbitOptions,
  type OrbitStep,
  orbit,
} from "@/three/orbit";
import {
  createViewer,
  MAX_PIXEL_RATIO,
  roomEnvironment,
  type Viewer,
} from "@/three/viewer";
import FullWindow, { preloadFullWindow } from "../FullWindow";
import KeysWindow, { preloadKeys, useKeys } from "../KeysWindow";
import type { PyramidSides } from "../pyramidSidesData";
import styles from "../tablets.module.css";
import {
  FullScreenButton,
  isKeysKey,
  useMac,
  ViewHint,
  ViewRow,
} from "../View3DControls";
import { view3dBoxStyle } from "../view3dBox";
import { chosenBy, squareTints } from "./highlights";
import {
  CAMERA,
  ENVIRONMENT_INTENSITY,
  EXPOSURE,
  GROUND,
  HOME_VIEW,
} from "./look";
import { MARKS_SHEET } from "./marksSheet.generated";
import { type Tablet3DModel, tabletModel } from "./model";
import {
  marksSheetSvg,
  rasteriseSheet,
  sheetCellPixels,
  sheetTexture,
  type TabletObject,
  tabletObject,
} from "./tabletObject";

/** Why the view cannot be shown: no WebGL 2, or its code did not load. */
export type Unavailable = "webgl" | "load";

export interface Tablet3DProps {
  view: TabletView;
  /** The view's pyramids' sides, worked out ahead (plan 108). */
  sides: PyramidSides;
  /** The reversed letters drawn mirrored, as on the flat drawing. */
  mirrorReversed: boolean;
  /** The tops' letters in the Enochian font, as the flat drawing's. */
  enochian?: boolean;
  /** The view's accessible name. */
  label: string;
  /** Called when the view cannot be shown, so the page draws it flat. */
  unavailable: (why: Unavailable) => void;
  /** The flat drawing's highlights: tinted, and a click chooses by them. */
  highlights?: TabletHighlights;
  /**
   * Once, when the first frame with the tablet in it has been drawn: a
   * page's stand-in picture can go (plan 104).
   */
  onDrawn?: () => void;
}

export default function Tablet3D({
  view,
  sides,
  mirrorReversed,
  enochian = false,
  label,
  unavailable,
  highlights,
  onDrawn,
}: Tablet3DProps) {
  const { t } = useUiLanguage();
  // The scheme is read here, as by the ritual source editor, because the
  // plinth is drawn beyond CSS's reach; the view mounts after hydration.
  const ground =
    GROUND[useColorScheme().colorScheme === "dark" ? "dark" : "light"];
  const box = React.useRef<HTMLDivElement>(null);
  const [{ scene, camera }] = React.useState(() => ({
    scene: Object.assign(new Scene(), {
      environmentIntensity: ENVIRONMENT_INTENSITY,
    }),
    camera: new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far),
  }));
  const live = React.useRef<{
    viewer?: Viewer;
    orbit?: Orbit;
    tablet?: TabletObject;
    model?: Tablet3DModel;
    /** The sheet's texture in a script, made when first wanted. */
    sheet?: (enochian: boolean) => Promise<Texture>;
  }>({});
  const [drawn, setDrawn] = React.useState(false);
  const latest = React.useRef({ ground, unavailable, highlights, onDrawn });
  latest.current = { ground, unavailable, highlights, onDrawn };
  /** A click or tap at a client point: the square under it, if it may. */
  const clicked = (x: number, y: number) => {
    const { tablet } = live.current;
    const { highlights } = latest.current;
    const rect =
      live.current.viewer?.renderer.domElement.getBoundingClientRect();
    if (!tablet || !rect) return;
    const ray = new Raycaster();
    ray.setFromCamera(
      new Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        ((rect.top - y) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const hit = tablet.pick(ray.ray);
    const square = hit && chosenBy(highlights, hit);
    if (square) highlights?.onSelect?.(square);
  };
  const clickedRef = React.useRef(clicked);
  clickedRef.current = clicked;
  const cover = React.useRef<CoverHandle>(null);

  // The renderer, made once, and the mark sheet's texture for a script.
  React.useEffect(() => {
    const element = box.current;
    if (!element) return;
    let viewer: Viewer | undefined;
    let anisotropy: number;
    try {
      viewer = createViewer(element, {
        scene,
        camera,
        environment: roomEnvironment,
        resized: () => live.current.orbit?.fit(),
        // Held keys and buttons, and steps easing (plan 107).
        tick: (dt) => live.current.orbit?.tick(dt) ?? false,
        // A frame with the tablet in the scene, which it joins at once.
        drawn: () => live.current.tablet && setDrawn(true),
      });
      viewer.renderer.domElement.setAttribute("aria-hidden", "true");
      viewer.renderer.toneMappingExposure = EXPOSURE;
      anisotropy = viewer.renderer.capabilities.getMaxAnisotropy();
    } catch {
      // Its context let go before the page draws flat.
      viewer?.dispose();
      latest.current.unavailable("webgl");
      return;
    }
    const cell = sheetCellPixels(
      Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
    );
    // One script's texture at a time, within plan 101's memory budget:
    // switching back rasterises the sheet again.
    const textures = new Map<boolean, Promise<Texture>>();
    const sheet = (enochian: boolean) => {
      let texture = textures.get(enochian);
      if (!texture) {
        // Only the tablet just torn down used the other.
        for (const [script, other] of textures) {
          textures.delete(script);
          other.then(
            (made) => made.dispose(),
            () => {},
          );
        }
        texture = rasteriseSheet(
          marksSheetSvg(enochian),
          MARKS_SHEET,
          cell,
        ).then((image) => sheetTexture(image, anisotropy));
        textures.set(enochian, texture);
      }
      return texture;
    };
    live.current = { viewer, sheet };
    return () => {
      live.current.orbit?.dispose();
      live.current = {};
      for (const texture of textures.values())
        texture.then(
          (made) => made.dispose(),
          () => {},
        );
      viewer.dispose();
    };
  }, [scene, camera]);

  // The tablet, again for another tablet, version, sides or mirroring,
  // in the same renderer, with the same sheet and the reader's turn kept.
  React.useEffect(() => {
    const { viewer, sheet } = live.current;
    if (!viewer || !sheet) return;
    // On the canvas, which moves into the full window and back.
    const element = viewer.renderer.domElement;
    let tablet: TabletObject | undefined;
    let gone = false;
    // Any failure, the sheet's or in building the tablet, draws it flat.
    sheet(enochian)
      .then((texture) => {
        if (gone) return;
        const model = tabletModel(view, sides, MARKS_SHEET, {
          mirrorReversed,
        });
        tablet = tabletObject(model, MARKS_SHEET, texture, {
          ground: latest.current.ground,
        });
        tablet.setTints(squareTints(model, latest.current.highlights));
        Object.assign(live.current, { tablet, model });
        scene.add(tablet.object);
        if (live.current.orbit)
          live.current.orbit.fit(tablet.bounds, tablet.area);
        else {
          live.current.orbit = orbit(element, camera, {
            home: HOME_VIEW,
            bounds: tablet.bounds,
            area: tablet.area,
            // A square, which the closest zoom brings to most of the view.
            detail: 1,
            changed: viewer.invalidate,
            animate: viewer.animate,
            smooth: easeSteps,
            clicked: (x, y) => clickedRef.current(x, y),
            nudged: (kind) => cover.current?.nudged(kind),
            settled: () => cover.current?.settled(),
          });
          // The window may have opened before the sheet came.
          live.current.orbit.setFull(fullRef.current);
        }
        viewer.invalidate();
      })
      .catch(() => !gone && latest.current.unavailable("load"));
    return () => {
      gone = true;
      tablet?.object.removeFromParent();
      tablet?.dispose();
      // Nothing tints or picks a tablet that is gone.
      if (live.current.tablet === tablet)
        live.current.tablet = live.current.model = undefined;
    };
  }, [view, sides, mirrorReversed, enochian, scene, camera]);

  React.useEffect(() => {
    if (drawn) latest.current.onDrawn?.();
  }, [drawn]);

  // The highlights, drawn only when they change what is tinted.
  React.useEffect(() => {
    const { tablet, model, viewer } = live.current;
    if (tablet && model && tablet.setTints(squareTints(model, highlights)))
      viewer?.invalidate();
  }, [highlights]);

  // The theme.
  React.useEffect(() => {
    live.current.tablet?.setGround(ground);
    live.current.viewer?.invalidate();
  }, [ground]);

  // The full window, shown to the reader as Full screen (plan 101): the
  // browser's full screen where it gives one, else a window-filling
  // dialog. Its own history entry, so that Back closes it, merged with
  // the page's own state (`tabletsTab`); Close, Esc and leaving the full
  // screen go back. The canvas moves into it and back: one context.
  const [full, setFull] = React.useState(false);
  // Whether the window's box is there: `full` without it is loading.
  const [shown, setShown] = React.useState(false);
  const fullRef = React.useRef(false);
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
  }, []);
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
  }, []);
  // The keys' dialog (plan 110), in the window's paper while it is open.
  const keys = useKeys();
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
  }, [close, hideKeys, keysLately]);
  const fullNode = React.useRef<HTMLDivElement | null>(null);
  const fullBox = React.useCallback(
    (node: HTMLDivElement | null) => {
      fullRef.current = Boolean(node);
      setShown(Boolean(node));
      // Back closes the window under the keys' dialog: that goes with it.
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
    [hideKeys, keysOpen],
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
        <Cover ref={cover} mac={mac} />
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
      {!full && (
        <ViewHint full={false} onKeys={keys.show} preload={preloadKeys} />
      )}
      <span id={keysId} hidden>
        {t(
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
        <div
          ref={fullBox}
          className={`${styles.view3d} ${styles.view3dFull}`}
          {...viewProps}
        />
        <ViewHint
          full
          className={styles.view3dFullHint}
          onKeys={keys.show}
          preload={preloadKeys}
        />
      </FullWindow>
      <KeysWindow
        open={keys.open}
        onClose={keys.hide}
        container={() => fullNode.current?.parentElement ?? null}
      />
    </>
  );
}

/**
 * Whether a press's step may ease over a tenth of a second: only where the
 * browser says the reader has not asked for less motion, so at once where
 * it cannot tell.
 */
const easeSteps = () =>
  window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches ??
  false;

/** The history state's key for an open full window. */
const FULL = "tablet3dFull";

/** How long the cover stays after the last nudge, and its fade. */
export const COVER_MS = 1500;
const FADE_MS = 300;

type CoverHandle = Required<Pick<OrbitOptions, "nudged" | "settled">>;

/**
 * A tint over the inline view, with one line on how to turn or zoom it,
 * when the page took a gesture past it (plan 103, as an embedded map
 * does). Hidden from screen readers, which take the gestures themselves,
 * and from the pointer, so that the scroll and the tap carry on under it.
 * Its own component, so that the wheel's stream of events does not draw
 * the view again.
 */
function Cover({ ref, mac }: { ref: React.Ref<CoverHandle>; mac: boolean }) {
  const { t } = useUiLanguage();
  const [kind, setKind] = React.useState<"touch" | "wheel" | null>(null);
  const [fading, setFading] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  // Once it shows, a nudge only restarts its time: the same state set
  // again draws nothing.
  React.useImperativeHandle(
    ref,
    () => ({
      nudged(next) {
        setKind(next);
        setFading(false);
        clearTimeout(timer.current);
        // Faded, unless the reader asks for less motion (the CSS), then gone.
        timer.current = setTimeout(() => {
          setFading(true);
          timer.current = setTimeout(() => setKind(null), FADE_MS);
        }, COVER_MS);
      },
      settled() {
        clearTimeout(timer.current);
        setKind(null);
      },
    }),
    [],
  );
  React.useEffect(() => () => clearTimeout(timer.current), []);
  if (!kind) return null;
  return (
    <div
      className={styles.view3dCover}
      data-fading={fading || undefined}
      aria-hidden="true"
    >
      <span>
        {kind === "touch"
          ? t(/*i18n*/ "Use two fingers to turn the tablet.")
          : mac
            ? t(/*i18n*/ "Use ⌘ and the wheel to zoom.")
            : t(/*i18n*/ "Use Ctrl and the wheel to zoom.")}
      </span>
    </div>
  );
}
