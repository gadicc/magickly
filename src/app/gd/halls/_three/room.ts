import type { ScenePlan } from "../scenePlan";

export interface Place {
  x: number;
  z: number;
}
export interface Part extends Place {
  type: string;
  kind: string;
  id: string;
  /** Ground height, width and depth in metres. */
  y: number;
  w: number;
  d: number;
  glow: boolean;
  seated?: boolean;
  yaw: number;
}
export const scales = [0.45, 0.5, 0.65];
// Physical trial dimensions, independent of diagram scale (plan 118).
export const shaftDiameter = 0.3;
const handSpan = 1.6;
const sizes: Record<string, number> = {
  cross: 0.1,
  triangle: 0.16,
  rose: 0.075,
  salt: 0.07,
  bread: 0.085,
  lamp: 0.085,
  cup: 0.08,
};
const radius = 0.22;
const inside = (p: Place, b: Part, r = 0) =>
  Math.abs(p.x - b.x) < b.w / 2 + r && Math.abs(p.z - b.z) < b.d / 2 + r;

/** Interpret the Neophyte vocabulary. Do not derive a person's dimensions
 * or the size of a double cube from the footprint of an icon. */
export function room(plan: ScenePlan, s: number) {
  const edge = 8 * s,
    east = -edge - plan.dais * s;
  const door = {
    left: (plan.door.from - 8) * s,
    right: (plan.door.to - 8) * s,
  };
  const middle = (door.left + door.right) / 2;
  const parts: Part[] = [];
  // The diagram spreads this group for readability. Honour custom edits
  // to any of its three stations literally.
  const station = plan.parts.find(
    (p) => p.type === "officer" && p.kind === "hegemon",
  );
  const post = (kind: string, offset: number) =>
    station &&
    plan.parts.find(
      (p) =>
        p.type === "pillar" &&
        p.kind === kind &&
        Math.abs(p.y - station.y) < 1e-6 &&
        Math.abs(p.x - station.x - offset) < 1e-6,
    );
  const north = post("black", -4),
    south = post("white", 4);
  let supported =
    door.left >= -edge &&
    door.right <= edge &&
    door.right - door.left > radius * 2 &&
    door.right - door.left <= 2.3;
  for (const p of plan.parts) {
    const { id, type, kind, glow } = p;
    const host = parts.find((b) => b.id === p.parent);
    let x = (p.x - 8) * s,
      z = (p.y - 8) * s;
    let y = z < -edge ? 0.15 : 0;
    if (host?.type === "platform") y = host.y + 0.15;
    const seated =
      type === "officer" &&
      (z < -edge || (kind === "hiereus" && host?.type === "platform"));
    let w = 0.46,
      d = w;
    switch (type) {
      case "item": {
        if (host?.type !== "altar" || !Object.hasOwn(sizes, kind)) {
          supported = false;
          continue;
        }
        w = d = sizes[kind];
        if (kind === "rose") w = 0.25;
        // Diagram anchors may put an icon on or over the edge of a host.
        const offset = (delta: number, span: number) => {
          const inset = Math.max(0, (host.w - span) / 2 - 0.012);
          return Math.max(-inset, Math.min(inset, (delta * 0.25) / s));
        };
        x = host.x + offset(x - host.x, w);
        z = host.z + offset(z - host.z, d);
        y = host.y + 2 * host.w;
        break;
      }
      case "altar":
        w = d = 0.5 * p.scale;
        if (kind && kind !== "black") supported = false;
        break;
      case "platform":
        w = p.width * s;
        d = p.height * s;
        break;
      case "banner":
        w = 0.64;
        d = 0.26;
        if (!["east", "west"].includes(kind)) supported = false;
        // A foot straddling the step needs support.
        if (z < -edge) z = Math.min(z, -edge - d / 2);
        break;
      case "pillar":
        if (!["black", "white"].includes(kind)) supported = false;
        if (station && north && south && (p === north || p === south))
          x =
            (station.x - 8) * s +
            ((p === north ? -1 : 1) * (handSpan + shaftDiameter)) / 2;
        break;
      case "officer":
        w = seated ? 0.57 : 0.51;
        d = seated ? 0.68 : 0.51;
        // Keep the authored station on the threshold. Stand beside the
        // opening so the reader can pass the Keryx and the Sentinel.
        if (
          (kind === "keryx" || kind === "sentinel") &&
          Math.abs(x - middle) < 0.45 &&
          Math.abs(z - edge) < 1
        )
          x = middle + (middle > 0 ? -1 : 1) * (kind === "keryx" ? 1 : 0.68);
        break;
      default:
        supported = false;
        continue;
    }
    if (
      Math.abs(x) > edge ||
      z < east ||
      z > edge + 1.5 ||
      (z > edge && Math.abs(x - middle) > 1.15)
    )
      supported = false;
    const yaw = z < -edge ? 0 : seated ? Math.PI : Math.atan2(-x, -z);
    parts.push({ id, type, kind, x, y, z, w, d, glow, seated, yaw });
  }
  const solids = parts.filter(
    (b) => b.type !== "platform" && b.type !== "item",
  );
  const platforms = parts.filter((b) => b.type === "platform");
  const height = (p: Place) => {
    const platform = platforms.find((b) => inside(p, b));
    return platform ? platform.y + 0.15 : p.z < -edge ? 0.15 : 0;
  };
  const free = (p: Place) => {
    if (
      Math.abs(p.x) > edge - radius ||
      p.z < east + radius ||
      p.z > edge + 1.5 - radius
    )
      return false;
    if (
      Math.abs(p.z - edge) < radius &&
      (p.x < door.left + radius || p.x > door.right - radius)
    )
      return false;
    if (p.z > edge && Math.abs(p.x - middle) > 1.15 - radius) return false;
    // Allow turning sideways to pass between the Hegemon and a base.
    return !solids.some((b) =>
      inside(p, b, b.type === "pillar" || b.type === "officer" ? 0.17 : radius),
    );
  };
  const start = { x: middle, z: edge - 0.4 };
  return {
    s,
    edge,
    east,
    door,
    middle,
    parts,
    supported,
    free,
    height,
    levels: [...new Set([0, 0.15, ...platforms.map((p) => p.y + 0.15)])].sort(
      (a, b) => b - a,
    ),
    solids,
    start,
    walkable: supported && free(start),
  };
}
export type Room = ReturnType<typeof room>;

/** Short substeps keep even a long frame from skipping through a pillar.
 * Resolve the axes independently so a diagonal approach slides along walls. */
export function move(hall: Room, from: Place, dx: number, dz: number) {
  const count = Math.ceil(Math.hypot(dx, dz) / 0.05);
  const p = { ...from };
  for (let i = 0; i < count; i++) {
    if (hall.free({ x: p.x + dx / count, z: p.z })) p.x += dx / count;
    if (hall.free({ x: p.x, z: p.z + dz / count })) p.z += dz / count;
  }
  return p;
}
