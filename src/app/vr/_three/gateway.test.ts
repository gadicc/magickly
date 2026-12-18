import { hallPreset } from "magick-components/gd/hall/presets";
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { scenePlan } from "@/app/gd/halls/scenePlan";
import { GD_HALLS } from "@/render/contracts/gdHall";
import type { Viewer } from "@/three/viewer";
import { gatewayPlans } from "../plans";
import { headset } from "./headset";
import { jump, slot } from "./navigation";

it("keeps every published layout, including the altar contents, in part order", () => {
  const plans = gatewayPlans();
  expect(plans).toEqual(
    GD_HALLS.map(({ preset }) => scenePlan(hallPreset(preset)!.hall)),
  );
  expect([-1, 0, 1].map((i) => GD_HALLS[slot(i)].slug)).toEqual([
    "portal-2",
    "neophyte",
    "zelator-1",
  ]);
  const grades = [...new Set(GD_HALLS.map((h) => h.grade))];
  GD_HALLS.forEach(({ grade }, i) => {
    for (const d of [-1, 1]) {
      const next =
        grades[(grades.indexOf(grade) + grades.length + d) % grades.length];
      expect(jump(i, d)).toBe(GD_HALLS.findIndex((h) => h.grade === next));
      expect(slot(i + d)).toBe((i + GD_HALLS.length + d) % GD_HALLS.length);
    }
  });
});

it("re-centres the same tracked visitor between rooms, consumes held sticks and releases input", () => {
  const axes = [0, 0, 0, 0];
  const position = { x: 0.25, y: 1.29, z: -0.1 };
  const pose = {
    transform: { position, orientation: { x: 0, y: 1, z: 0, w: 0 } },
    views: [-0.03, 0.03].map((d) => ({
      transform: { position: { ...position, x: position.x + d } },
    })),
  };
  let tracking = true;
  const space = new EventTarget();
  const frame = {
    getViewerPose: () => (tracking ? pose : null),
    getPose: () => ({
      transform: {
        matrix: new Matrix4().makeTranslation(0.25, 1, -0.1).toArray(),
      },
    }),
  };
  const xr = { getReferenceSpace: () => space, getFrame: () => frame };
  const viewer = { renderer: { xr } } as unknown as Viewer;
  const inputSource = { gamepad: { axes }, targetRaySpace: {} };
  const session = Object.assign(new EventTarget(), {
    inputSources: [inputSource],
    visibilityState: "visible",
  }) as unknown as XRSession;
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    menu = vi.fn(),
    select = vi.fn();
  const browse = vi.fn(() => true);
  const rig = headset(viewer, scene, camera, session, {
    menu,
    browse,
    highlight: vi.fn(),
    hit: () => ({ point: new Vector3(), select }),
  });
  // The input source is already connected. No inputsourceschange arrives.
  const press = (type: string) =>
    session.dispatchEvent(
      Object.assign(new Event(type), { frame, inputSource }),
    );
  press("select");
  expect(select).not.toHaveBeenCalled();
  const home = rig.pose()!;
  expect(home.head.distanceTo(new Vector3(0, 1.29, 0))).toBeLessThan(1e-6);
  expect(home.eyes[0].distanceTo(home.eyes[1])).toBeCloseTo(0.06);
  expect(home.yaw).toBeCloseTo(0);
  rig.aim();
  press("select");
  press("squeeze");
  expect(select).toHaveBeenCalledOnce();
  expect(menu).toHaveBeenCalledOnce();
  axes[2] = 1;
  rig.pose();
  rig.start({ x: 1, z: 4 });
  browse.mockReturnValue(false);
  const entry = rig.pose()!;
  expect(entry.head.distanceTo(new Vector3(1, 1.29, 4))).toBeLessThan(1e-6);
  expect(entry.yaw).toBeCloseTo(Math.atan2(1, 4));
  expect(browse).toHaveBeenCalledOnce();
  axes[2] = 0;
  rig.teleport(new Vector3(1, 0.15, 2));
  expect(rig.pose()!.head.y).toBeCloseTo(1.44);
  axes[2] = -1;
  const turned = rig.pose()!;
  expect(turned.yaw - entry.yaw).toBeCloseTo(Math.PI / 6);
  expect(turned.head.distanceTo(new Vector3(1, 1.44, 2))).toBeLessThan(1e-6);
  space.dispatchEvent(new Event("reset"));
  expect(rig.pose()!.head.distanceTo(entry.head)).toBeLessThan(1e-6);
  tracking = false;
  expect(rig.pose()).toBeUndefined();
  press("select");
  expect(select).toHaveBeenCalledOnce();
  tracking = true;
  rig.pose();
  rig.dispose();
  press("select");
  press("squeeze");
  expect(select).toHaveBeenCalledOnce();
  expect(menu).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});
