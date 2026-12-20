import { HALL_PRESETS, hallPreset } from "magick-components/gd/hall/presets";
import { expect, it } from "vitest";
import { scenePlan } from "../scenePlan";
import { type Room, room, scales } from "./room";

// Search a 10 cm grid (finer than the narrowest solid plus the visitor).
function reachesAltar(h: Room, white = false) {
  const target = h.parts.find(
    (p) => p.type === "altar" && (p.kind === "white") === white,
  )!;
  const queue = [[0, 0]],
    seen = new Set<number>();
  for (const [i, j] of queue) {
    const p = { x: h.start.x + i / 10, z: h.start.z + j / 10 };
    if (Math.hypot(p.x - target.x, p.z - target.z) < 0.75) return true;
    for (const [a, b] of [
      [i + 1, j],
      [i - 1, j],
      [i, j + 1],
      [i, j - 1],
    ]) {
      const key = a * 1000 + b;
      if (seen.has(key)) continue;
      seen.add(key);
      if (h.free({ x: h.start.x + a / 10, z: h.start.z + b / 10 }))
        queue.push([a, b]);
    }
  }
  return false;
}

it.each(HALL_PRESETS)(
  "can walk from the west to the altar in $id at all three scales",
  ({ hall }) => {
    const plan = scenePlan(hall)!;
    for (const s of scales) {
      const h = room(plan, s);
      expect(h.parts).toHaveLength(plan.parts.length);
      expect(h.walkable, String(s)).toBe(true);
      expect(reachesAltar(h), String(s)).toBe(true);
      if (h.parts.some((b) => b.type === "altar" && b.kind === "white"))
        expect(reachesAltar(h, true)).toBe(true);
      if (!h.door) {
        expect(h.west).toBe(h.edge);
        expect(h.free({ x: 0, z: h.edge })).toBe(false);
        expect(h.free({ x: 0, z: h.edge + 0.35 })).toBe(false);
      }
      for (const [i, b] of h.solids.entries()) {
        expect(h.free(b)).toBe(false);
        for (const other of h.solids.slice(i + 1)) {
          const overlap = Math.min(
            (b.w + other.w) / 2 - Math.abs(b.x - other.x),
            (b.d + other.d) / 2 - Math.abs(b.z - other.z),
          );
          expect(
            overlap,
            [b.kind || b.type, other.kind || other.type, s].join(" "),
          ).toBeLessThanOrEqual(0.00001);
        }
      }
    }
  },
);

it("uses the editor's anchors, mounted objects and variants for both parts of Zelator", () => {
  const hall = structuredClone(hallPreset("zelator2")!.hall);
  const floor = hall.children!.find((c) => c.type === "floor")!;
  const table = floor.children!.find((c) => c.type === "shewbread")!;
  table.x = 4;
  const { parts } = room(scenePlan(hall)!, 0.5);
  expect(parts.find((p) => p.type === "shewbread")).toMatchObject({
    x: -2,
    art: "shewbread",
  });
  expect(parts.find((p) => p.type === "candlestick")!.x).toBe(1.5);
  expect(parts.find((p) => p.type === "tablet")).toMatchObject({
    art: "tablet-earth",
    mount: "stand",
    yaw: Math.PI / 2,
  });
  expect(parts.filter((p) => p.kind === "lantern").map((p) => p.mount)).toEqual(
    ["plinth", "top"],
  );
  expect(parts.filter((p) => p.mount === "wall").map((p) => p.kind)).toEqual([
    "shin",
    "tau",
    "qoph",
  ]);
  expect(
    room(scenePlan(hallPreset("zelator1")!.hall)!, 0.5).parts.find(
      (p) => p.kind === "lightning",
    )?.art,
  ).toBe("lightning-yellow");
  const tablet = floor.children!.find((c) => c.type === "tablet")!;
  tablet.version = "dee";
  expect(room(scenePlan(hall)!, 0.5).supported).toBe(false);
  floor.children = [...floor.children!, { type: "door", x: 4, width: 2 }];
  expect(scenePlan(hall)).toBeNull();
});

it("distinguishes the Portal’s white altar, five lamens and path letters", () => {
  const h = room(scenePlan(hallPreset("portal1")!.hall)!, 0.5);
  expect(
    h.parts
      .filter((p) => p.type === "officer")
      .map((p) => p.art)
      .sort(),
  ).toEqual([
    "portal-chiefAdept",
    "portal-hegemon",
    "portal-hiereus",
    "portal-secondAdept",
    "portal-thirdAdept",
  ]);
  expect(h.parts.filter((p) => p.mount === "flat")).toHaveLength(5);
  expect(h.parts.find((p) => p.kind === "whiteLamp")).toBeDefined();
  expect(
    h.parts.find((p) => p.type === "altar" && p.kind === "white"),
  ).toMatchObject({ w: 0.25, y: 0.15 });
  expect(h.parts.find((p) => p.kind === "cross")?.art).toBe(
    "cross-fourTriangles",
  );
});

it("keeps a centred item on its moved dais altar", () => {
  const plan = scenePlan({
    type: "gdHall",
    dais: 5,
    children: [
      {
        type: "dais",
        children: [
          {
            type: "altar",
            x: 6,
            y: -1,
            children: [{ type: "item", kind: "cup" }],
          },
        ],
      },
    ],
  })!;
  const [altar, cup] = room(plan, 0.5).parts;
  expect(cup).toMatchObject({ x: altar.x, z: altar.z, mount: "top" });
});

it("keeps the flash legible on the plan and hangs it on a moved altar only by explicit placement", () => {
  const hall = structuredClone(hallPreset("theoricus2")!.hall);
  const altar = hall
    .children!.find((n) => n.type === "floor")!
    .children!.find((n) => n.type === "altar")!;
  const flash = altar.children!.find(
    (n) => n.type === "item" && n.kind === "lightning",
  );
  if (flash?.type !== "item" || flash.kind !== "lightning")
    throw Error("Missing sword");
  const printed = () =>
    scenePlan(hall)!.parts.find((n) => n.kind === "lightning")!;
  expect(printed().x).toBe(8);
  expect(printed().y).toBeCloseTo(9.54);
  altar.x = 9;
  altar.y = 7;
  expect(printed().y).toBeCloseTo(8.54);
  for (const s of scales) {
    const visit = room(scenePlan(hall)!, s);
    const board = visit.parts.find((n) => n.kind === "lightning")!;
    expect(board).toMatchObject({
      mount: "front",
      art: "lightning",
      x: s,
      y: 0.5,
      yaw: 0,
    });
    expect(board.z).toBeCloseTo(-s + 0.25);
    expect(visit.solids).not.toContain(board);
  }
  delete flash.mount;
  expect(
    room(scenePlan(hall)!, 0.5).parts.find((n) => n.kind === "lightning")
      ?.mount,
  ).toBe("top");
});
