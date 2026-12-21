import { sideSymbol } from "magick-components/enochian/pyramidMarks";
import { hallPreset } from "magick-components/gd/hall/presets";
import { tabletPyramid } from "magick-data/enochian/tabletPyramids";
import tablets, { tabletVersion } from "magick-data/enochian/tablets";
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { room } from "@/app/gd/halls/_three/room";
import { scenePlan } from "@/app/gd/halls/scenePlan";
import { GD_HALLS } from "@/render/contracts/gdHall";
import type { Viewer } from "@/three/viewer";
import { GET } from "../halls.json/route";
import { gatewayPlans } from "../plans";
import { hasGrip, headset } from "./headset";
import { jump, slot } from "./navigation";
import { earth, squareA, squareC, squareX } from "./squares";
import { pyramidRoom } from "./tabletSpace";

vi.mock("@/fonts/enochian", () => {
  throw new Error("A static scene plan cannot load a Next page font");
});

it.each([
  [squareX, tablets.fire],
  [squareA, tablets.water],
  [squareC, tablets.air],
  [earth, tablets.earth],
] as const)(
  "matches the chamber clockwise from the tablet top ($0.letter)",
  (study, tablet) => {
    const view = tabletVersion(tablet, "gd")!;
    const row = study.row - 1,
      column = study.column - 1;
    expect(view.grid[row][column]).toBe(study.letter);
    const pyramid = tabletPyramid(view, { row, column })!;
    expect(pyramid.region).toBe("servient");
    expect(
      [1, 2, 3, 0].map((i) => {
        const side = pyramid.sides[i];
        const symbol = sideSymbol(side);
        return [
          side.elementId,
          symbol.kind === "element"
            ? symbol.element
            : symbol.kind === "figure"
              ? symbol.rows.join("")
              : symbol.text,
        ];
      }),
    ).toEqual(study.sides.map(({ element, mark }) => [element, mark]));
  },
);

it("serves only the public gateway layouts without page fonts", async () => {
  const response = GET();
  expect(await response.json()).toEqual(
    JSON.parse(JSON.stringify(gatewayPlans())),
  );
});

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
  const menuKey = { pressed: false };
  const left = {
    handedness: "left",
    profiles: ["meta-quest-touch-plus"],
    gamepad: {
      mapping: "xr-standard",
      axes: [0, 0, 0, 0],
      buttons: [...Array(7), menuKey],
    },
  };
  const inputSource = {
    handedness: "right",
    profiles: ["generic-trigger-squeeze-thumbstick"],
    gamepad: { axes, mapping: "xr-standard" },
    targetRaySpace: {},
  };
  const session = Object.assign(new EventTarget(), {
    inputSources: [inputSource, left],
    visibilityState: "visible",
  }) as unknown as XRSession;
  expect(hasGrip(session.inputSources)).toBe(true);
  expect(
    hasGrip([{ ...left, hand: {} }] as unknown as XRInputSourceArray),
  ).toBe(false);
  expect(
    hasGrip([
      { ...left, profiles: ["generic-trigger"] },
    ] as unknown as XRInputSourceArray),
  ).toBe(false);
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    menu = vi.fn(),
    select = vi.fn();
  const browse = vi.fn();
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
  const home = rig.pose(0.01, "gallery")!;
  expect(home.head.distanceTo(new Vector3(0, 1.29, 0))).toBeLessThan(1e-6);
  expect(home.eyes[0].distanceTo(home.eyes[1])).toBeCloseTo(0.06);
  expect(home.yaw).toBeCloseTo(0);
  rig.aim();
  press("select");
  press("squeeze");
  expect(select).toHaveBeenCalledOnce();
  expect(menu).toHaveBeenCalledOnce();
  axes[2] = 1;
  rig.pose(0.01, "gallery");
  rig.start({ x: 1, z: 4 });
  const hall = room(gatewayPlans()[0], 0.5);
  const entry = rig.pose(0.01, hall)!;
  expect(entry.head.distanceTo(new Vector3(1, 1.29, 4))).toBeLessThan(1e-6);
  expect(entry.yaw).toBeCloseTo(Math.atan2(1, 4));
  expect(browse).toHaveBeenCalledOnce();
  axes[2] = 0;
  rig.teleport(new Vector3(1, 0.15, 2));
  expect(rig.pose(0.01, hall)!.head.y).toBeCloseTo(1.44);
  axes[2] = -1;
  const turned = rig.pose(0.01, hall)!;
  expect(turned.yaw - entry.yaw).toBeCloseTo(Math.PI / 6);
  expect(turned.head.distanceTo(new Vector3(1, 1.44, 2))).toBeLessThan(1e-6);
  space.dispatchEvent(new Event("reset"));
  expect(rig.pose(0.01, hall)!.head.distanceTo(entry.head)).toBeLessThan(1e-6);
  tracking = false;
  expect(rig.pose(0.01, hall)).toBeUndefined();
  press("select");
  expect(select).toHaveBeenCalledOnce();
  tracking = true;
  rig.pose(0.01, hall);
  menuKey.pressed = true;
  rig.pose(0.01, hall);
  rig.pose(0.01, null, true);
  expect(menu).toHaveBeenCalledTimes(2);
  menuKey.pressed = false;
  rig.pose(0.01, null, true);
  menuKey.pressed = true;
  rig.pose(0.01, null, false);
  expect(menu).toHaveBeenCalledTimes(2);
  menuKey.pressed = false;
  rig.pose(0.01, hall);
  const questMenu = { pressed: true };
  left.gamepad.buttons[12] = questMenu;
  rig.pose(0.01, hall);
  rig.pose(0.01, null, true);
  menuKey.pressed = true;
  rig.pose(0.01, null, true);
  expect(menu).toHaveBeenCalledTimes(3);
  questMenu.pressed = menuKey.pressed = false;
  rig.pose(0.01, hall);
  questMenu.pressed = true;
  left.handedness = "right";
  rig.pose(0.01, hall);
  left.handedness = "left";
  left.profiles = ["generic-trigger-squeeze-thumbstick"];
  rig.pose(0.01, hall);
  expect(menu).toHaveBeenCalledTimes(3);
  questMenu.pressed = false;
  left.profiles = ["meta-quest-touch-plus"];
  // Returning from a tablet is different from arriving in a new hall.
  rig.start({ x: -0.5, z: 1, y: 0.15, yaw: 1.2 });
  const returned = rig.pose(0.01, hall)!;
  expect(returned.yaw).toBeCloseTo(1.2);
  expect(returned.head.distanceTo(new Vector3(-0.5, 1.44, 1))).toBeLessThan(
    1e-6,
  );
  const field = pyramidRoom(false);
  const peak = field.peaks[0];
  rig.start({ ...peak, yaw: 0 });
  expect(rig.pose(0.01, field)!.head.y).toBeCloseTo(1.29 + 1.3);
  position.x += 1.4;
  expect(rig.pose(0.01, field)!.head.y).toBeCloseTo(1.29 + 0.9);
  position.x -= 1.4;
  rig.pose(0.01, field);
  left.gamepad.axes[3] = -1;
  const step = rig.pose(0.05, field)!;
  expect(step.head.z).toBeCloseTo(peak.z - 4.5 * 0.05);
  expect(step.head.y).toBeCloseTo(1.29 + 1.3);
  menu.mockClear();
  rig.dispose();
  press("select");
  press("squeeze");
  expect(select).toHaveBeenCalledOnce();
  expect(menu).not.toHaveBeenCalled();
  expect(scene.children).toHaveLength(0);
});
