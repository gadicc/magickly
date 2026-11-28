/**
 * The tablet as pyramids in 3D, in the page's tablet box (plan 101), which
 * `Tablet3DLoader` loads only when the reader asks for it. One renderer
 * for as long as the view is open: another tablet, version or theme
 * changes what it draws, never the WebGL context.
 */
import { Button, Dialog, useMediaQuery } from "@mui/material";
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
import { type Orbit, type OrbitView, orbit } from "@/three/orbit";
import {
  createViewer,
  MAX_PIXEL_RATIO,
  roomEnvironment,
  type Viewer,
} from "@/three/viewer";
import styles from "../tablets.module.css";
import { chosenBy, squareTints } from "./highlights";
import { ENVIRONMENT_INTENSITY, EXPOSURE, HOME_ELEVATION } from "./look";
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
}

/** From the tablet's near edge, 45° up (plan 102). */
export const HOME_VIEW: Readonly<OrbitView> = Object.freeze({
  azimuth: 0,
  elevation: (HOME_ELEVATION * Math.PI) / 180,
  zoom: 1,
});

/**
 * The plinth under the tablet, in each scheme, a warm grey and a slate;
 * the box's background is CSS's.
 */
const GROUND = { light: "#8f8a80", dark: "#4a5262" } as const;

export default function Tablet3D({
  view,
  mirrorReversed,
  enochian = false,
  label,
  unavailable,
  highlights,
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
    camera: new PerspectiveCamera(30, 1, 0.1, 100),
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
  const latest = React.useRef({ ground, unavailable, highlights });
  latest.current = { ground, unavailable, highlights };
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
        ).then((image) => sheetTexture(image, Math.min(8, anisotropy)));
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

  // The tablet, again for another tablet, version or mirroring, in the
  // same renderer, with the same sheet and the reader's turn kept.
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
        const model = tabletModel(view, MARKS_SHEET, { mirrorReversed });
        tablet = tabletObject(model, MARKS_SHEET, texture, {
          ground: latest.current.ground,
        });
        tablet.setTints(squareTints(model, latest.current.highlights));
        Object.assign(live.current, { tablet, model });
        scene.add(tablet.object);
        if (live.current.orbit) live.current.orbit.fit(tablet.bounds);
        else {
          live.current.orbit = orbit(element, camera, {
            home: HOME_VIEW,
            bounds: tablet.bounds,
            changed: viewer.invalidate,
            clicked: (x, y) => clickedRef.current(x, y),
          });
          // The window may have opened before the sheet came.
          live.current.orbit.setFull(fullRef.current);
        }
        viewer.invalidate();
        setDrawn(true);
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
  }, [view, mirrorReversed, enochian, scene, camera]);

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
  const fullRef = React.useRef(false);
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
      setFull(isFull());
    };
    window.addEventListener("popstate", popped);
    return () => {
      window.removeEventListener("popstate", popped);
      neutralise();
    };
  }, []);
  const open = () => {
    window.history.pushState({ ...window.history.state, [FULL]: true }, "");
    // Mounted at once, so that the full screen is asked for in the click.
    flushSync(() => setFull(true));
    const paper = fullNode.current?.parentElement;
    // An older browser's request returns nothing.
    if (document.fullscreenEnabled && paper?.requestFullscreen)
      Promise.resolve(paper.requestFullscreen()).catch(() => {});
  };
  // Back once, however often Close or Esc is pressed before it lands.
  const close = React.useCallback(() => {
    if (!window.history.state?.[FULL]) setFull(false);
    else if (!closing.current) {
      closing.current = true;
      window.history.back();
    }
  }, []);
  // The full screen left by the browser (Esc, Android's Back): closed too.
  React.useEffect(() => {
    const left = () =>
      !document.fullscreenElement && fullRef.current && close();
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, [close]);
  const fullNode = React.useRef<HTMLDivElement | null>(null);
  const fullBox = React.useCallback((node: HTMLDivElement | null) => {
    fullRef.current = Boolean(node);
    fullNode.current = node;
    // Into the window, so that its keys work at once, and back to its
    // button, which Safari does not focus when it is clicked: once out of
    // the full screen, which leaves nothing else focusable. Closed by
    // Close, Esc or Back, the full screen goes too, and its change, the
    // window already gone, closes nothing more.
    // The button only if the window has not opened again meanwhile.
    const focus = () =>
      (node ?? (fullRef.current ? null : fullButton.current))?.focus();
    if (!node && document.fullscreenElement)
      Promise.resolve(document.exitFullscreen()).then(focus, focus);
    else focus();
    const { viewer, orbit: controls } = live.current;
    const into = node ?? box.current;
    if (!viewer || !into) return;
    viewer.moveTo(into);
    controls?.setFull(Boolean(node));
  }, []);
  const keyed = (event: React.KeyboardEvent) => {
    if (live.current.orbit?.key(event.nativeEvent)) event.preventDefault();
  };
  const reset = () => live.current.orbit?.reset();
  const coarse = useMediaQuery("(pointer: coarse)");
  const keysId = React.useId();
  const hint = full
    ? coarse
      ? t(/*i18n*/ "One finger turns the tablet, and two zoom.")
      : t(/*i18n*/ "Drag to turn the tablet, and use the wheel to zoom.")
    : coarse
      ? t(
          /*i18n*/ "Tap a square to choose it. To turn the tablet, view it full screen.",
        )
      : t(
          /*i18n*/ "Drag to turn the tablet, Ctrl and the wheel zoom, and a click chooses a square.",
        );
  // The view inline and in the window: focusable, named, its keys told.
  const viewProps = {
    role: "group",
    tabIndex: 0,
    "aria-roledescription": t(/*i18n*/ "3D view"),
    "aria-label": label,
    "aria-describedby": keysId,
    onKeyDown: keyed,
  };

  return (
    <>
      <div ref={box} className={styles.view3d} {...viewProps}>
        {!drawn && (
          <p className={styles.view3dStatus}>
            {t(/*i18n*/ "Loading the 3D view…")}
          </p>
        )}
      </div>
      {/* Under the view, not over the tablet (Gadi's choice). */}
      <div className={styles.view3dRow}>
        <Button size="small" variant="outlined" onClick={reset}>
          {t(/*i18n*/ "Reset")}
        </Button>
        <Button ref={fullButton} size="small" variant="outlined" onClick={open}>
          {t(/*i18n*/ "Full screen")}
        </Button>
      </div>
      {!full && <p className={styles.view3dHint}>{hint}</p>}
      <span id={keysId} hidden>
        {t(
          /*i18n*/ "The arrow keys turn the tablet, + and − zoom, 0 resets the view, and in full screen Esc leaves it.",
        )}
      </span>
      <Dialog
        fullScreen
        open={full}
        onClose={close}
        transitionDuration={0}
        // The name on the dialog itself, not on MUI's presentation root.
        slotProps={{ paper: { "aria-label": label } }}
      >
        <div
          ref={fullBox}
          className={`${styles.view3d} ${styles.view3dFull}`}
          {...viewProps}
        >
          <div className={styles.view3dButtons}>
            <Button size="small" variant="outlined" onClick={reset}>
              {t(/*i18n*/ "Reset")}
            </Button>
            <Button size="small" variant="outlined" onClick={close}>
              {t(/*i18n*/ "Close")}
            </Button>
          </div>
          <p className={`${styles.view3dHint} ${styles.view3dFullHint}`}>
            {hint}
          </p>
        </div>
      </Dialog>
    </>
  );
}

/** The history state's key for an open full window. */
const FULL = "tablet3dFull";
