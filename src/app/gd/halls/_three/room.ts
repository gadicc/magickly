import type { ScenePlan } from "../scenePlan";
import { footprints } from "./furnishings";
import { panelNames, panels } from "./panels.generated";

export interface Place {
  x: number;
  z: number;
}
export interface Part extends Place {
  type: string;
  kind: string;
  id: string;
  /** Ground height and world-aligned collision box in metres. */
  y: number;
  w: number;
  d: number;
  height?: number;
  glow: boolean;
  seated?: boolean;
  yaw: number;
  art?: string;
  mount?: "flat" | "stand" | "wall" | "plinth" | "top" | "front";
}

export const scales = [0.45, 0.5, 0.65];
export const shaftDiameter = 0.3;
const handSpan = 1.6;
const sizes: Record<string, [number, number]> = {
  lantern: footprints.lantern,
  chalice: footprints.chalice,
  gong: footprints.gong,
  brazier: footprints.brazier,
  candle: footprints.candle,
  censer: footprints.censer,
  fan: footprints.fan,
  rose: [0.25, 0.075],
  salt: [0.07, 0.07],
  bread: [0.085, 0.085],
  lamp: [0.085, 0.085],
  whiteLamp: [0.085, 0.085],
  cup: [0.08, 0.08],
};
const radius = 0.22;
const inside = (p: Place, b: Part, r = 0) =>
  Math.abs(p.x - b.x) < b.w / 2 + r && Math.abs(p.z - b.z) < b.d / 2 + r;
const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
const quarter = Math.PI / 2;
/** The authored squares fix stations. People, seats and vessels keep
 * physical sizes independent of the diagram's icon or tile size. */
