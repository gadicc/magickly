import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const here = path.resolve("src/app/enochian/tablets");

/** The pyramids page's own code and the 3D view's, tests aside. */
const files = [
  "PyramidKey.tsx",
  "PyramidsView.tsx",
  ...readdirSync(path.join(here, "three"))
    .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
    .map((name) => `three/${name}`),
];

describe("the pyramids page's first load (plan 107, design 10)", () => {
  it("takes no values from enochian/Tablet, the drawing, only its types", () => {
    expect(files).toContain("three/model.ts");
    for (const file of files) {
      const source = readFileSync(path.join(here, file), "utf8");
      const from = [
        ...source.matchAll(
          /^(?:import|export)\s+(type\s+)?[^;]*?from\s+"magick-components\/enochian\/Tablet";/gms,
        ),
      ];
      expect(
        from.filter(([, type]) => !type).map(([statement]) => statement),
        file,
      ).toEqual([]);
      expect(source, file).not.toMatch(
        /import\(\s*"magick-components\/enochian\/Tablet"\s*\)/,
      );
    }
  });
});
