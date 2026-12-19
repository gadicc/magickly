import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  type MeshStandardMaterial,
  type Ray,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from "three";
import type { TabletSettings } from "../tabletSettings";
import { relief } from "./panels.generated";
import { controls } from "./plaques";
import type { Part, Room } from "./room";
import { subject } from "./visit";

type Face = Mesh<BufferGeometry, MeshStandardMaterial>;

/** Project the same drawing onto the raised grid. Keep the sigil and
 * frame on the backing plane. TabletSvg fits a 244 × 264 grid in a
 * 210 × 297 viewport then translates it by (10.5,48) and scales by .9. */
export function raisedGrid(union: boolean) {
  const positions: number[] = [],
    uv: number[] = [];
  const [w, h, columns, rows] = union ? [124, 104, 5, 4] : [210, 297, 12, 13];
  const unit = union ? 20 : (20 * 0.9 * w) / 244;
  const centre = union ? h / 2 : 48 + (0.9 * h) / 2;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      for (const [x, y, z] of relief) {
        const u = 0.5 + ((col + 0.5 + x - columns / 2) * unit) / w;
        const v = 1 - (centre + (row + 0.5 + z - rows / 2) * unit) / h;
        uv.push(u, v);
        positions.push(u - 0.5, v - 0.5, (y * unit) / w);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** A single active panel per room. Board-local controls share the
 * visit's display settings, even after resizing or changing rooms. */
export function tablets(
  settings: TabletSettings,
  invalidate: () => void,
  hall: Room,
) {
  const ui = controls(settings.rtl);
  const loader = new TextureLoader();
  const boards: {
    frame: Group;
    part: Part;
    width: number;
    height: number;
    union: boolean;
    refresh(): void;
    dispose(): void;
  }[] = [];
  let opened: Group | undefined;
  function change(key: "raised" | "latin") {
    settings[key] = !settings[key];
    for (const board of boards) board.refresh();
    buttons();
  }
  function buttons() {
    ui.clear();
    for (const { frame, width, height, union } of boards) {
      const size = height * (union ? 0.095 : 0.115);
      const toggle = () => {
        opened = opened === frame ? undefined : frame;
        buttons();
      };
      const cog = ui.button(
        frame,
        "⚙",
        toggle,
        width / 2 - size * 0.68,
        height / 2 - size * 0.64,
        size,
        size,
      );
      cog.name = "tablet-settings";
      if (opened !== frame) continue;
      const y = -height / 2 - 0.04 - width * 0.07;
      const x = width * 0.26 * (settings.rtl ? -1 : 1);
      ui.button(
        frame,
        settings.raised ? settings.flat : settings.pyramids,
        () => change("raised"),
        -x,
        y,
        width * 0.5,
        width * 0.14,
      ).name = "tablet-shape";
      ui.button(
        frame,
        settings.latin ? settings.enochian : settings.letters,
        () => change("latin"),
        x,
        y,
        width * 0.5,
        width * 0.14,
      ).name = "tablet-script";
    }
    invalidate();
  }
  return {
    mount(face: Face, name: string, part: Part) {
      const union = name === "tablet-union";
      const { x: width, y: height } = face.scale;
      const frame = new Group();
      frame.position.copy(face.position);
      frame.rotation.copy(face.rotation);
      frame.translateZ(0.004);
      face.parent!.add(frame);
      face.name = name;
      face.visible = false;
      let pending: Texture | undefined;
      let grid: Mesh | undefined;
      function refresh() {
        pending?.dispose();
        const { raised, latin } = settings;
        const key =
          name + (raised ? "-pyramids" : "") + (latin ? "-latin" : "");
        const request = loader.load(
          "/hall-panels/" + key + ".webp",
          (map) => {
            if (pending !== map) return;
            pending = undefined;
            face.material.map?.dispose();
            face.material.map = map;
            face.material.needsUpdate = true;
            face.visible = true;
            if (raised && !grid) {
              grid = new Mesh(raisedGrid(union), face.material);
              grid.scale.z = width;
              grid.position.z = 0.0005;
              face.add(grid);
            }
            if (grid) grid.visible = raised;
            invalidate();
          },
          undefined,
          () => {
            if (pending !== request) return;
            pending.dispose();
            pending = undefined;
            // Revert every board together. A missing default must not loop.
            if (!raised && !latin) return;
            settings.raised = settings.latin = false;
            for (const board of boards) board.refresh();
            buttons();
          },
        );
        pending = request;
        pending.colorSpace = SRGBColorSpace;
        pending.anisotropy = 4;
      }
      boards.push({
        frame,
        part,
        width,
        height,
        union,
        refresh,
        dispose() {
          pending?.dispose();
          pending = undefined;
          face.material.map?.dispose();
          grid?.geometry.dispose();
        },
      });
      refresh();
    },
    buttons,
    pick(ray: Ray) {
      const hit = ui.pick(ray);
      if (!hit) return;
      const board = boards.find((b) => b.frame === hit.button?.parent);
      if (!board?.frame.visible || !board.frame.parent?.visible) return;
      // The collision box includes the cog on its own panel.
      if (!subject(hall, ray, ray.origin.distanceTo(hit.point), board.part))
        return hit;
    },
    highlight: ui.highlight,
    dispose() {
      ui.clear();
      for (const board of boards) board.dispose();
    },
  };
}
