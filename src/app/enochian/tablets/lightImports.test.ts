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
 * a value, static or (unless `dynamic` is false) dynamic, the lazy 3D
 * view's too; types aside.
 */
function walk(entry: string | string[], dynamic = true) {
  const seen = new Map<string, string>();
  const next = [entry].flat();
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
      ...(dynamic
        ? [
            ...source.matchAll(
              /\bimport\(\s*(?:\/\*[^*]*\*\/\s*)?"([^"]+)"\s*\)/g,
            ),
          ].map(([, specifier]) => specifier)
        : []),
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

/**
 * The statements in `modules` that import a value from `specifier`,
 * statically, for its effects alone or dynamically, each as "file:
 * statement"; `import type` aside, and those whose names are all in
 * `allowed`. The app's own modules only: what a package imports inside
 * itself is the build check's to find (`checkThreeBuild`'s rules).
 */
function valueImports(
  modules: Map<string, string>,
  specifier: string,
  allowed: readonly string[] = [],
) {
  const quoted = specifier.replaceAll("/", "\\/");
  const statement = new RegExp(
    `^(?:import|export)\\s+(type\\s+)?([^;]*?)\\bfrom\\s+"${quoted}";|^import\\s+"${quoted}";|\\bimport\\(\\s*(?:\\/\\*[^*]*\\*\\/\\s*)?"${quoted}"\\s*\\)`,
    "gms",
  );
  return [...modules].flatMap(([file, source]) =>
    [...source.matchAll(statement)]
      .filter(([, type, names]) => {
        if (type) return false;
        const named = /^\{([^}]*)\}\s*$/.exec(names?.trim() ?? "");
        return !(
          named &&
          named[1]
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean)
            .every((name) => allowed.includes(name))
        );
      })
      .map(([found]) => `${path.relative(SRC, file)}: ${found}`),
  );
}

/** The pyramids' rules and the side symbols' code (plan 108). */
const RULES = "magick-data/enochian/tabletPyramids";
const MARKS = "magick-components/enochian/pyramidMarks";

describe("the pyramids' sides worked out ahead (plan 108, invariants 2 and 3)", () => {
  it("keep the rules and the side symbols off the pyramids page's first load", () => {
    // Its client modules, walked by static imports from each "use client"
    // module the route reaches: the tap's words load the rules on purpose,
    // and the 3D view is checked below.
    const clients = [...walk(PAGE)]
      .filter(([, source]) => /^\s*["']use client["'];/.test(source))
      .map(([file]) => file);
    const modules = walk(clients, false);
    for (const file of [
      "app/enochian/tablets/PyramidsView.tsx",
      "app/enochian/tablets/PyramidKey.tsx",
      "app/enochian/tablets/urlState.ts",
    ])
      expect(modules.has(path.join(SRC, file)), file).toBe(true);
    expect(
      modules.has(path.join(SRC, "app/enochian/tablets/squareLine.ts")),
    ).toBe(false);
    expect([
      ...valueImports(modules, RULES),
      ...valueImports(modules, MARKS),
    ]).toEqual([]);
  });

  it("keep them out of the 3D view, but for the symbols' turns", () => {
    const modules = walk(
      path.join(SRC, "app/enochian/tablets/three/Tablet3D.tsx"),
    );
    for (const file of [
      "app/enochian/tablets/three/model.ts",
      "app/enochian/tablets/pyramidSidesData.ts",
      "app/enochian/tablets/three/pyramidGeometry.ts",
    ])
      expect(modules.has(path.join(SRC, file)), file).toBe(true);
    expect(
      modules.has(path.join(SRC, "app/enochian/tablets/pyramidSides.ts")),
    ).toBe(false);
    // Webpack takes the turns from their own small module.
    expect([
      ...valueImports(modules, RULES),
      ...valueImports(modules, MARKS, ["PYRAMID_SYMBOL_TURNS"]),
    ]).toEqual([]);
  });

  it("would find either one imported", () => {
    const modules = new Map([
      [
        path.join(SRC, "x.ts"),
        `import { tabletPyramids } from "${RULES}";\nimport type { SideSymbol } from "${MARKS}";\nimport {\n  PYRAMID_SYMBOL_TURNS,\n  sideSymbol,\n} from "${MARKS}";\nconst later = () => import("${RULES}");\nimport "${RULES}";\n`,
      ],
    ]);
    expect(valueImports(modules, RULES)).toHaveLength(3);
    expect(valueImports(modules, MARKS, ["PYRAMID_SYMBOL_TURNS"])).toEqual([
      `x.ts: import {\n  PYRAMID_SYMBOL_TURNS,\n  sideSymbol,\n} from "${MARKS}";`,
    ]);
  });
});

describe("the tool's first load (plan 112, decision 8)", () => {
  const TOOL = path.join(SRC, "app/(public)/enochian/tablets/page.tsx");
  /** The dictionary's entry, its engine and the popup's view. */
  const ENTRY = [
    "app/enochian/dictionary/Entry.tsx",
    "app/enochian/dictionary/Pronunciation.tsx",
    "app/enochian/dictionary/EntrySheet.tsx",
    "app/enochian/dictionary/EntryPopupView.tsx",
    "app/enochian/pronunciation/pronounce.ts",
    "app/enochian/pronunciation/rules.ts",
  ].map((file) => path.join(SRC, file));

  it("reaches the entry only through the popup's dynamic import", () => {
    // The client modules the route reaches by static imports, and theirs.
    const clients = [...walk(TOOL, false)]
      .filter(([, source]) => /^\s*["']use client["'];/.test(source))
      .map(([file]) => file);
    const first = walk(clients, false);
    for (const file of [
      "app/enochian/tablets/NamesPanel.tsx",
      "app/enochian/dictionary/EntryPopup.tsx",
      "app/enochian/dictionary/entryHref.ts",
      "app/enochian/dictionary/entries.ts",
    ])
      expect(first.has(path.join(SRC, file)), file).toBe(true);
    expect(ENTRY.filter((file) => first.has(file))).toEqual([]);
    // The dictionary's data stays on the server: the entries are fetched.
    expect(valueImports(first, "magick-data/enochian/dictionary")).toEqual([]);
    const lazy = walk(clients);
    expect(ENTRY.filter((file) => !lazy.has(file))).toEqual([]);
  });
});
