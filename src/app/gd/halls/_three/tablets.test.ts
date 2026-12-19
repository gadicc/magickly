// @vitest-environment jsdom
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Ray,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import { afterEach, expect, it, vi } from "vitest";
import type { Part, Room } from "./room";
import { raisedGrid, tablets } from "./tablets";

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([true, false])(
  "matches the raised grid to the printed squares (union %s)",
  (union) => {
    const grid = raisedGrid(union);
    const { position, uv, normal } = grid.attributes;
    expect(position.count).toBe((union ? 20 : 156) * 30);
    for (let i = 0; i < position.count; i++) {
      if (
        Math.abs(position.getX(i) + 0.5 - uv.getX(i)) > 1e-6 ||
        Math.abs(position.getY(i) + 0.5 - uv.getY(i)) > 1e-6 ||
        normal.getZ(i) <= 0
      )
        throw Error("bad projection at " + i);
    }
    grid.computeBoundingBox();
    const bounds = grid.boundingBox!;
    expect(bounds.min.x).toBeCloseTo(union ? -50 / 124 : -108 / 244);
    expect(bounds.max.y).toBeCloseTo(union ? 40 / 104 : 0.5 - 81 / 297);
    expect(bounds.max.z).toBeCloseTo(union ? 5 / 124 : 4.5 / 244);
    grid.dispose();
  },
);

it("changes every board for this visit, ignoring stale and retired maps", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath() {},
    roundRect() {},
    fill() {},
    stroke() {},
    fillText() {},
  } as unknown as CanvasRenderingContext2D);
  const errors = new Map<string, () => void>();
  const loads = new Map<string, () => void>();
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation(
    (url, ready, _, failed) => {
      errors.set(url, () => failed?.(new Error("offline")));
      const texture = new Texture(new Image());
      loads.set(url, () => ready?.(texture));
      return texture;
    },
  );
  const invalidate = vi.fn();
  const settings = {
    rtl: false,
    latin: false,
    raised: false,
    letters: "Latin letters",
    enochian: "Enochian letters",
    flat: "Flat tablets",
    pyramids: "Show pyramids",
  };
  const solids: Part[] = [];
  const boards = tablets(settings, invalidate, { solids } as Room);
  const root = new Group();
  const mount = (name: string, x: number) => {
    const face = new Mesh(new PlaneGeometry(), new MeshStandardMaterial());
    face.position.x = x;
    face.scale.set(210 / 297, 1, 1);
    root.add(face);
    boards.mount(face, "tablet-" + name, { type: "tablet" } as Part);
    return face;
  };
  const earth = mount("earth", 0),
    air = mount("air", 2);
  boards.buttons();
  expect(loads.size).toBe(2);
  function select(part: string) {
    root.updateMatrixWorld();
    const pos = root
      .getObjectByName("tablet-" + part)!
      .getWorldPosition(new Vector3());
    pos.z = 1;
    const ray = new Ray(pos, new Vector3(0, 0, -1));
    solids.push({
      x: pos.x,
      y: -1,
      z: 0.5,
      type: "pillar",
      w: 0.4,
      d: 0.4,
    } as Part);
    expect(boards.pick(ray)).toBeUndefined();
    solids.pop();
    const hit = boards.pick(ray);
    expect(hit?.button?.name).toBe("tablet-" + part);
    hit!.select();
  }
  select("settings");
  select("shape");
  select("script");
  for (const face of [earth, air]) {
    const src = "/hall-panels/" + face.name;
    loads.get(src + "-pyramids-latin.webp")!();
    const map = face.material.map;
    expect(map).toBeTruthy();
    expect(face.children[0].visible).toBe(true);
    loads.get(src + "-pyramids.webp")!();
    loads.get(src + ".webp")!();
    expect(face.material.map).toBe(map);
  }
  select("shape");
  loads.get("/hall-panels/tablet-air-latin.webp")!();
  expect(air.children[0].visible).toBe(false);
  select("settings");
  expect(root.getObjectByName("tablet-script")).toBeUndefined();
  errors.get("/hall-panels/tablet-earth-latin.webp")!();
  expect(settings).toMatchObject({ raised: false, latin: false });
  boards.dispose();
  invalidate.mockClear();
  loads.get("/hall-panels/tablet-earth.webp")!();
  expect(invalidate).not.toHaveBeenCalled();
});
