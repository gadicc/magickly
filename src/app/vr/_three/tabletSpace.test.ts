import { readFileSync } from "node:fs";
import { Mesh, MeshBasicMaterial, Ray, Vector3 } from "three";
import { expect, it } from "vitest";
import { move } from "@/app/gd/halls/_three/room";
import { raisedGrid } from "@/app/gd/halls/_three/tablets";
import { diagnostic } from "./guide";
import { nearLetter } from "./studies";
import { field, paintField, pyramidRoom, surfacePicker } from "./tabletSpace";

it.each([true, false])(
  "keeps a walkable perimeter, clear aisles and climbable faces (Union %s)",
  (union) => {
    const h = pyramidRoom(union);
    expect(h.peaks.length).toBe(union ? 20 : 156);
    expect(h.free(h.start)).toBe(true);
    const [a, b] = h.peaks;
    const x = (a.x + b.x) / 2;
    const from = { x, z: h.start.z };
    expect(move(h, from, 0, -2 * h.start.z).z).toBeCloseTo(-h.start.z);
    expect(h.pace).toBe(3);
    expect(move(h, { x: a.x, z: h.start.z }, 0, -2 * h.start.z).z).toBeCloseTo(
      -h.start.z,
    );
    const grid = new Mesh(raisedGrid(union, field), new MeshBasicMaterial());
    grid.rotation.x = -Math.PI / 2;
    grid.updateMatrixWorld();
    const pick = surfacePicker([grid]);
    expect(h.height({ x, z: a.z })).toBe(0);
    for (const summit of [a, h.peaks.at(-1)!]) {
      for (const [dx, dz, expected] of [
        [0, 0, 1.3],
        [0.8, 0.8, 1.3],
        [1.4, 0, 0.9],
        [0, -2, 0.45],
        [-2.5, 2.2, 0.075],
      ]) {
        const p = { x: summit.x + dx, z: summit.z + dz };
        const hit = pick(
          new Ray(new Vector3(p.x, 3, p.z), new Vector3(0, -1, 0)),
        )!;
        expect(h.height(p)).toBeCloseTo(expected);
        expect(hit.y).toBeCloseTo(h.height(p), 4);
        expect(h.free(p)).toBe(true);
      }
    }
    grid.geometry.dispose();
    grid.material.dispose();
    expect(h.free({ x: 0, z: h.edge + 0.2 })).toBe(false);
  },
);

it("retains a transient press and session interruption locally until the test closes", () => {
  const buttons = Array.from({ length: 8 }, () => ({ pressed: false }));
  const session = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    inputSources: [
      {
        handedness: "left",
        profiles: ["meta-quest-touch-plus"],
        gamepad: { buttons, mapping: "xr-standard" },
      },
    ],
  });
  const probe = diagnostic(session as unknown as XRSession);
  expect(probe.read()).toContain("meta-quest-touch-plus · xr-standard · 8");
  buttons[7].pressed = true;
  expect(probe.read()).toContain("left · 7");
  buttons[7].pressed = false;
  session.visibilityState = "hidden";
  session.dispatchEvent(new Event("visibilitychange"));
  session.visibilityState = "visible";
  session.dispatchEvent(new Event("visibilitychange"));
  expect(probe.read()).toContain("left · 7\nhidden");
  probe.dispose();
  session.visibilityState = "visible-blurred";
  session.dispatchEvent(new Event("visibilitychange"));
  expect(probe.read()).toContain("hidden");
});

it("keeps distant selections and the rim as teleport targets", () => {
  const centre = { x: 7, z: -5 };
  const step = (dx: number) => ({ ...centre, x: 7 + dx });
  expect(nearLetter(centre, centre, step(3))).toBe(false);
  expect(nearLetter(centre, step(0.8), centre)).toBe(false);
  expect(nearLetter(centre, step(0.42), step(1.5))).toBe(true);
});

it.each(["fire", "water", "air", "earth", "union"])(
  "assigns a crisp mark to every face of %s",
  (id) => {
    const mesh = raisedGrid(id === "union", field).rotateX(-Math.PI / 2);
    const data = JSON.parse(
      readFileSync("public/hall-art/fields/tablet-" + id + ".json", "utf8"),
    );
    paintField(mesh, data);
    expect(mesh.attributes.normal.getY(24)).toBeCloseTo(1);
    for (const key of [
      "markUv",
      "markInk",
      "color",
      "markCell",
      "markValley",
      "markOutline",
      "markTint",
    ]) {
      expect(mesh.attributes[key].count).toBe(mesh.attributes.position.count);
      expect(mesh.attributes[key].array.every(Number.isFinite)).toBe(true);
    }
    expect(mesh.attributes.markValley.getX(24)).toBeCloseTo(1);
    mesh.dispose();
  },
);
