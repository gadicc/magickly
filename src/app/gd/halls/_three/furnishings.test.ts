import { expect, it } from "vitest";
import { footprints, furnishing } from "./furnishings";

it("keeps each indexed mesh within its walking footprint, standing on its support", () => {
  let triangles = 0;
  for (const [kind, [width, depth]] of Object.entries(footprints)) {
    const g = furnishing(kind);
    expect(g.name).toBe(kind);
    const { position, normal, color } = g.attributes;
    const index = g.index!;
    expect(index.count % 3).toBe(0);
    expect(index.array.every((i) => i < position.count)).toBe(true);
    expect(color.count).toBe(position.count);
    expect(color.array.every(Number.isFinite)).toBe(true);
    expect(normal.count).toBe(position.count);
    let worst = 0;
    for (let i = 0; i < normal.count; i++) {
      const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
      worst = Math.max(worst, Math.abs(length - 1));
    }
    expect(worst).toBeLessThan(1e-5);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(min.y).toBeLessThan(0.001);
    expect(Math.max(-min.x, max.x)).toBeLessThanOrEqual(width / 2 + 1e-6);
    expect(Math.max(-min.z, max.z)).toBeLessThanOrEqual(depth / 2 + 1e-6);
    triangles += index.count / 3;
    g.dispose();
  }
  expect(triangles).toBeLessThan(20000);
});

it("sets twelve loaves around the table and seven lights around a central flame", () => {
  function places(kind: string, count: number) {
    const g = furnishing(kind);
    const p = g.attributes.position;
    g.computeBoundingBox();
    const top = g.boundingBox!.max.y;
    const sectors = new Set<number>();
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < top - 0.001) continue;
      const x = p.getX(i),
        z = p.getZ(i);
      const sector = Math.round((count * Math.atan2(x, -z)) / (2 * Math.PI));
      sectors.add(Math.hypot(x, z) < 0.01 ? -1 : (sector + count) % count);
    }
    g.dispose();
    return [...sectors].sort((a, b) => a - b);
  }
  expect(places("shewbread", 12)).toEqual([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
  ]);
  expect(places("candlestick", 7)).toEqual([-1, 0, 1, 2, 3, 4, 5, 6]);
});
