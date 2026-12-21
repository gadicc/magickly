import { Box3, Triangle, Vector3 } from "three";
import { expect, it } from "vitest";
import { cavern } from "./earth";

it("keeps the six-metre platform and the ascent clear in a single opaque mesh", () => {
  const scene = cavern();
  try {
    const { geometry, material } = scene.plane;
    expect(material.transparent).toBe(false);
    const area = new Box3(new Vector3(-3, 0, -3), new Vector3(3, 8, 3));
    const triangle = new Triangle();
    const position = geometry.getAttribute("position");
    expect(position.count).toBeGreaterThan(0);
    expect(position.array.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < position.count; i += 3) {
      triangle.a.fromBufferAttribute(position, i);
      triangle.b.fromBufferAttribute(position, i + 1);
      triangle.c.fromBufferAttribute(position, i + 2);
      if (area.intersectsTriangle(triangle))
        throw new Error(
          `Cavern triangle ${i / 3} crosses the visitor platform`,
        );
    }
  } finally {
    scene.dispose();
  }
});
