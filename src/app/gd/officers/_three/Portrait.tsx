import React from "react";
import {
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { type Orbit, orbit } from "@/three/orbit";
import { useViewBox, View3D } from "@/three/View3D";
import { createViewer, type Viewer } from "@/three/viewer";
import { lamenSize, seatOffset } from "../../halls/_three/figure";
import type { Office } from "../offices";
import styles from "../study.module.css";
import { actor, duration, type Exercise, walkCentre } from "./actor";

type Playback = { exercise: Exercise; time: number; playing: boolean };
interface Live {
  viewer?: Viewer;
  orbit?: Orbit;
  model?: ReturnType<typeof actor>;
  clip?: Playback;
}

export default function Portrait({
  ref,
  officer,
  unavailable,
}: {
  ref: React.Ref<(part: string) => void>;
  officer: Office;
  unavailable: () => void;
}) {
  const stage = useViewBox();
  const { box, cover, fullRef } = stage;
  const { t } = useUiLanguage();
  const live = React.useRef<Live>({});
  const [drawn, setDrawn] = React.useState(false);
  const [playing, setPlaying] = React.useState<boolean | null>(null);
  const [{ scene, camera }] = React.useState(() => ({
    scene: new Scene(),
    camera: new PerspectiveCamera(34),
  }));
  const centre = officer.seated ? 0.71 : 0.855;
  React.useEffect(() => {
    const s = live.current;
    if (!box.current) return;
    const sky = new HemisphereLight(0xfff6e7, 0xdec9cc, 1.9);
    const key = new DirectionalLight(0xffedd3, 2.3);
    key.position.set(-2, 4, 3);
    const rim = new DirectionalLight(0xffe1ba, 2.9);
    rim.position.set(2, 3, -2);
    scene.add(sky, key, rim);
    try {
      const viewer = createViewer(box.current, {
        scene,
        camera,
        resized: () => s.orbit?.fit(),
        drawn: () => {
          if (viewer.frames === 1) setDrawn(true);
        },
        tick(dt) {
          const moving = s.orbit?.tick(dt) ?? false;
          const clip = s.clip;
          if (!clip?.playing) return moving;
          clip.time += dt;
          s.model?.animate(clip.exercise, clip.time);
          viewer.invalidate();
          if (clip.time >= duration[clip.exercise]) {
            clip.playing = false;
            setPlaying(null);
          }
          return moving || clip.playing;
        },
      });
      s.viewer = viewer;
      viewer.renderer.domElement.setAttribute("aria-hidden", "true");
      return () => {
        viewer.dispose();
        s.viewer = undefined;
        scene.clear();
      };
    } catch {
      unavailable();
    }
  }, [box, scene, camera, unavailable]);
  React.useEffect(() => {
    const s = live.current,
      viewer = s.viewer;
    if (!viewer) return;
    setPlaying(null);
    s.clip = undefined;
    const model = actor(officer, viewer.invalidate);
    s.model = model;
    model.root.position.y = -centre;
    scene.add(model.root);
    const controls = orbit(viewer.renderer.domElement, camera, {
      home: { azimuth: -0.15, elevation: 0.21, zoom: 1 },
      inspect: { floor: 0 },
      area: { x: [-0.41, 0.41], z: [-0.5, 0.6] },
      detail: 0.32,
      bounds: [-1, 1].flatMap((x) =>
        [-1, 1].flatMap((y) =>
          [-1, 1].map((z) => [0.41 * x, (centre + 0.04) * y, 0.3 * z] as const),
        ),
      ),
      changed: viewer.invalidate,
      animate: viewer.animate,
      nudged: (kind) => cover.current?.nudged(kind),
      settled: () => cover.current?.settled(),
      smooth: () =>
        window.matchMedia("(prefers-reduced-motion: no-preference)").matches,
    });
    s.orbit = controls;
    controls.setFull(fullRef.current);
    viewer.invalidate();
    return () => {
      controls.dispose();
      model.dispose();
      s.orbit = undefined;
      s.model = undefined;
      s.clip = undefined;
    };
  }, [camera, centre, cover, fullRef, officer, scene]);

  const pose = (angle: number, detail = false) => {
    const s = live.current;
    if (s.clip) {
      s.model?.reset();
      // Restore the initial station before inspecting the regalia.
      s.clip = undefined;
      setPlaying(null);
    }
    s.orbit?.reset();
    s.orbit?.set({ azimuth: angle });
    if (detail)
      s.orbit?.focus(
        new Vector3(0, (officer.seated ? 0.92 : 1.32) - centre, 0.09),
        1,
      );
  };
  React.useImperativeHandle(ref, () => (part: string) => {
    pose(0);
    const [height, span, z] =
      part === "nemyss"
        ? [1.55, 0.55, 0]
        : part === "sashes"
          ? [1.165, 0.63, 0.14]
          : part === "collar"
            ? [1.32, 0.54, 0.12]
            : part === "lamen"
              ? [1.22, lamenSize(officer.role) * 2.5, 0.16]
              : part === "implements"
                ? [1.11, 1.24, 0.22]
                : [0.91, 1.99, 0];
    const drop = officer.seated ? 0.4 : 0;
    const at = new Vector3(
      0,
      height - centre - (part === "robe" ? drop / 2 : drop),
      z - (officer.seated ? seatOffset : 0),
    );
    live.current.orbit?.focus(at, span);
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
  const play = (exercise: Exercise) => {
    const s = live.current;
    if (!s.model || !s.viewer || !s.orbit) return;
    s.clip = { exercise, time: 0, playing: true };
    s.orbit.reset();
    s.orbit.set({ azimuth: exercise === "walk" ? 1.1 : 0.82 });
    s.orbit.focus(
      new Vector3(0, 0, exercise === "walk" ? walkCentre : 0),
      2.48 / Math.min(1, camera.aspect),
    );
    s.model.animate(exercise, 0);
    setPlaying(true);
    s.viewer.invalidate();
  };
  const pause = () => {
    const { clip, viewer } = live.current;
    if (!clip) return;
    clip.playing = !clip.playing;
    setPlaying(clip.playing);
    viewer?.animate();
  };
  return (
    <View3D
      live={live}
      stage={stage}
      drawn={drawn}
      label={t(officer.name)}
      historyKey="officerFull"
      hint={t(
        /*i18n*/ "Drag to rotate. Use two fingers on a touch screen. Choose Detail to inspect the headcloth and lamen.",
      )}
      description={t(
        /*i18n*/ "Use Q and E to turn, R and F to tilt, + and − to zoom and 0 to reset.",
      )}
      moveLabel={t(/*i18n*/ "Move across the figure")}
      touchHint={t(/*i18n*/ "Use two fingers to rotate the figure.")}
      controls={
        <div className={styles.actions}>
          <button type="button" onClick={() => pose(0)}>
            {t(/*i18n*/ "Front")}
          </button>
          <button type="button" onClick={() => pose(Math.PI)}>
            {t(/*i18n*/ "Back view")}
          </button>
          <button type="button" onClick={() => pose(0, true)}>
            {t(/*i18n*/ "Detail")}
          </button>
          {officer.role === "keryx" && (
            <>
              <button type="button" onClick={() => play("walk")}>
                {t(/*i18n*/ "Walk and turn")}
              </button>
              <button type="button" onClick={() => play("sit")}>
                {t(/*i18n*/ "Sit and rise")}
              </button>
              <button type="button" disabled={playing === null} onClick={pause}>
                {playing ? t(/*i18n*/ "Pause") : t(/*i18n*/ "Resume")}
              </button>
            </>
          )}
        </div>
      }
    />
  );
}
