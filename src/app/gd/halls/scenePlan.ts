import { type HallNode, resolveHall } from "magick-components/gd/hall";
import { gdHallArt } from "./art";

/** The compact part of a layout needed for the 3D preview. The public
 * page does this on the server, the editor with its current valid row. */
export function scenePlan(hall: HallNode) {
  const { dais, doors, objects } = resolveHall(hall, { art: gdHallArt });
  if (doors.length !== 1 || doors[0].side !== "west" || objects.length > 64)
    return null;
  const parts = objects.map(({ node, path, cx, cy, width, height, scale }) => ({
    id: path.join("."),
    parent: path.slice(0, -1).join("."),
    type: node.type,
    kind: String(node.role ?? node.kind ?? ""),
    x: cx,
    y:
      hall.children?.[path[0]]?.type === "dais" && node.y == null && !node.at
        ? -dais / 2
        : cy,
    width,
    height,
    scale,
    glow: node.glow === true || node.glow === "true",
  }));
  return { dais, door: doors[0], parts };
}
export type ScenePlan = NonNullable<ReturnType<typeof scenePlan>>;
