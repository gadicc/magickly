import {
  type BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  type Ray,
  Raycaster,
  SRGBColorSpace,
  TextureLoader,
} from "three";

import { markedMaterial } from "@/app/enochian/tablets/three/markedMaterial";
import { room } from "@/app/gd/halls/_three/room";
import { gridSize, raisedGrid } from "@/app/gd/halls/_three/tablets";
import { stage } from "./art";
import { studies } from "./squares";
import { beacon, fieldPath } from "./studies";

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

type Face = Record<
  "markCell" | "color" | "markInk" | "markOutline" | "markUv",
  number[]
>;
/** Expand the build-time dictionary once into the shared shader's attributes. */
export function paintField(
  grid: BufferGeometry,
  { faces, indices }: { faces: Face[]; indices: number[] },
) {
  const p = grid.attributes.position;
  if (indices.length * 6 !== p.count) throw Error("Unexpected field size");
  for (const key of [
    "markCell",
    "markInk",
    "markOutline",
    "markUv",
    "color",
  ] as const) {
    const size = key === "markUv" ? 2 : faces[0][key].length;
    const data = new Float32Array(p.count * size);
    indices.forEach((index, i) => {
      const value = faces[index][key];
      if (key === "markUv") data.set(value, i * 6 * size);
      else for (let j = 0; j < 6; j++) data.set(value, (i * 6 + j) * size);
    });
    grid.setAttribute(key, new Float32BufferAttribute(data, size));
  }
  grid.setAttribute(
    "markTint",
    new Float32BufferAttribute(new Float32Array(p.count * 4), 4),
  );
  grid.setAttribute(
    "markValley",
    new Float32BufferAttribute(
      Array.from({ length: p.count }, (_, i) => (p.getY(i) * 4) / field.side),
      1,
    ),
  );
}

export function tabletSpace(
  name: string,
  latin: boolean,
  invalidate: () => void,
  failed: () => void,
) {
  const union = name === "tablet-union";
  const hall = pyramidRoom(union);
  const root = new Group();
  const key = new DirectionalLight("#fff0d5", 2);
  key.position.set(-3, 7, 3);
  root.add(key, new HemisphereLight("#fff5ff", "#ffeede", 1.9));
  const sky = stage();
  sky.root.scale.setScalar(6);
  root.add(sky.root);
  const request = new AbortController();
  const { signal } = request;
  const failure = () => {
    if (!signal.aborted) failed();
  };
  const ready = () => {
    if (!signal.aborted) invalidate();
  };
  const map = new TextureLoader().load(
    fieldPath + (latin ? "latin" : "enochian") + ".webp",
    ready,
    undefined,
    failure,
  );
  map.flipY = false;
  map.anisotropy = 8;
  // Skip the close study's grain and bump in stereo. Keep the same
  // Y-up object normals as the study so the crease stops at the top.
  const material = markedMaterial(map, true);
  const placeholder = new MeshBasicMaterial({ color: "#755946" });
  const grid = new Mesh<BufferGeometry, Material>(
    raisedGrid(union, field).rotateX(-Math.PI / 2),
    placeholder,
  );
  grid.name = name;
  const floor = paths(hall);
  const base = new Mesh(
    new PlaneGeometry(2 * hall.edge, 2 * hall.edge),
    new MeshBasicMaterial({ map: floor }),
  );
  base.rotation.x = -Math.PI / 2;
  root.add(grid, base);
  root.updateMatrixWorld();
  const aim = surfacePicker([grid, base]);
  const markers = studies
    .filter((s) => s.tablet === name)
    .map((s) => {
      const peak =
        hall.peaks[(s.row - 1) * gridSize(union).columns + s.column - 1];
      const mark = beacon(s, peak, field.side / 4, latin, ready, failure);
      root.add(mark.base);
      return mark;
    });
  void fetch(fieldPath + name + ".json", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })
    .then((r) => r.json())
    .then((data) => {
      if (signal.aborted) return;
      paintField(grid.geometry, data);
      grid.material = material;
      invalidate();
    })
    .catch(failure);
  return {
    root,
    hall,
    name,
    markers,
    aim(ray: Ray) {
      const hit = aim(ray);
      for (const { light, star } of markers) {
        if (
          light.visible &&
          ray.distanceSqToPoint(star) < 0.56 &&
          (!hit ||
            ray.origin.distanceToSquared(star) <
              ray.origin.distanceToSquared(hit))
        ) {
          const top = star.clone();
          top.y = field.side / 4;
          return top;
        }
      }
      return hit;
    },
    dispose() {
      request.abort();
      for (const mark of markers) mark.dispose();
      root.removeFromParent();
      sky.dispose();
      for (const r of [
        grid.geometry,
        base.geometry,
        base.material,
        material,
        placeholder,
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
