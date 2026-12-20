import {
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  type Ray,
  Raycaster,
  SRGBColorSpace,
  TextureLoader,
} from "three";

import { room } from "@/app/gd/halls/_three/room";
import { gridSize, raisedGrid } from "@/app/gd/halls/_three/tablets";
import { stage } from "./art";

// Preserve the projection of each printed square. Only the paths between
// the bases and the outer margin are added in the walkable interpretation.
export const field = { side: 5.2, pitch: 6.8 };
export function pyramidRoom(union: boolean) {
  const { columns, rows } = gridSize(union);
  const { side, pitch } = field;
  const edge = (Math.max(rows, columns) * pitch) / 2 + 2;
  const space = room({ parts: [], dais: 0, door: undefined }, edge / 8);
  space.start = { x: 0, z: (rows * pitch) / 2 + 1.15 };
  space.pace = 3;
  const peaks = Array.from({ length: rows * columns }, (_, i) => ({
    x: ((i % columns) + 0.5 - columns / 2) * pitch,
    z: (Math.floor(i / columns) + 0.5 - rows / 2) * pitch,
  }));
  // The mesh rises one quarter of a side over a third of a side.
  // Distance to the nearest square's centre in the maximum norm gives
  // four planar slopes with a level middle third, even on a diagonal.
  const offset = (p: number, n: number) => {
    const at = Math.floor(p / pitch + n / 2);
    return at < 0 || at >= n
      ? Infinity
      : Math.abs(p - (at + 0.5 - n / 2) * pitch);
  };
  space.height = ({ x, z }) =>
    Math.max(
      0,
      Math.min(
        side / 4,
        (side / 2 - Math.max(offset(x, columns), offset(z, rows))) * 0.75,
      ),
    );
  return { ...space, peaks };
}

function paths(hall: ReturnType<typeof pyramidRoom>) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2048;
  const c = canvas.getContext("2d")!;
  const scale = 1024 / hall.edge;
  c.translate(1024, 1024);
  c.scale(scale, scale);
  c.fillStyle = "#24192e";
  c.fillRect(-hall.edge, -hall.edge, hall.edge * 2, hall.edge * 2);
  c.strokeStyle = "#be8a4a";
  c.lineWidth = 0.06;
  const rim = hall.edge - 0.22;
  c.strokeRect(-rim, -rim, 2 * rim, 2 * rim);
  c.shadowBlur = 14;
  c.shadowColor = "black";
  const w = field.side;
  for (const { x, z } of hall.peaks) {
    c.fillStyle = "#110d17";
    c.fillRect(x - w / 2, z - w / 2, w, w);
    const span = w + 0.36;
    c.strokeRect(x - span / 2, z - span / 2, span, span);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function tabletSpace(
  name: string,
  latin: boolean,
  invalidate: () => void,
  failed: () => void,
) {
  const union = name === "tablet-union";
  const hall = pyramidRoom(union);
  const root = new Group(),
    board = new Group();
  const key = new DirectionalLight("#fff0d5", 2);
  key.position.set(-3, 7, 3);
  root.add(board, key, new HemisphereLight("#fff5ff", "#ffeede", 1.9));
  const sky = stage();
  sky.root.scale.setScalar(6);
  root.add(sky.root);
  const material = new MeshStandardMaterial({ roughness: 0.72 });
  const grid = new Mesh(raisedGrid(union, field), material);
  grid.name = name;
  const floor = paths(hall);
  const base = new Mesh(
    new PlaneGeometry(2 * hall.edge, 2 * hall.edge),
    new MeshBasicMaterial({ map: floor }),
  );
  board.rotation.x = -Math.PI / 2;
  board.add(grid, base);
  board.updateMatrixWorld();
  const aim = surfacePicker([grid, base]);
  let retired = false;
  const map = new TextureLoader().load(
    "/hall-panels/" + name + "-pyramids" + (latin ? "-latin" : "") + ".webp",
    () => {
      if (!retired) {
        material.map = map;
        material.needsUpdate = true;
        invalidate();
      }
    },
    undefined,
    () => {
      if (!retired) failed();
    },
  );
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return {
    root,
    hall,
    name,
    aim,
    dispose() {
      retired = true;
      root.removeFromParent();
      sky.dispose();
      for (const r of [
        grid.geometry,
        base.geometry,
        base.material,
        material,
        map,
        floor,
      ])
        r.dispose();
    },
  };
}

// The first visible face wins, including a slope hiding a path behind it.
export function surfacePicker(surfaces: Object3D[]) {
  const cast = new Raycaster();
  return (ray: Ray) => {
    cast.ray.copy(ray);
    return cast.intersectObjects(surfaces, false)[0]?.point;
  };
}
