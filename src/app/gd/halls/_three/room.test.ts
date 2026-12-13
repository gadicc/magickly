import { hallPreset } from "magick-components/gd/hall/presets";
import { Group, PerspectiveCamera, Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { scenePlan } from "../scenePlan";
import { move, room, scales, shaftDiameter } from "./room";
import { destination, placeRig, walk } from "./visit";

const hall = hallPreset("neophyte")!.hall;
const plan = scenePlan(hall)!;
describe("Neophyte hall in metres", () => {
  it("declines layouts without a west entrance", () => {
    expect(scenePlan({ type: "gdHall", children: [] })).toBeNull();
  });
  it.each(scales)(
    "keeps the authored stations and approach at %s m per square",
    (s) => {
      const full = room(plan, s);
      expect(full.walkable).toBe(true);
      expect(full.middle).toBeCloseTo(6 * s);
      expect(full.east).toBeCloseTo(-12 * s);
      expect(full.parts.filter((p) => p.type === "officer")).toHaveLength(11);
      const seated = full.parts.filter((p) => p.seated);
      expect(seated.map((p) => p.kind).sort()).toEqual([
        "cancellarius",
        "hiereus",
        "hierophant",
        "imperator",
        "pastHierophant",
        "praemonstrator",
      ]);
      for (const chair of seated) {
        const front = chair.z > 0 ? -1 : 1;
        expect(full.free({ x: chair.x, z: chair.z + front * 0.41 })).toBe(
          false,
        );
        expect(full.free({ x: chair.x, z: chair.z + front * 0.52 })).toBe(true);
        // The west wall blocks passage behind the Hiereus at the smallest scale.
        expect(full.free({ x: chair.x, z: chair.z - front * 0.52 })).toBe(
          chair.kind !== "hiereus" || s > 0.45,
        );
      }
      const [north, south] = full.parts.filter((p) => p.type === "pillar");
      expect(south.x - north.x - shaftDiameter).toBeCloseTo(1.6);
      for (const post of [north, south]) {
        expect(full.free(post)).toBe(false);
        for (const offset of [0.43, 0.49, 0.54]) {
          const lane = { x: Math.sign(post.x) * offset, z: post.z + 0.8 };
          expect(move(full, lane, 0, -1.6).z).toBeCloseTo(post.z - 0.8);
        }
      }
      const altar = full.parts.find((p) => p.type === "altar")!;
      expect(altar).toMatchObject({ x: 0, z: 0, w: 0.5, y: 0 });
      const items = full.parts.filter((p) => p.type === "item");
      expect(items).toHaveLength(7);
      for (const item of items) {
        expect(item.y).toBe(1);
        expect(Math.abs(item.x) + item.w / 2).toBeLessThan(0.25);
        expect(Math.abs(item.z) + item.d / 2).toBeLessThan(0.25);
      }
      expect(full.parts.find((p) => p.kind === "hierophant")?.z).toBeCloseTo(
        -10 * s,
      );
      expect(full.parts.find((p) => p.kind === "hiereus")?.y).toBe(0.15);
      expect(full.free({ x: full.middle, z: full.edge })).toBe(true);
      expect(full.free({ x: 0, z: full.edge })).toBe(false);
    },
  );
  it("keeps custom pillar placements literal", () => {
    const edited = structuredClone(plan);
    edited.parts.find((p) => p.type === "pillar")!.x = 5;
    expect(
      room(edited, 0.5)
        .parts.filter((p) => p.type === "pillar")
        .map((p) => p.x),
    ).toEqual([-1.5, 2]);
  });
  it("resolves moved parents, drops invalid previews and stops at obstacles", () => {
    const edited = structuredClone(hall);
    const node = edited.children
      ?.find((c) => c.type === "floor")
      ?.children?.find((c) => c.type === "altar")!;
    node.x = 2;
    const changed = room(scenePlan(edited)!, 0.5);
    expect(changed.parts.find((p) => p.type === "altar")?.x).toBe(1);
    expect(changed.parts.find((p) => p.kind === "rose")?.x).toBeGreaterThan(
      0.8,
    );
    expect(move(changed, { x: 1, z: 2 }, 0, -6).z).toBeCloseTo(0.5);
    expect(move(changed, { x: 1, z: 2 }, -0.2, -6).x).toBeCloseTo(0.8);
    expect(changed.height({ x: 0, z: -5 })).toBe(0.15);
    expect(changed.height({ x: 0, z: 3 })).toBe(0.15);
    expect(changed.free({ x: 0, z: 5 })).toBe(false);
    expect(
      room(
        { ...plan, parts: plan.parts.map((p) => ({ ...p, type: "unknown" })) },
        0.5,
      ).walkable,
    ).toBe(false);
  });
  it("shares clear landing points and uses the screen eye height only in walk mode", () => {
    const h = room(plan, 0.5);
    const point = (x: number, z: number) =>
      destination(h, new Ray(new Vector3(x, 2, z), new Vector3(0, -1, 0)));
    expect(point(0, 0)).toBeNull();
    expect(point(-0.95, -2.5)).toBeNull();
    expect(point(0.7, -5)?.y).toBe(0.15);
    const camera = new PerspectiveCamera(),
      walker = walk(h, camera);
    const view = { azimuth: 0, elevation: 0, zoom: 1 };
    walker.go({ x: 0, z: 1 });
    walker.look(view, 0, 1);
    expect(camera.position.z).toBeCloseTo(0.5);
    walker.reset();
    walker.look(view, 0, 0);
    expect(camera.position.toArray()).toEqual([h.start.x, 1.58, h.start.z]);
  });
  it("turns around the tracked head and retains its height on the dais", () => {
    const rig = new Group(),
      camera = new PerspectiveCamera();
    rig.add(camera);
    camera.position.set(0.35, 1.7, 0.1);
    placeRig(
      rig,
      camera.getWorldPosition(new Vector3()),
      new Vector3(2, 0.15, -5),
      Math.PI / 6,
    );
    expect(
      camera
        .getWorldPosition(new Vector3())
        .distanceTo(new Vector3(2, 1.85, -5)),
    ).toBeLessThan(1e-6);
  });
});
