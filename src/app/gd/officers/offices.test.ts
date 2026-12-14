// @vitest-environment jsdom

import { hallPreset } from "magick-components/gd/hall/presets";
import godForms from "magick-data/gd/godForms";
import { describe, expect, it } from "vitest";
import { dress } from "../halls/_three/dress";
import { room } from "../halls/_three/room";
import { scenePlan } from "../halls/scenePlan";
import { actor, duration, pose } from "./_three/actor";
import { carries, crossed, offices } from "./offices";

it("lists the officers in the study’s seniority order", () => {
  expect(offices.map((office) => office.role)).toEqual([
    "imperator",
    "praemonstrator",
    "cancellarius",
    "hierophant",
    "pastHierophant",
    "hiereus",
    "hegemon",
    "stolistes",
    "dadouchos",
    "keryx",
    "sentinel",
  ]);
});

it("studies exactly the offices in the Neophyte hall in their opening poses", () => {
  const plan = scenePlan(hallPreset("neophyte")!.hall)!;
  const parts = room(plan, 0.5).parts.filter((p) => p.type === "officer");
  expect(offices).toHaveLength(parts.length);
  for (const office of offices) {
    expect(parts.find((p) => p.kind === office.role)?.seated).toBe(
      office.seated,
    );
    const costume = dress.get(office.role)!;
    expect(office.sashes === crossed).toBe(costume.includes("portal"));
    expect(carries(office.role)).toBe(costume[5] !== "rest");
  }
  expect(new Set(offices.map((o) => o.role)).size).toBe(parts.length);
});
it("agrees with the visible offices in the pyramid table, including both forms of the Hierophant", () => {
  const matches = (role: string) =>
    offices.find((o) => o.role === role)!.godform;
  expect(matches("hierophant")).toContain(godForms.osiris.name.en);
  expect(matches("hierophant")).toContain(godForms.aroueris.name.en);
  expect(matches("pastHierophant")).toBe(godForms.aroueris.name.en);
  expect(matches("hiereus")).toBe(godForms.horus.name.en);
  expect(matches("keryx")).toContain(godForms.anubis.name.en);
  expect(matches("imperator")).toBe(godForms.nephthys.name.en);
  expect(matches("praemonstrator")).toBe(godForms.isis.name.en);
});
describe("Keryx exercises", () => {
  it("keeps one foot planted through every step and returns to the starting mark", () => {
    let before = pose("walk", 0);
    for (let i = 1; i <= 960; i++) {
      const after = pose("walk", i / 100);
      expect(
        after.feet.some(
          ({ x, y, z }, j) =>
            Math.abs(y) < 1e-9 &&
            Math.abs(x - before.feet[j].x) + Math.abs(z - before.feet[j].z) <
              1e-5,
        ),
      ).toBe(true);
      expect(Math.abs(after.yaw - before.yaw)).toBeLessThan(0.05);
      before = after;
    }
    expect(before.yaw).toBeCloseTo(Math.PI * 2);
    expect(before.z).toBeCloseTo(pose("walk", 0).z);
  });
  it("lowers onto the seat and rises with both feet stationary", () => {
    const sit = pose("sit", 2.4);
    expect(sit.y).toBe(-0.4);
    expect(sit.feet).toEqual(pose("sit", 0).feet);
    expect(pose("sit", duration.sit)).toEqual(pose("sit", 0));
  });
  it("keeps the chair separate and restores the standing mesh after a rehearsal", () => {
    const a = actor(
      offices.find((office) => office.role === "keryx")!,
      () => {},
    );
    const body = a.root.children[0].children[0] as import("three").Mesh;
    const p = body.geometry.attributes.position.array;
    const start = p.slice();
    a.animate("sit", 2.5);
    expect(
      (a.root.children[1] as import("three").Mesh).geometry.index!.count,
    ).toBeGreaterThan(500);
    expect(p.every(Number.isFinite)).toBe(true);
    a.animate("walk", 1.7);
    expect(a.root.children[1].visible).toBe(false);
    a.reset();
    expect(p).toEqual(start);
    a.dispose();
  });
});
