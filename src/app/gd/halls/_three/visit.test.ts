import { hallPreset } from "magick-components/gd/hall/presets";
import { Group, PerspectiveCamera, Ray, Scene, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import type { Viewer } from "@/three/viewer";
import { scenePlan } from "../scenePlan";
import { room } from "./room";
import { destination, immersion, locomotion } from "./visit";

const hall = room(scenePlan(hallPreset("neophyte")!.hall)!, 0.5);
afterEach(() => {
  vi.unstubAllGlobals();
});

it("aims at the actual raised surface and cannot shoot through a wall or furniture", () => {
  const aim = (from: Vector3, to: Vector3) =>
    destination(hall, new Ray(from, to.clone().sub(from).normalize()));
  expect(
    aim(new Vector3(1.55, 1, 0), new Vector3(1.55, 0.15, -5.66)),
  ).toBeNull();
  const dais = new Vector3(2.1, 0.15, -5.66);
  expect(aim(new Vector3(2.1, 1, 0), dais)?.distanceTo(dais)).toBeLessThan(
    0.001,
  );
  expect(aim(new Vector3(1, 1, 3), new Vector3(2.3, 0, 5))).toBeNull();
  expect(aim(new Vector3(3, 1, 3), new Vector3(3, 0, 5))?.z).toBeCloseTo(5);
  expect(aim(new Vector3(0, 1, 1), new Vector3(0, 0, -1))).toBeNull();
});

function headset() {
  const hands = [new Group(), new Group()];
  const pose = {
    transform: {
      position: { x: 0.25, y: 1.67, z: 0.4 },
      orientation: { x: 0, y: 1, z: 0, w: 0 },
    },
  };
  const axes = [0, 0, 0, 0];
  const session = {
    visibilityState: "visible",
    inputSources: [
      { handedness: "right", gamepad: { axes, mapping: "xr-standard" } },
    ],
    end: vi.fn(async () => {}),
  };
  const requestSession = vi.fn(async () => session);
  vi.stubGlobal("navigator", { xr: { requestSession } });
  let end: (() => void) | undefined;
  const xr = {
    enabled: false,
    isPresenting: false,
    getController: (i: number) => hands[i],
    getReferenceSpace: () => ({}),
    getFrame: () => ({ getViewerPose: () => pose }),
    setSession: vi.fn(async () => {
      xr.isPresenting = true;
    }),
    addEventListener: (_: string, callback: () => void) => {
      end = callback;
    },
    removeEventListener: () => {
      end = undefined;
    },
  };
  const viewer = { renderer: { xr }, animate: vi.fn() } as unknown as Viewer;
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    finished = vi.fn();
  const vr = immersion(viewer, scene, camera, hall, finished);
  return {
    hands,
    requestSession,
    session,
    scene,
    camera,
    finished,
    xr,
    axes,
    vr,
    end: () => end?.(),
  };
}

it("aligns the tracked head, snap turns once per stick push, teleports and detaches on exit", async () => {
  const { hands, requestSession, scene, camera, finished, xr, axes, vr, end } =
    headset();
  await vr.enter();
  expect(requestSession).toHaveBeenCalledWith(
    "immersive-vr",
    expect.objectContaining({ requiredFeatures: ["local-floor"] }),
  );
  vr.tick();
  const rig = camera.parent!;
  const position = () => rig.localToWorld(new Vector3(0.25, 1.67, 0.4));
  const at = position();
  expect(at.x).toBeCloseTo(hall.start.x);
  expect(at.z).toBeCloseTo(hall.start.z);
  expect(rig.rotation.y).toBeCloseTo(Math.atan2(at.x, at.z) + Math.PI);
  axes[2] = 1;
  const angle = rig.rotation.y;
  vr.tick();
  vr.tick();
  expect(rig.rotation.y - angle).toBeCloseTo(-Math.PI / 6);
  expect(position().distanceTo(at)).toBeLessThan(0.001);
  axes[2] = 0;
  hands[0].position.set(0.25, 1, 0.8);
  hands[0].rotation.x = -Math.PI / 2;
  vr.tick();
  hands[0].dispatchEvent({ type: "select" } as never);
  expect(position().distanceTo(at)).toBeCloseTo(0.4);
  end();
  expect(finished).toHaveBeenCalledWith(false);
  expect(scene.children).toHaveLength(0);
  expect(camera.parent).toBeNull();
  expect(xr.enabled).toBe(false);
  expect(hands[0].children).toHaveLength(0);
});
it("ends a session that arrived after unmount", async () => {
  const { vr, xr, session, finished } = headset();
  const pending = vr.enter();
  vr.dispose();
  await pending;
  expect(xr.setSession).not.toHaveBeenCalled();
  expect(session.end).toHaveBeenCalledOnce();
  expect(finished).toHaveBeenCalledOnce();
});
it("releases the rig after the headset denies entry", async () => {
  const { vr, requestSession, scene, finished } = headset();
  requestSession.mockRejectedValueOnce(new Error("Denied"));
  await vr.enter();
  expect(finished).toHaveBeenCalledWith(true);
  expect(scene.children).toHaveLength(0);
});

it("walks head-relative at proportional speed and consumes motion during interruptions", () => {
  const rig = new Group(),
    drive = locomotion(rig);
  const left = [0, 0, 0, 0],
    right = [0, 0, 0, 0];
  const sources = [right, left].map((axes, i) => ({
    handedness: i ? "left" : "right",
    gamepad: { mapping: "xr-standard", axes },
  })) as unknown as XRInputSourceArray;
  const eye = new Vector3(0.2, 1.4, -0.1),
    forward = new Vector3(0, 0, -1);
  const head = () => rig.localToWorld(eye.clone());
  const step = (
    x: number,
    y: number,
    dt = 0.04,
    mode: typeof hall | null = hall,
  ) => {
    left[2] = x;
    left[3] = y;
    const before = head();
    drive(sources, mode, before, forward, dt);
    return head().sub(before);
  };
  rig.position.set(1, 0, 2);
  expect(step(0.09, 0.09).length()).toBe(0);
  expect(step(0, -0.59).z).toBeCloseTo(-0.03);
  expect(step(0, 1).z).toBeCloseTo(0.06);
  expect(step(1, 0).x).toBeCloseTo(0.06);
  expect(step(-1, -1).length()).toBeCloseTo(0.06);
  expect(step(1, 0, 1).length()).toBeCloseTo(0.075);
  expect(rig.rotation.y).toBe(0);
  right[2] = 1;
  expect(step(0, 0).length()).toBeCloseTo(0);
  expect(step(0, -1).x).toBeCloseTo(0.03);
  expect(rig.rotation.y).toBeCloseTo(-Math.PI / 6);
  forward.set(1, 0, 0);
  expect(step(0, -1).z).toBeCloseTo(0.03);
  expect(step(0, -1, 0.04, null).length()).toBe(0);
  expect(step(0, -1).length()).toBe(0);
  step(0, 0);
  expect(step(0, -1).length()).toBeCloseTo(0.06);
  rig.rotation.y = 0;
  rig.position.set(hall.edge - 0.6, 0, 2);
  for (let i = 0; i < 30; i++) step(0, -1);
  expect(hall.free(head())).toBe(true);
  expect(head().x).toBeLessThan(hall.edge);
});

it("keeps a left carousel flick latched through the transition", () => {
  const drive = locomotion(new Group());
  const axes = [0, 0, 1, 0];
  const sources = [
    { handedness: "left", gamepad: { mapping: "xr-standard", axes } },
  ] as unknown as XRInputSourceArray;
  const tick = (mode: "gallery" | null) =>
    drive(sources, mode, new Vector3(), new Vector3(), 0.02);
  expect(tick("gallery")).toBe(1);
  tick(null);
  expect(tick("gallery")).toBe(0);
  axes[2] = 0;
  tick("gallery");
  axes[2] = -1;
  expect(tick("gallery")).toBe(-1);
});