export function room(plan: ScenePlan, s: number) {
  const edge = 8 * s,
    east = -edge - plan.dais * s;
  const door = plan.door && {
    left: (plan.door.from - 8) * s,
    right: (plan.door.to - 8) * s,
  };
  const middle = door ? (door.left + door.right) / 2 : 0,
    west = edge + (door ? 1.5 : 0);
  const parts: Part[] = [];
  const focus = plan.parts.find(
    (p) => p.type === "altar" && p.kind !== "white",
  );
  // Only the spread Neophyte group uses a physical hand span. Honour edits.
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
    !door ||
    (door.left >= -edge &&
      door.right <= edge &&
      door.right - door.left > radius * 2 &&
      door.right - door.left <= 2.3);
  for (const p of plan.parts) {
    const { id, type, glow } = p;
    let kind = p.kind;
    const host = parts.find((b) => b.id === p.parent);
    let x = (p.x - 8) * s,
      z = (p.y - 8) * s;
    let y = z < -edge ? 0.15 : 0;
    if (host?.type === "platform") y = host.y + 0.15;
    const seated =
      type === "officer" &&
      ((z < -edge && !kind.endsWith("Adept")) ||
        (kind === "hiereus" && host?.type === "platform"));
    let yaw: number | undefined;
    let w = 0.46,
      d = w,
      height: number | undefined,
      mount: Part["mount"];
    // Resolve only catalogue entries. Custom hall input never supplies a URL.
    let art = panelNames.get(p.variant);
    switch (type) {
      case "tarotKey":
      case "item": {
        if (kind === "lamp" && p.variant === "item:lamp:white")
          kind = "whiteLamp";
        if (p.wall && kind === "gong") {
          z = east + 0.25;
          y = z < -edge ? 0.15 : 0;
        }
        if (p.front && kind === "lightning" && art && host?.type === "altar") {
          mount = "front";
          x = host.x;
          z = host.z + host.d / 2;
          y = host.y + host.w;
          d = Math.min(0.48, host.w * 0.96);
          w = d * panels[art];
          yaw = 0;
          break;
        }
        if (
          host?.type === "altar" &&
          (art === "cross-latin" || art === "triangle-up")
        ) {
          art = undefined;
          w = d =
            kind === "cross"
              ? (0.1 * p.scale) / 0.235
              : (0.16 * p.scale) / 0.42;
        } else if (art) {
          const span =
            host?.type === "altar"
              ? Math.min(type === "tarotKey" ? 0.222 : 0.32, p.scale * 0.5)
              : kind === "pantacle"
                ? 0.24
                : 0.48;
          const ratio = panels[art];
          w = span * Math.min(1, ratio);
          d = span / Math.max(1, ratio);
        } else if (Object.hasOwn(sizes, kind)) [w, d] = sizes[kind];
        else {
          supported = false;
          continue;
        }
        if (host?.type === "altar") {
          mount = "top";
          // Convert a local diagram offset to the double cube, inset at its rim.
          const offset = (delta: number, span: number) =>
            clamp((delta * 0.25) / s, Math.max(0, (host.w - span) / 2 - 0.012));
          x = host.x + offset(x - host.x, w);
          z = host.z + offset(z - host.z, d);
          y = host.y + 2 * host.w;
          // The cross nests in the upright triangle in both Zelator parts.
          const triangle =
            kind === "cross" &&
            parts.find(
              (b) =>
                b.type === "item" &&
                b.kind === "triangle" &&
                !b.art &&
                b.y === y &&
                Math.abs(b.x - x) < 0.001 &&
                Math.abs(b.z - z) < b.w / 4,
            );
          if (triangle) z = triangle.z;
        } else if (kind === "gong" || kind === "brazier") {
          height = kind === "gong" ? 1.4 : 0.5;
        } else if (art && kind !== "pantacle") mount = "flat";
        else {
          mount = "plinth";
          w = d = 0.32;
          height = 1.1;
        }
        break;
      }
      case "hebrewLetter":
      case "tablet":
      case "marker":
      case "card":
      case "board":
      case "kamea":
      case "seal": {
        if (!art && type !== "marker") {
          supported = false;
          continue;
        }
        const letter = type === "hebrewLetter";
        if (letter && !p.wall) {
          mount = "flat";
          w = d = Math.min(0.65, 0.61 * p.scale);
          break;
        }
        const ratio = art ? panels[art] : 2.5;
        const span = letter
          ? 0.5
          : type === "tablet"
            ? Math.min(1.32, p.scale)
            : type === "board"
              ? 1.18
              : 0.78;
        const breadth = span * Math.min(1, ratio),
          tall = span / Math.max(1, ratio);
        mount = p.wall ? "wall" : "stand";
        const side =
          p.wall ??
          (p.anchor && ["north", "south", "east", "west"].includes(p.anchor)
            ? p.anchor
            : undefined) ??
          (type === "card" || type === "tablet"
            ? x < -edge * 0.7
              ? "north"
              : x > edge * 0.7
                ? "south"
                : z > 0
                  ? "west"
                  : "east"
            : "east");
        yaw =
          side === "north"
            ? quarter
            : side === "south"
              ? -quarter
              : side === "west"
                ? Math.PI
                : 0;
        const across = Math.abs(yaw) === quarter;
        w = across ? 0.1 : breadth;
        d = across ? breadth : 0.1;
        if (p.wall) {
          if (across) x = (side === "north" ? -1 : 1) * (edge - 0.055);
          else {
            z = side === "east" ? east + 0.055 : edge - 0.055;
            x = clamp(x, edge - w / 2 - 0.03);
          }
          y = 2.48 - tall / 2;
        }
        height = mount === "wall" ? tall : 1.34 + tall / 2;
        break;
      }
      case "shewbread":
      case "candlestick":
      case "throne":
        [w, d] = footprints[type];
        height = type === "shewbread" ? 1 : type === "throne" ? 1.5 : 1.25;
        yaw = 0;
        break;
      case "veil":
        w = p.width * s;
        d = 0.06;
        height = 2.55;
        break;
      case "altar":
        w = d = 0.5 * p.scale;
        if (kind && !["black", "white"].includes(kind)) supported = false;
        break;
      case "platform":
        w = p.width * s;
        d = p.height * s;
        break;
      case "banner":
        w = 0.64;
        d = 0.26;
        yaw = z > 0 ? Math.PI : 0;
        if (!["east", "west"].includes(kind)) supported = false;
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
        if (
          door &&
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
      z > west ||
      (z > edge && Math.abs(x - middle) > 1.15)
    )
      supported = false;
    yaw ??=
      z < -edge
        ? 0
        : seated
          ? Math.PI
          : Math.atan2(
              ((focus?.x ?? 8) - 8) * s - x,
              ((focus?.y ?? 8) - 8) * s - z,
            );
    parts.push({
      id,
      type,
      kind,
      x,
      y,
      z,
      w,
      d,
      glow,
      seated,
      yaw,
      art,
      mount,
      height,
    });
  }
  // The translucent veil is soft. Let visitors reach the altar behind it.
  const solids = parts.filter(
    (b) =>
      b.type !== "platform" &&
      b.type !== "veil" &&
      b.mount !== "front" &&
      b.mount !== "top" &&
      b.mount !== "flat" &&
      b.mount !== "wall",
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
      p.z > west - radius
    )
      return false;
    if (
      door &&
      Math.abs(p.z - edge) < radius &&
      (p.x < door.left + radius || p.x > door.right - radius)
    )
      return false;
    if (p.z > edge && Math.abs(p.x - middle) > 1.15 - radius) return false;
    return !solids.some((b) =>
      inside(p, b, b.type === "pillar" || b.type === "officer" ? 0.17 : radius),
    );
  };
  let start = { x: middle, z: edge - 0.4 };
  // Unmarked entrance: search inwards from the west, with room for a first step.
  if (!door) {
    const spots = Array.from({ length: 7 }, (_, i) => ({
      x: Math.ceil(i / 2) * (i % 2 ? -1 : 1) * s,
      z: start.z,
    }));
    const clear =
      spots.find((p) =>
        [0, 0.3, 0.6, 0.9].every((d) =>
          free({ x: p.x * (1 - d / p.z), z: p.z - d }),
        ),
      ) ?? spots.find(free);
    if (clear) start = clear;
  }
  return {
    pace: 1,
    s,
    edge,
    east,
    west,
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
