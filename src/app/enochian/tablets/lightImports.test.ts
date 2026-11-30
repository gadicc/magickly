import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve("src");
const PAGE = path.join(SRC, "app/(public)/enochian/tablets/pyramids/page.tsx");

/** A module's file, from a relative or `@/` specifier; null for a package. */
function resolve(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  for (const file of [
    base,
    ...[".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => base + end),
  ])
    if (/\.tsx?$/.test(file) && existsSync(file)) return file;
  return null;
}

/**
 * The page's own modules, walked from its route through every import of
 * a value, static or dynamic (the lazy 3D view's too); types aside.
 */
function walk(entry: string) {
  const seen = new Map<string, string>();
  const next = [entry];
  while (next.length) {
    const file = next.pop() as string;
    if (seen.has(file)) continue;
    const source = readFileSync(file, "utf8");
    seen.set(file, source);
    const specifiers = [
      ...[
        ...source.matchAll(
          /^(?:import|export)\s+(type\s+)?(?:[^;]*?\bfrom\s+)?"([^"]+)";/gms,
        ),
      ]
        .filter(([, type]) => !type)
        .map(([, , specifier]) => specifier),
      ...[
        ...source.matchAll(/\bimport\(\s*(?:\/\*[^*]*\*\/\s*)?"([^"]+)"\s*\)/g),
      ].map(([, specifier]) => specifier),
    ];
    for (const specifier of specifiers) {
      const found = resolve(file, specifier);
      if (found) next.push(found);
    }
  }
  return seen;
}

describe("the pyramids page's first load (plan 107, design 10)", () => {
  it("takes no values from enochian/Tablet, the drawing, only its types", () => {
    const modules = walk(PAGE);
    // The walk reaches the view, the key and the lazy 3D view.
    for (const file of [
      "app/enochian/tablets/PyramidsView.tsx",
      "app/enochian/tablets/PyramidKey.tsx",
      "app/enochian/tablets/three/Tablet3D.tsx",
      "app/enochian/tablets/three/model.ts",
    ])
      expect(modules.has(path.join(SRC, file)), file).toBe(true);
    const offending = [...modules].flatMap(([file, source]) =>
      [
        ...source.matchAll(
          /^(?:import|export)\s+(type\s+)?[^;]*?\bfrom\s+"magick-components\/enochian\/Tablet";|\bimport\(\s*"magick-components\/enochian\/Tablet"\s*\)/gms,
        ),
      ]
        .filter(([, type]) => !type)
        .map(([statement]) => `${path.relative(SRC, file)}: ${statement}`),
    );
    expect(offending).toEqual([]);
  });
});
