import {
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  Quaternion,
  Ray,
  RingGeometry,
  type Scene,
  Vector3,
} from "three";
import type { Hit } from "@/app/gd/halls/_three/plaques";
import type { Room } from "@/app/gd/halls/_three/room";
import { bindings, locomotion, placeRig } from "@/app/gd/halls/_three/visit";
import type { Viewer } from "@/three/viewer";

// Quest 3 reported left 12 in Control debug. Keep the registry's 7
// on both Touch profiles. Touch v3 is a compatibility assumption.
export const menuButton = {
  hand: "left",
  indices: [12, 7],
  profiles: ["meta-quest-touch-plus", "oculus-touch-v3"],
};
export function hasGrip(sources: XRInputSourceArray) {
  return Array.from(sources).some(
    (s) =>
      !s.hand &&
      s.gamepad?.mapping === "xr-standard" &&
      s.profiles.some(
        (p) =>
          p.includes("squeeze") ||
          p.startsWith("oculus-touch") ||
          p.startsWith("meta-quest-touch"),
      ),
  );
}

interface Handlers {
  hit(ray: Ray): Hit | undefined;
  menu(): void;
  browse(direction: number): void;
  highlight(hits: Hit[]): void;
}

/** One tracked rig for the whole visit. Target rays cover both tracked
 * controllers and hand input. A selection is resolved against the current
 * scene, never a remembered target from the last frame. */
export function headset(
  viewer: Viewer,
  scene: Scene,
  camera: PerspectiveCamera,
  session: XRSession,
  handlers: Handlers,
) {
  const xr = viewer.renderer.xr;
  const rig = new Group(),
    eye = new Vector3(),
    forward = new Vector3(),
    drive = locomotion(rig);
  let pressed = false,
    tracking = false,
    align = true,
    start: { x: number; z: number; y?: number; yaw?: number } = { x: 0, z: 0 };
  let reference: XRReferenceSpace | null = null;
  function reset() {
    tracking = false;
    align = true;
  }
  const head = () => rig.localToWorld(eye.clone());
  const line = new BufferGeometry().setFromPoints([
    new Vector3(),
    new Vector3(0, 0, -1),
  ]);
  const ink = new LineBasicMaterial({
    color: 0xffdc87,
    depthTest: false,
    transparent: true,
  });
  const ring = new RingGeometry(0.12, 0.155, 32);
  const gold = new MeshBasicMaterial({ color: 0xffdc87 });
  // Controller connection events can precede the lazy import. Read the
  // session's current sources and use the event's own pose for a press.
  function rayFor(frame: XRFrame, source?: XRInputSource) {
    if (
      !tracking ||
      !reference ||
      !source ||
      session.visibilityState !== "visible"
    )
      return;
    const pose = frame.getPose(source.targetRaySpace, reference);
    if (!pose) return;
    const matrix = new Matrix4()
      .fromArray(pose.transform.matrix)
      .premultiply(rig.matrixWorld);
    return new Ray().applyMatrix4(matrix);
  }
  function select(event: XRInputSourceEvent) {
    const ray = rayFor(event.frame, event.inputSource);
    if (ray) handlers.hit(ray)?.select();
  }
  function squeeze() {
    if (tracking && session.visibilityState === "visible") handlers.menu();
  }
  session.addEventListener(bindings.select, select);
  session.addEventListener(bindings.menu, squeeze);
  const hands = Array.from({ length: 2 }, () => {
    const beam = new Line(line, ink);
    beam.renderOrder = 60;
    const marker = new Mesh(ring, gold);
    marker.rotation.x = -Math.PI / 2;
    marker.visible = beam.visible = false;
    scene.add(beam, marker);
    return { beam, marker };
  });
  scene.add(rig);
  rig.add(camera);
  return {
    start(p: typeof start) {
      start = p;
      reset();
    },
    teleport(p: Vector3) {
      placeRig(rig, head(), p);
    },
    pose(
      dt: number,
      mode: Room | "gallery" | null,
      inHall = !!mode && mode !== "gallery",
    ) {
      const space = xr.getReferenceSpace();
      if (reference !== space) {
        reference?.removeEventListener("reset", reset);
        reference = space;
        reference?.addEventListener("reset", reset);
        reset();
      }
      const pose =
        session.visibilityState === "visible" &&
        space &&
        xr.getFrame()?.getViewerPose(space);
      tracking = !!pose;
      const down = Array.from(session.inputSources).some(
        (s) =>
          s.handedness === menuButton.hand &&
          s.gamepad?.mapping === "xr-standard" &&
          s.profiles.some((p) => menuButton.profiles.includes(p)) &&
          menuButton.indices.some((i) => s.gamepad!.buttons[i]?.pressed),
      );
      if (tracking && down && !pressed && inHall) {
        handlers.menu();
        mode = null;
      }
      pressed = down;
      if (!pose) {
        drive(session.inputSources, null, eye, forward, 0);
        return;
      }
      const { position, orientation } = pose.transform;
      eye.set(position.x, position.y, position.z);
      forward
        .set(0, 0, -1)
        .applyQuaternion(
          new Quaternion(
            orientation.x,
            orientation.y,
            orientation.z,
            orientation.w,
          ),
        );
      const aligned = align;
      if (align) {
        rig.rotation.y = 0;
        placeRig(
          rig,
          head(),
          new Vector3(start.x, start.y ?? 0, start.z),
          (start.yaw ?? Math.atan2(start.x, start.z)) -
            Math.atan2(-forward.x, -forward.z),
        );
        align = false;
      }
      const direction = drive(session.inputSources, mode, head(), forward, dt);
      if (direction) handlers.browse(direction);
      // A physical step on the tablet changes elevation even with idle sticks.
      if (mode && mode !== "gallery" && "peaks" in mode)
        rig.position.y = mode.height(head());
      rig.updateMatrixWorld();
      const gaze = forward.clone().applyQuaternion(rig.quaternion);
      return {
        aligned,
        head: head(),
        yaw: Math.atan2(-gaze.x, -gaze.z),
        eyes: pose.views.map((view) => {
          const p = view.transform.position;
          return rig.localToWorld(new Vector3(p.x, p.y, p.z));
        }),
      };
    },
    aim() {
      const hits: Hit[] = [];
      const frame = xr.getFrame();
      for (const [i, { beam, marker }] of hands.entries()) {
        const ray = frame && rayFor(frame, session.inputSources[i]);
        beam.visible = !!ray;
        if (!ray) {
          marker.visible = false;
          continue;
        }
        const hit = handlers.hit(ray);
        if (hit) hits.push(hit);
        beam.position.copy(ray.origin);
        beam.quaternion.setFromUnitVectors(
          new Vector3(0, 0, -1),
          ray.direction,
        );
        beam.scale.z = hit ? ray.origin.distanceTo(hit.point) : 0.42;
        marker.visible = !!hit?.floor;
        if (hit?.floor) {
          marker.position.copy(hit.point);
          marker.position.y += 0.012;
        }
      }
      handlers.highlight(hits);
    },
    dispose() {
      reference?.removeEventListener("reset", reset);
      session.removeEventListener(bindings.select, select);
      session.removeEventListener(bindings.menu, squeeze);
      for (const { marker, beam } of hands) scene.remove(marker, beam);
      for (const item of [line, ink, ring, gold]) item.dispose();
      camera.removeFromParent();
      rig.removeFromParent();
    },
  };
}
