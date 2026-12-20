import {
  DEFAULT_HALL_ART,
  type HallNode,
  resolveHall,
} from "magick-components/gd/hall";

/** The compact part of a layout needed for the 3D preview. The public
 * page does this on the server, the editor with its current valid row. */
export function scenePlan(hall: HallNode) {
  // Geometry and variants are independent of the SVG font. Keep Next's
  // page-only font loader out of the static VR catalogue and stills.
  const { dais, doors, objects } = resolveHall(hall, { art: DEFAULT_HALL_ART });
  if (
    doors.length > 1 ||
    doors.some((d) => d.side !== "west") ||
    !objects.length ||
    objects.length > 64
  )
    return null;
  const parts = objects.map(
    ({ node, artKey, path, cx, cy, width, height, scale }) => ({
      id: path.join("."),
      parent: path.slice(0, -1).join("."),
      type: node.type,
      kind: String(
        node.role ??
          node.kind ??
          node.element ??
          node.letter ??
          node.planet ??
          node.n ??
          node.text ??
          "",
      ),
      variant: artKey + ":" + DEFAULT_HALL_ART.get(artKey)?.variant(node),
      front: node.mount === "front" || undefined,
      anchor: node.anchor ? String(node.anchor) : undefined,
      wall:
        hall.children?.[path[0]]?.type === "banners"
          ? String(hall.children[path[0]].side ?? "east")
          : undefined,
      x: cx,
      y:
        path.length === 2 &&
        hall.children?.[path[0]]?.type === "dais" &&
        node.y == null &&
        !node.at
          ? -dais / 2
          : cy,
      width,
      height,
      scale,
      glow: node.glow === true || node.glow === "true",
    }),
  );
  return { dais, door: doors.at(0), parts };
}
export type ScenePlan = NonNullable<ReturnType<typeof scenePlan>>;
