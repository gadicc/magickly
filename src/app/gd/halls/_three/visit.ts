import {
  Box3,
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  Plane,
  Quaternion,
  Ray,
  RingGeometry,
  type Scene,
  Vector3,
} from "three";
import type { OrbitOptions } from "@/three/orbit";
import type { Viewer } from "@/three/viewer";
import type { Hit } from "./plaques";
import { move, type Part, type Place, type Room } from "./room";
import type { tablets } from "./tablets";

/** Sitting or standing is up to the headset. Only the screen camera
 * has an assumed eye height. */
export function walk(hall: Room, camera: PerspectiveCamera) {
  let p = hall.start;
  return {
    go(to: Place) {
      if (hall.free(to)) p = to;
    },
    reset() {
      p = hall.start;
    },
    look({ azimuth: a, elevation, zoom }, across, ahead) {
      const cos = Math.cos(a),
        sin = Math.sin(a);
      p = move(
        hall,
        p,
        3 * (across * cos - ahead * sin),
        3 * (-across * sin - ahead * cos),
      );
      camera.position.set(p.x, hall.height(p) + 1.58, p.z);
      camera.rotation.set(-elevation, a, 0, "YXZ");
      camera.zoom = 1 / zoom;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    },
  } satisfies NonNullable<OrbitOptions["walk"]> & { go(to: Place): void };
}

/** Shared by overview picking and the clear line of sight for a teleport. */
export function subject(
  hall: Room,
  ray: Ray,
  distance = Infinity,
  ignore?: Part,
) {
  let nearest;
  const box = new Box3(),
    point = new Vector3();
  for (const b of hall.solids) {
    if (b === ignore) continue;
    const altar = b.type === "altar";
    const person = b.seated ? 1.48 : 1.72;
    const h =
      b.height ?? (altar ? 2 * b.w : b.type === "officer" ? person : 2.32);
    box.min.set(b.x - b.w / 2, b.y, b.z - b.d / 2);
    box.max.set(b.x + b.w / 2, b.y + h, b.z + b.d / 2);
    if (!ray.intersectBox(box, point)) continue;
    const range = ray.origin.distanceTo(point);
    if (range >= distance) continue;
    distance = range;
    const span = Math.max(h, b.w, b.d) * 1.2 + 0.18;
    const view = altar
      ? { azimuth: 0, elevation: 0.92 }
      : { azimuth: b.yaw, elevation: 0.33 };
    nearest = { point: box.getCenter(new Vector3()), span, view };
  }
  return nearest;
}

const floor = new Plane(new Vector3(0, 1, 0), 0);
/** Screen taps and XR use the same clear destinations. */
export function destination(hall: Room, ray: Ray) {
  if (ray.direction.y >= 0) return null;
  const hit = new Vector3();
  for (const y of hall.levels) {
    const distance = (y - ray.origin.y) / ray.direction.y;
    if (distance < 0 || hall.height(ray.at(distance, hit)) !== y) continue;
    if (!hall.free(hit)) return null;
    const crossing = (hall.edge - ray.origin.z) / ray.direction.z;
    if (crossing > 0 && crossing < distance) {
      const x = ray.origin.x + crossing * ray.direction.x;
      if (
        !hall.door ||
        x < hall.door.left ||
        x > hall.door.right ||
        ray.origin.y + crossing * ray.direction.y > 2.2
      )
        return null;
    }
    // Reject targets behind furniture. Use conservative boxes rather
    // than raycasting every triangle twice per headset frame.
    if (subject(hall, ray, distance)) return null;
    hit.y = y;
    return hit;
  }
  return null;
}

/** Keep the tracked eye's horizontal offset when teleporting and turning. */
export function placeRig(rig: Group, head: Vector3, to: Vector3, angle = 0) {
  const offset = head
    .clone()
    .sub(rig.position)
    .applyAxisAngle(floor.normal, angle);
  rig.rotation.y += angle;
  rig.position.set(to.x - offset.x, to.y, to.z - offset.z);
  rig.updateMatrixWorld();
}

// xr-standard thumbsticks. Keep the physical bindings and comfort settings
// together until there is a per-visitor preferences screen.
const bindings = {
  move: "left",
  turn: "right",
  deadZone: 0.18,
  speed: 1.5, // metres per second
  snap: Math.PI / 6,
  press: 0.75,
  release: 0.35,
};

/** Both hall entry points share the same latch and collision rules.
 * In the gallery either stick browses. While paused consume input until
 * neutral so a held stick never carries a visitor into the next scene. */
export function locomotion(rig: Group) {
  let held = false,
    paused = true;
  return (
    sources: XRInputSourceArray,
    mode: Room | "gallery" | null,
    head: Vector3,
    forward: Vector3,
    dt: number,
  ) => {
    let x = 0,
      y = 0,
      turn = 0;
    for (const { handedness, gamepad } of sources) {
      if (gamepad?.mapping !== "xr-standard") continue;
      const horizontal = gamepad.axes[2] ?? 0;
      if (handedness === bindings.move) {
        x = horizontal;
        y = gamepad.axes[3] ?? 0;
      }
      if (
        (!mode || mode === "gallery" || handedness === bindings.turn) &&
        Math.abs(horizontal) > Math.abs(turn)
      )
        turn = horizontal;
    }
    const magnitude = Math.hypot(x, y);
    if (Math.abs(turn) < bindings.release) held = false;
    const snap = !held && Math.abs(turn) > bindings.press ? Math.sign(turn) : 0;
    if (snap) held = true;
    if (!mode || mode === "gallery") {
      paused = true;
      return mode ? snap : 0;
    }
    if (snap)
      placeRig(
        rig,
        head,
        new Vector3(head.x, rig.position.y, head.z),
        -snap * bindings.snap,
      );
    if (magnitude <= bindings.deadZone) paused = false;
    else if (!paused && dt > 0) {
      const speed =
        (bindings.speed * (Math.min(1, magnitude) - bindings.deadZone)) /
        (1 - bindings.deadZone);
      const step = (Math.min(dt, 0.05) * speed) / magnitude;
      const yaw = rig.rotation.y + Math.atan2(-forward.x, -forward.z);
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      const p = move(
        mode,
        head,
        step * (x * cos + y * sin),
        step * (y * cos - x * sin),
      );
      placeRig(rig, head, new Vector3(p.x, mode.height(p), p.z));
    }
    return 0;
  };
}

