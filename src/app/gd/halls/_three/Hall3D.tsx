"use client";

import { Button } from "@mui/material";
import React from "react";
import { PerspectiveCamera, Raycaster, Scene, Vector2 } from "three";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { type Orbit, orbit } from "@/three/orbit";
import { useViewBox, View3D } from "@/three/View3D";
import { createViewer, type Viewer } from "@/three/viewer";
import styles from "../preview.module.css";
import type { ScenePlan } from "../scenePlan";
import { tabletSettings } from "../tabletSettings";
import { furnish } from "./model";
import { room, scales } from "./room";
import { destination, subject, walk } from "./visit";

interface Live {
  viewer?: Viewer;
  orbit?: Orbit;
  model?: ReturnType<typeof furnish>;

  last?: { x: number; z: number; view: Orbit["view"] };
}

export default function Hall3D({
  plan,
  gateway,
  publicHall,
  unavailable,
}: {
  plan: ScenePlan;
  publicHall?: boolean;
  gateway: ReturnType<typeof import("@/app/vr/useGateway").useGateway>;
  unavailable: () => void;
}) {
  const { t, locale } = useUiLanguage();
  const settings = React.useMemo(() => tabletSettings(t, locale), [t, locale]);
  const [scale, setScale] = React.useState(0.5);
  const [study, setStudy] = React.useState(false);
  const [inside, setInside] = React.useState(false);
  const [drawn, setDrawn] = React.useState(false);
  const { vr, open, mode, active, preferences } = gateway;
  React.useEffect(() => {
    preferences.current = () => ({
      size: scales.indexOf(scale),
      study,
      latin: settings.latin,
      raised: settings.raised,
    });
    return () => {
      preferences.current = undefined;
    };
  }, [preferences, scale, study, settings]);
  React.useEffect(() => () => active.current?.(), [active]);
  const busy = !!mode;
  const popup = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    if (!mode) {
      if (popup.current?.open) popup.current.close();
      live.current.viewer?.invalidate();
    }
  }, [mode]);
  const hall = React.useMemo(() => room(plan, scale), [plan, scale]);
  const walking = inside && hall.walkable;
  const stage = useViewBox();
  const { box, cover, fullRef } = stage;
  const [{ scene, camera }] = React.useState(() => ({
    scene: new Scene(),
    camera: new PerspectiveCamera(),
  }));
  const live = React.useRef<Live>({});
  React.useEffect(() => {
    const state = live.current;
    if (!box.current) return;
    try {
      const viewer = createViewer(box.current, {
        scene,
        camera,
        resized: () => state.orbit?.fit(),
        drawn: () => {
          if (viewer.frames === 1) setDrawn(true);
        },
        tick(dt) {
          const moving = state.orbit?.tick(dt);
          const ambient = !active.current && state.model?.tick(dt);
          return !!(moving || ambient);
        },
      });
      state.viewer = viewer;
      viewer.renderer.domElement.setAttribute("aria-hidden", "true");
      return () => {
        viewer.dispose();
        state.viewer = undefined;
      };
    } catch {
      unavailable();
    }
  }, [box, scene, camera, unavailable, active]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: changes to launch status must not dispose a live room
  React.useEffect(() => {
    const state = live.current;
    if (!state.viewer) return;
    try {
      const model = furnish(hall, state.viewer.invalidate, settings, (name) => {
        const dialog = popup.current;
        const target = state.viewer?.renderer.domElement;
        if (!target || !dialog || dialog.open || active.current) return;
        state.orbit?.letGo();
        dialog.showModal();
        void open("screen", target, { tablet: name, latin: settings.latin });
      });
      state.model = model;
      scene.add(model.root);
      return () => {
        model.dispose();
        state.model = undefined;
      };
    } catch {
      unavailable();
    }
  }, [scene, hall, unavailable, settings]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every new hall has fresh lights
  React.useEffect(() => {
    live.current.model?.lighting(study);
    live.current.viewer?.invalidate();
  }, [study, hall, settings]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tablet labels also rebuild the model captured by picking
  React.useEffect(() => {
    const state = live.current;
    const { viewer, model } = state;
    if (!viewer || !model) return;
    model.shell.visible = walking;
    camera.zoom = 1;
    camera.fov = walking ? 65 : 38;
    camera.near = 0.03;
    camera.far = 100;
    camera.updateProjectionMatrix();
    const canvas = viewer.renderer.domElement;
    const walker = walking ? walk(hall, camera) : undefined;
    const { edge, east, start } = hall;
    const controls = orbit(canvas, camera, {
      home: {
        azimuth: walking ? Math.atan2(start.x, start.z) : 0,
        elevation: walking ? 0.17 : 0.94,
        zoom: 1,
      },
      bounds: [-edge, edge].flatMap((x) =>
        [0, 2.35].flatMap((y) =>
          [east, hall.west].map((z) => [x, y, z] as const),
        ),
      ),
      walk: walker,
      detail: 0.45,
      inspect: walking ? undefined : { floor: 1.45 },
      changed: viewer.invalidate,
      animate: viewer.animate,
      smooth: () =>
        window.matchMedia?.("(prefers-reduced-motion: no-preference)")
          ?.matches ?? false,
      nudged: (kind) => cover.current?.nudged(kind),
      settled: () => cover.current?.settled(),
      clicked(x, y) {
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const at = new Vector2(
          (2 * (x - left)) / width - 1,
          1 - (2 * (y - top)) / height,
        );
        const cast = new Raycaster();
        cast.setFromCamera(at, camera);
        const plaque = model.boards?.pick(cast.ray);
        if (plaque) return plaque.select();
        if (!walker) {
          const hit = subject(hall, cast.ray);
          if (hit) {
            controls.set(hit.view);
            controls.focus(hit.point, hit.span);
          }
          return;
        }
        const hit = destination(hall, cast.ray);
        if (hit) {
          walker.go(hit);
          controls.fit();
        }
      },
    });
    if (walker && state.last) {
      const { x, z, view } = state.last;
      const place = { x: x * hall.s, z: z * hall.s };
      if (hall.free(place)) {
        walker.go(place);
        controls.set(view);
      }
    }
    controls.setFull(fullRef.current);
    state.orbit = controls;
    viewer.invalidate();
    return () => {
      state.last = walker
        ? {
            x: camera.position.x / hall.s,
            z: camera.position.z / hall.s,
            view: controls.view,
          }
        : undefined;
      controls.dispose();
      state.orbit = undefined;
    };
  }, [camera, cover, fullRef, hall, walking, settings]);
  const options = (
    <div className={styles.options}>
      <Button
        size="small"
        variant="contained"
        disabled={busy || !hall.walkable}
        onClick={() => {
          setInside(!walking);
          live.current.viewer?.renderer.domElement.parentElement?.focus({
            preventScroll: true,
          });
        }}
      >
        {walking ? t(/*i18n*/ "Overview") : t(/*i18n*/ "Walk inside")}
      </Button>
      <Button
        size="small"
        variant="outlined"
        disabled={busy}
        onClick={() => setStudy(!study)}
      >
        {study ? t(/*i18n*/ "Ceremonial light") : t(/*i18n*/ "Study light")}
      </Button>
      <select
        dir="ltr"
        disabled={busy}
        aria-label={t(/*i18n*/ "Illustrative hall size in metres")}
        value={scale}
        onChange={(e) => setScale(Number(e.target.value))}
      >
        {scales.map((s) => (
          <option value={s} key={s}>
            {16 * s} × {Number(((16 + plan.dais) * s).toFixed(2))} m
          </option>
        ))}
      </select>
      {vr && !publicHall && hall.walkable && (
        <Button
          variant="outlined"
          disabled={busy}
          onClick={(e) =>
            open("immersive-vr", e.currentTarget, {
              custom: plan,
              size: scales.indexOf(scale),
              study,
              latin: settings.latin,
              raised: settings.raised,
            })
          }
        >
          {t(/*i18n*/ "Enter VR")}
        </Button>
      )}
      {!hall.walkable && (
        <span role="status">
          {hall.supported
            ? t(/*i18n*/ "Walking needs a clear starting position.")
            : t(
                /*i18n*/ "This 3D preview is incomplete. Check the floor plan for the full layout.",
              )}
        </span>
      )}
    </div>
  );
  return (
    <>
      <dialog
        className={styles.tablet}
        ref={popup}
        aria-label={t(/*i18n*/ "Walk among pyramids")}
        onCancel={() => gateway.active.current?.()}
      >
        <div ref={gateway.dialogBox} className={styles.stage} />
        {gateway.loading && (
          <p role="status">{t(/*i18n*/ "Loading the 3D view…")}</p>
        )}
        <div className={styles.options}>
          {gateway.actions.map((a) => (
            <Button key={a.label} onClick={a.run}>
              {a.label}
            </Button>
          ))}
          <Button onClick={() => gateway.active.current?.()}>
            {t(/*i18n*/ "Return to hall")}
          </Button>
        </div>
      </dialog>
      <View3D
        stage={stage}
        live={live}
        drawn={drawn}
        label={t(/*i18n*/ "Temple hall in 3D")}
        historyKey="hallFull"
        controls={options}
        hint={[
          t(/*i18n*/ "This study model uses illustrative dimensions."),
          walking
            ? t(
                /*i18n*/ "Drag to look around. Tap the floor to move, or walk with the arrow keys.",
              )
            : t(
                /*i18n*/ "Tap an officer or the altar for a closer look. Drag to turn the hall. On a touch screen use two fingers to turn and pinch to zoom.",
              ),
          vr
            ? t(
                /*i18n*/ "In VR, use the left stick to walk or strafe and the right stick to turn. Aim at the floor and press the trigger to teleport.",
              )
            : "",
        ].join(" ")}
        description={t(
          /*i18n*/ "Use W, A, S and D or the arrows to move, Q and E to turn, R and F to tilt, + and − to zoom and 0 to reset.",
        )}
        moveLabel={
          walking ? t(/*i18n*/ "Walk") : t(/*i18n*/ "Move across the hall")
        }
        touchHint={t(/*i18n*/ "Use two fingers to look around.")}
      />
    </>
  );
}
