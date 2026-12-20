import {
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  type Ray,
  Raycaster,
  SRGBColorSpace,
  TextureLoader,
} from "three";
import { panels, relief } from "@/app/gd/halls/_three/panels.generated";
import { room } from "@/app/gd/halls/_three/room";
import { gridSize, raisedGrid } from "@/app/gd/halls/_three/tablets";
import { stage } from "./art";

// Preserve the projection of each printed square. Only the paths between
// the bases and the outer margin are added in the walkable interpretation.
const field = { side: 5.2, pitch: 6.8 };
export function pyramidRoom(union: boolean) {
  const { columns, rows } = gridSize(union);
  const { side, pitch } = field;
  const edge = (Math.max(rows, columns) * pitch) / 2 + 2;
  const space = room({ parts: [], dais: 0, door: undefined }, edge / 8);
  space.start = { x: 0, z: (rows * pitch) / 2 + 1.15 };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      space.solids.push({
        id: r + "." + c,
        type: "pyramid",
        kind: "",
        x: (c + 0.5 - columns / 2) * pitch,
        z: (r + 0.5 - rows / 2) * pitch,
        y: 0,
        w: side,
        d: side,
        height: side / 4,
        yaw: 0,
        glow: false,
      });
    }
  return space;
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
  for (const { x, z, w } of hall.solids) {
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
  walking: boolean,
  latin: boolean,
  stereo: boolean,
  invalidate: () => void,
  failed: () => void,
) {
  const union = name === "tablet-union";
  const { columns } = gridSize(union);
  const hall = pyramidRoom(union);
  const root = new Group(),
    board = new Group();
  const key = new DirectionalLight("#fff0d5", 2);
  key.position.set(-3, 7, 3);
  root.add(board, key, new HemisphereLight("#fff5ff", "#ffeede", 1.9));
  const sky = stage();
  sky.root.scale.setScalar(walking ? 6 : 1);
  root.add(sky.root);
  const material = new MeshStandardMaterial({ roughness: 0.72 });
  const grid = new Mesh(
    raisedGrid(union, walking ? field : undefined),
    material,
  );
  grid.name = name;
  const width = union ? 1 : 0.735,
    height = width / panels[name];
  const base = new Mesh<
    PlaneGeometry,
    MeshStandardMaterial | MeshBasicMaterial
  >(new PlaneGeometry(), material);
  const tile = new Mesh(grid.geometry.clone(), material);
  tile.visible = false;
  board.add(grid, base, tile);
  const cast = new Raycaster();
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
  const floor = walking ? paths(hall) : undefined;
  if (walking) {
    board.rotation.x = -Math.PI / 2;
    base.scale.setScalar(2 * hall.edge);
    base.material = new MeshBasicMaterial({ map: floor });
  } else {
    grid.scale.set(width, height, width);
    base.scale.set(width, height, 1);
    base.position.z = -0.001;
    board.rotation.x = stereo ? -0.36 : -Math.PI / 2;
    board.position.z = stereo ? -1.26 : 0;
  }
  let focused = false;
  return {
    root,
    board,
    hall,
    walking,
    name,
    align(y: number) {
      if (!walking) board.position.y = y - 0.06;
    },
    pick(ray: Ray, select: (square?: [number, number]) => void) {
      if (walking || !material.map) return;
      cast.ray.copy(ray);
      const hit = cast.intersectObject(focused ? tile : grid, false)[0];
      if (!hit || hit.faceIndex == null) return;
      const count = relief.length;
      const i = Math.floor((hit.faceIndex * 3) / count);
      return {
        point: hit.point,
        select: () => {
          if (!focused) {
            tile.geometry.setDrawRange(i * count, count);
            const pos = grid.geometry.attributes.position;
            const x = (pos.getX(i * count) + pos.getX(i * count + 6)) / 2;
            const y = (pos.getY(i * count) + pos.getY(i * count + 1)) / 2;
            const size = 0.67 / (pos.getX(i * count + 6) - pos.getX(i * count));
            tile.scale.set(size, (size * height) / width, size);
            tile.position.set(-x * size, -y * tile.scale.y, 0);
            tile.frustumCulled = false;
          }
          focused = !focused;
          tile.visible = focused;
          grid.visible = base.visible = !focused;
          select(
            focused
              ? [Math.floor(i / columns) + 1, (i % columns) + 1]
              : undefined,
          );
          invalidate();
        },
      };
    },
    dispose() {
      retired = true;
      root.removeFromParent();
      sky.dispose();
      for (const r of [
        grid.geometry,
        tile.geometry,
        base.geometry,
        material,
        map,
      ])
        r.dispose();
      if (floor) {
        floor.dispose();
        base.material.dispose();
      }
    },
  };
}