export function immersion(
  viewer: Viewer,
  scene: Scene,
  camera: PerspectiveCamera,
  hall: Room,
  finished: (failed: boolean) => void,
  boards?: ReturnType<typeof tablets>,
) {
  const { xr } = viewer.renderer;
  const rig = new Group();
  const line = new BufferGeometry().setFromPoints([
    new Vector3(),
    new Vector3(0, 0, -1),
  ]);
  const ink = new LineBasicMaterial({ color: 0xffdc87 });
  const ring = new RingGeometry(0.12, 0.155, 32);
  const target = new MeshBasicMaterial({ color: 0xffdc87 });
  let session: XRSession | undefined,
    closed = false,
    started = false;
  const drive = locomotion(rig);
  const eye = new Vector3();
  const head = () => rig.localToWorld(eye.clone());
  const hands = [0, 1].map((i) => {
    const controller = xr.getController(i);
    const pointer = new Line(line, ink);
    const marker = new Mesh(ring, target);
    marker.rotation.x = -Math.PI / 2;
    marker.visible = false;
    scene.add(marker);
    controller.add(pointer);
    rig.add(controller);
    const aim = (): Hit | undefined => {
      const ray = new Ray(
        controller.getWorldPosition(new Vector3()),
        controller.getWorldDirection(new Vector3()).negate(),
      );
      const plaque = boards?.pick(ray);
      if (plaque) return plaque;
      const point = destination(hall, ray);
      if (point)
        return {
          point,
          floor: true,
          select: () => placeRig(rig, head(), point),
        };
    };
    const select = () => {
      if (
        controller.visible &&
        started &&
        !closed &&
        session?.visibilityState === "visible"
      )
        aim()?.select();
    };
    controller.addEventListener("select", select);
    return { controller, pointer, marker, aim, select };
  });
  const close = (failed = false) => {
    if (closed) return;
    closed = true;
    xr.removeEventListener("sessionend", end);
    xr.enabled = false;
    camera.removeFromParent();
    rig.removeFromParent();
    for (const { controller, marker, pointer, select } of hands) {
      controller.removeEventListener("select", select);
      marker.removeFromParent();
      pointer.removeFromParent();
      controller.removeFromParent();
    }
    for (const item of [line, ink, ring, target]) item.dispose();
    finished(failed);
  };
  const end = () => close();
  return {
    async enter() {
      try {
        session = await navigator.xr!.requestSession("immersive-vr", {
          requiredFeatures: ["local-floor"],
          optionalFeatures: ["bounded-floor"],
        });
        if (closed) {
          await session.end();
          return;
        }
        xr.enabled = true;
        xr.addEventListener("sessionend", end);
        camera.position.set(0, 0, 0);
        camera.rotation.set(0, 0, 0);
        camera.zoom = 1;
        camera.near = 0.03;
        camera.far = 60;
        camera.updateProjectionMatrix();
        scene.add(rig);
        rig.add(camera);
        rig.position.set(hall.start.x, 0, hall.start.z);
        // Install the loop before three hands frame scheduling to XR.
        viewer.animate();
        await xr.setSession(session);
      } catch {
        close(true);
        await session?.end().catch(() => {});
      }
    },
    tick(dt = 0) {
      if (closed || !session || !xr.isPresenting) return;
      const space = xr.getReferenceSpace();
      const pose = space && xr.getFrame()?.getViewerPose(space);
      if (!pose || session.visibilityState !== "visible") {
        drive(session.inputSources, null, eye, eye, 0);
        return;
      }
      const { position, orientation } = pose.transform;
      eye.set(position.x, position.y, position.z);
      const forward = new Vector3(0, 0, -1).applyQuaternion(
        new Quaternion(
          orientation.x,
          orientation.y,
          orientation.z,
          orientation.w,
        ),
      );
      if (!started) {
        const { x, z } = hall.start;
        placeRig(
          rig,
          head(),
          new Vector3(x, 0, z),
          Math.atan2(x, z) - Math.atan2(-forward.x, -forward.z),
        );
        started = true;
      }
      drive(session.inputSources, hall, head(), forward, dt);
      rig.updateMatrixWorld();
      const hits: Hit[] = [];
      for (const { controller, pointer, marker, aim } of hands) {
        const hit = controller.visible && aim();
        if (hit) hits.push(hit);
        marker.visible = !!hit && !!hit.floor;
        pointer.scale.z = hit
          ? controller.getWorldPosition(new Vector3()).distanceTo(hit.point)
          : 0.6;
        if (hit && hit.floor) {
          marker.position.copy(hit.point);
          marker.position.y += 0.012;
        }
      }
      boards?.highlight(
        hits.flatMap((hit) => (hit.button ? [hit.button] : [])),
      );
    },
    dispose() {
      close();
      void session?.end().catch(() => {});
    },
  };
}
