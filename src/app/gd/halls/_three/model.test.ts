// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { hallPreset } from "magick-components/gd/hall/presets";
import {
  Color,
  CylinderGeometry,
  type InstancedMesh,
  Matrix4,
  type Mesh,
  type MeshStandardMaterial,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import { afterEach, expect, it, vi } from "vitest";
import { wornLamen } from "../../../../../scripts/wornLamen";
import { scenePlan } from "../scenePlan";
import { black, dress, gold, ivory, red } from "./dress";
import { figure, lamenSize } from "./figure";
import { furnish } from "./model";
import { room } from "./room";
import art from "./vestments.json";

const hall = room(scenePlan(hallPreset("neophyte")!.hall)!, 0.5);
afterEach(() => {
  vi.restoreAllMocks();
});

it("ships the worn patterns and keeps the rims of Diagram 25", () => {
  for (const { type, kind } of hall.parts) {
    if (type !== "officer") continue;
    expect(dress.has(kind), kind).toBe(true);
    const art = readFileSync("public/hall-art/" + kind + ".svg", "utf8");
    expect(art.trim(), kind).toBe(wornLamen(kind));
  }
  const current = wornLamen("hierophant");
  expect(current).toEqual(wornLamen("pastHierophant"));
  expect(current).toEqual(wornLamen("imperator"));
  const rims: Record<string, string> = {
    hierophant: "#d5222e",
    pastHierophant: "#d5222e",
    imperator: "#d5222e",
    hegemon: "black",
    praemonstrator: "#1747ae",
    cancellarius: "#ffe039",
  };
  for (const { kind: role } of hall.parts.filter((p) => p.type === "officer")) {
    const svg = new DOMParser().parseFromString(
      wornLamen(role),
      "image/svg+xml",
    );
    const rim = svg.querySelector<SVGCircleElement>('circle[r="49"]')!;
    expect(
      rim.style.fill ||
        rim.getAttribute("fill") ||
        rim.parentElement?.getAttribute("fill"),
      role,
    ).toBe(rims[role] ?? "white");
    if (role === "hierophant")
      expect(svg.querySelectorAll("path")).toHaveLength(1);
  }
});
it("crosses the sashes from opposite shoulders as viewed by the wearer", () => {
  const blackSash = art.body.find((a) => a.name === "black sash")!.rings;
  const whiteSash = art.portal.find((a) => a.name === "white sash")!.rings;
  // The wearer faces +Z, so the left shoulder is at positive X.
  expect(blackSash.at(-1)![3]).toBeGreaterThan(0);
  expect(blackSash[0][3]).toBeLessThan(0);
  expect(whiteSash.at(-1)![3]).toBeLessThan(0);
  expect(whiteSash[0][3]).toBeGreaterThan(0);
});

it("keeps the gown, sashes, mantle ties and stage props in both poses", () => {
  for (const { kind, type, z } of hall.parts) {
    if (type !== "officer") continue;
    const east = z < -hall.edge;
    const mantle = east || kind === "hegemon" || kind === "hiereus";
    const prop = ["imperator", "hiereus", "sentinel"].includes(kind);
    for (const seated of [false, true]) {
      const marks = new Map<string, number[]>();
      const shape = figure(kind, seated, (name, i) =>
        marks.set(name, [...(marks.get(name) ?? []), i]),
      );
      const gown = new Color().fromBufferAttribute(
        shape.attributes.color,
        marks.get("tunic")![0],
      );
      expect(gown.getHexString(), kind).toBe((east ? ivory : black).slice(1));
      const { position } = shape.attributes;
      const drop = seated ? 0.4 : 0;
      const sash = marks.get("black sash")![0];
      expect(position.getY(sash), kind).toBeCloseTo(0.974 - drop, 3);
      if (east) {
        const white = marks.get("white sash")![0];
        expect(position.getY(white), kind).toBeCloseTo(position.getY(sash));
      }
      expect(marks.has("white sash"), kind).toBe(east);
      for (const part of ["mantle cord", "tassel"])
        expect(marks.get(part) ?? [], kind).toHaveLength(mantle ? 2 : 0);
      expect(marks.has("rounded stage silhouette"), kind).toBe(prop);
      if (prop) {
        const start = marks.get("rounded stage silhouette")![0];
        const end = marks.get("painted stripe")![0];
        let top = 0;
        for (let i = start; i < end; i++) top = Math.max(top, position.getY(i));
        expect(top + drop, kind).toBeCloseTo(
          kind === "sentinel" ? 1.377 : 1.653,
          3,
        );
      }
      shape.dispose();
    }
  }
});

it("keeps the Past Hierophant’s smaller jewel and open hands in either pose", () => {
  expect(lamenSize("pastHierophant")).toBeLessThan(lamenSize("hierophant"));
  for (const seated of [true, false]) {
    const parts = (role: string) => {
      const names = new Set<string>();
      figure(role, seated, (name) => names.add(name)).dispose();
      return names;
    };
    const past = parts("pastHierophant");
    expect(past.has("resting finger")).toBe(true);
    expect(past.has("curled finger")).toBe(false);
    expect(past.has("shaft")).toBe(false);
    expect(past.has("coronet")).toBe(false);
    const current = parts("hierophant");
    expect(current.has("coronet")).toBe(true);
    expect(current.has("resting finger")).toBe(true);
    expect(current.has("curled finger")).toBe(true);
    expect(parts("keryx").has("resting finger")).toBe(false);
  }
});
it("keeps shoes with the office and lowers each palm with its sleeve", () => {
  for (const { kind, type, z } of hall.parts) {
    if (type !== "officer") continue;
    for (const seated of [false, true]) {
      const marks = new Map<string, number>();
      const shape = figure(kind, seated, (name, i) => marks.set(name, i));
      const { color, position } = shape.attributes;
      const shoe = new Color().fromBufferAttribute(color, marks.get("shoes")!);
      expect(shoe.getHexString(), kind).toBe(
        (z < -hall.edge ? gold : red).slice(1),
      );
      const palm = marks.get("palms");
      if (palm !== undefined) {
        const cuff = marks.get("cuff binding")!;
        const y = position.getY(palm);
        expect(y).toBeCloseTo(seated ? 0.58 : 0.98);
        expect(y - position.getY(cuff)).toBeCloseTo(0.13);
      }
      shape.dispose();
    }
  }
});
function mockCanvas() {
  const gradient = () => ({ addColorStop: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    fillRect() {},
    strokeRect() {},
    translate() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    stroke() {},
    fill() {},
  } as unknown as CanvasRenderingContext2D);
}

it("veils the Neophyte lamps and exposes the pair when the shades are removed", () => {
  mockCanvas();
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation(
    () => new Texture(),
  );
  for (const glow of [true, false]) {
    const pillars = hall.parts
      .filter((p) => p.type === "pillar")
      .map((p) => ({ ...p, glow }));
    const model = furnish({ ...hall, parts: pillars }, vi.fn());
    const flames = model.root.children.find(
      (m) => (m as Mesh).geometry?.name === "flame",
    ) as InstancedMesh | undefined;
    expect(flames?.count ?? 0).toBe(glow ? 0 : 2);
    const caps = model.root.children.find((m) => {
      const geometry = (m as Mesh).geometry;
      return (
        geometry instanceof CylinderGeometry &&
        geometry.parameters.radialSegments === 3
      );
    }) as InstancedMesh<CylinderGeometry, MeshStandardMaterial>;
    expect(caps.count).toBe(2);
    const matrix = new Matrix4();
    const seats = model.root.children.flatMap((m) => {
      const rim = m as InstancedMesh;
      if (
        !rim.isInstancedMesh ||
        !(rim.geometry instanceof CylinderGeometry) ||
        rim.geometry.parameters.radialSegments !== 32
      )
        return [];
      return Array.from({ length: rim.count }, (_, i) => {
        rim.getMatrixAt(i, matrix);
        return {
          center: new Vector3(0, 0.5, 0).applyMatrix4(matrix),
          radius: new Vector3().setFromMatrixScale(matrix).x / 2,
        };
      });
    });
    for (let i = 0; i < caps.count; i++) {
      caps.getMatrixAt(i, matrix);
      const base = new Vector3(0, -0.5, 0).applyMatrix4(matrix);
      const { radius } = seats.find((s) => s.center.distanceTo(base) < 1e-6)!;
      const pillar = pillars.find(
        (p) => Math.abs(p.x - base.x) < 1e-5 && Math.abs(p.z - base.z) < 1e-5,
      )!;
      const pos = caps.geometry.attributes.position;
      const corners = Array.from({ length: pos.count }, (_, j) =>
        new Vector3().fromBufferAttribute(pos, j).applyMatrix4(matrix),
      ).filter((p) => Math.abs(p.y - base.y) < 1e-5);
      expect(Math.max(...corners.map((p) => p.distanceTo(base)))).toBeCloseTo(
        radius - 0.01,
        5,
      );
      expect(
        Math.max(
          ...corners.map(
            (p) => (p.z - base.z) * (pillar.kind === "black" ? 1 : -1),
          ),
        ),
      ).toBeCloseTo(radius - 0.01, 5);
    }
    expect(caps.material.emissive.getHex() !== 0).toBe(glow);
    expect(
      model.root
        .getObjectsByProperty("type", "PointLight")
        .map((l) => l.position.y),
    ).toEqual(glow ? [2.09, 2.09] : [2.35, 2.35]);
    model.dispose();
  }
});

it("draws ready textures once and ignores late arrivals after changing scale", () => {
  mockCanvas();
  const loads = new Map<string, () => void>();
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation((url, ready) => {
    const map = new Texture(new Image());
    loads.set(url, () => ready?.(map));
    return map;
  });
  const invalidate = vi.fn();
  const model = furnish(hall, invalidate);
  const badge = model.root.getObjectByName("hegemon") as Mesh;
  expect(badge.visible).toBe(false);
  const jewel = model.root.getObjectByName("pastHierophant")!;
  expect(jewel.scale.x).toBe(lamenSize("pastHierophant"));
  expect(jewel.scale.y).toBe(jewel.scale.x);
  expect(model.root.getObjectByName("black")?.visible).toBe(true);
  loads.get("/hall-art/hegemon.svg")!();
  expect(badge.visible).toBe(true);
  expect(invalidate).toHaveBeenCalledTimes(1);
  model.dispose();
  loads.get("/hall-art/white.svg")!();
  expect(invalidate).toHaveBeenCalledTimes(1);
});

it("keeps the seated and standing profiles finite, grounded and within the station clearances", () => {
  for (const officer of hall.parts.filter((p) => p.type === "officer")) {
    const seated = !!officer.seated;
    const mesh = figure(officer.kind, seated);
    const { color, normal, position } = mesh.attributes;
    expect(color.count).toBe(position.count);
    expect(normal.count).toBe(position.count);
    expect(
      [color, normal, position].every((a) => a.array.every(Number.isFinite)),
    ).toBe(true);
    expect(mesh.index!.array.every((v) => v < position.count)).toBe(true);
    mesh.computeBoundingBox();
    const { min, max } = mesh.boundingBox!;
    expect(min.y).toBeCloseTo(0, 2);
    expect(max.y).toBeCloseTo(seated ? 1.42 : 1.71, 2);
    expect(Math.max(-min.x, max.x)).toBeLessThan(officer.w / 2 + 0.04);
    expect(Math.max(-min.z, max.z)).toBeLessThan(
      officer.d / 2 + (seated ? 0 : 0.13),
    );
    mesh.dispose();
  }
});

it("changes pose when an office moves off the dais, independent of the role name", () => {
  const plan = scenePlan(hallPreset("neophyte")!.hall)!;
  const moved = plan.parts.find((p) => p.kind === "hierophant")!;
  moved.y = 5;
  expect(room(plan, 0.5).parts.find((p) => p.id === moved.id)?.seated).toBe(
    false,
  );
});

it("keeps both moving banners clear of their poles over a full wave", () => {
  mockCanvas();
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation(
    () => new Texture(),
  );
  const banners = hall.parts.filter((p) => p.type === "banner");
  const model = furnish({ ...hall, parts: banners }, vi.fn(), {
    rtl: false,
    latin: false,
    raised: false,
    flat: "",
    letters: "",
    enochian: "",
    pyramids: "",
  });
  model.lighting(false);
  expect(banners).toHaveLength(2);
  let swing = 0;
  for (let step = 0; step < 120; step++) {
    model.tick(0.05);
    for (const banner of banners) {
      const cloth = model.root.getObjectByName(banner.kind) as Mesh;
      const v = cloth.geometry.attributes.position;
      for (let i = 0; i < v.count; i++) {
        if (Math.abs(v.getX(i)) < 0.11 && 0.034 + v.getZ(i) < 0.0175)
          throw Error("pole crosses cloth");
        swing = Math.max(swing, Math.abs(v.getZ(i)));
      }
    }
  }
  expect(swing).toBeGreaterThan(0.022);
  model.dispose();
});
