/**
 * The tablet as pyramids in 3D, in the page's tablet box (plan 101), which
 * `Tablet3DLoader` loads only when the reader asks for it. One renderer
 * for as long as the view is open: another tablet, version or theme
 * changes what it draws, never the WebGL context.
 */
import { useColorScheme } from "@mui/material/styles";
import type { TabletHighlights } from "magick-components/enochian/Tablet";
import type { TabletView } from "magick-data/enochian/tablets";
import React from "react";
import {
  PerspectiveCamera,
  Raycaster,
  Scene,
  type Texture,
  Vector2,
} from "three";
import { type Orbit, orbit } from "@/three/orbit";
import { useViewBox, View3D } from "@/three/View3D";
import {
  createViewer,
  MAX_PIXEL_RATIO,
  roomEnvironment,
  type Viewer,
} from "@/three/viewer";
import type { PyramidSides } from "../pyramidSidesData";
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
  // The scheme is read here, as by the ritual source editor, because the
  // plinth is drawn beyond CSS's reach; the view mounts after hydration.
  const ground =
    GROUND[useColorScheme().colorScheme === "dark" ? "dark" : "light"];
  const stage = useViewBox();
  const { box, cover, fullRef } = stage;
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
  }, [scene, camera, box]);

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
  }, [view, sides, mirrorReversed, enochian, scene, camera, cover, fullRef]);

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

  return (
    <View3D
      stage={stage}
      live={live}
      drawn={drawn}
      label={label}
      historyKey="tablet3dFull"
    />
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
