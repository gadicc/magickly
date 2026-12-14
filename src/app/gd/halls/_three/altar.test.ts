import { hallPreset } from "magick-components/gd/hall/presets";
import { expect, it } from "vitest";
import { scenePlan } from "../scenePlan";
import { altarArt } from "./altar";
import { room } from "./room";

it("fits the altar pieces to their plan footprints with the flame on the wick", () => {
  const { parts } = room(scenePlan(hallPreset("neophyte")!.hall)!, 0.5);
  let triangles = 0;
  for (const kind of ["salt", "bread", "rose", "lamp", "cup", "flame"]) {
    const item = parts.find(
      (p) => p.type === "item" && p.kind === (kind === "flame" ? "lamp" : kind),
    )!;
    const g = altarArt(kind);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(min.y).toBeGreaterThanOrEqual(0);
    expect(min.y).toBeLessThan(0.002);
    expect(Math.max(-min.x, max.x)).toBeLessThanOrEqual(item.w / 2);
    expect(Math.max(-min.z, max.z)).toBeLessThanOrEqual(item.d / 2);
    if (kind === "rose") {
      // A red bloom at the left, with the far end of its stem resting on the altar.
      expect(min.x).toBeLessThan(-0.095);
      expect(max.x).toBeGreaterThan(0.11);
      const { position, color } = g.attributes;
      let bloomRight = -Infinity,
        bloomBase = Infinity,
        stemBase = Infinity;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i),
          y = position.getY(i);
        if (color.getX(i) > color.getY(i)) {
          bloomRight = Math.max(bloomRight, x);
          bloomBase = Math.min(bloomBase, y);
        }
        if (x > 0.11) stemBase = Math.min(stemBase, y);
      }
      expect(bloomRight).toBeLessThan(0);
      expect(bloomBase).toBeLessThan(0.001);
      expect(stemBase).toBeLessThan(0.001);
    }
    if (kind === "lamp") expect(max.y).toBeCloseTo(0.11, 2);
    expect(g.index!.array.every((n) => n < g.attributes.position.count)).toBe(
      true,
    );
    expect(g.attributes.normal.array.every(Number.isFinite)).toBe(true);
    expect(g.hasAttribute("color")).toBe(kind !== "flame");
    triangles += g.index!.count / 3;
    g.dispose();
  }
  expect(triangles).toBeLessThan(20000);
});
