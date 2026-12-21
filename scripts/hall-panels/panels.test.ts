import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  panelNames,
  panels,
  relief,
} from "@/app/gd/halls/_three/panels.generated";
import { fieldAssets } from "./fields";
import {
  panelSources,
  panelTexture,
  reliefTemplate,
  tabletVariants,
} from "./panels";

const sources = panelSources();
const variants = tabletVariants();

it("ships exactly the hall panel files and their layout ratios", () => {
  expect(Object.keys(panels).sort()).toEqual([...sources.keys()].sort());
  expect(readdirSync("public/hall-panels").sort()).toEqual(
    [...sources.keys(), ...variants.keys()]
      .map((name) => `${name}.webp`)
      .sort(),
  );
  for (const [name, { ratio, id }] of sources) {
    expect(panelNames.get(id)).toBe(name);
    expect(panels[name], name).toBe(ratio);
  }
});

it("fits the fixed canvas of each illustration to its physical panel", () => {
  expect(panels.shewbread).toBe(1);
  expect(panels["board-gardenOfEden"]).toBe(2 / 3);
  expect(panels["board-theFall"]).toBe(2 / 3);
});

it("retains the twelve permutations, tribal names, letters and four pairs of kerub labels", () => {
  const svg = sources.get("shewbread")!.svg;
  const labels = [...svg.matchAll(/<textPath [^>]*>([^<]+)<\/textPath>/g)].map(
    (m) => m[1],
  );
  expect(labels).toHaveLength(3 * 12 + 2 * 4);
  expect(labels.filter((label) => label.includes("ּ"))).toHaveLength(12);
  expect(svg).toContain("רפאל");
  // All strokes and fills must remain legible on the dark ground.
  const paints = [...svg.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map(
    (m) => m[1],
  );
  expect(new Set(paints)).toEqual(new Set(["#f7dc9d", "#1c2735", "none"]));
  for (const symbol of ["👨", "🦁", "🦅", "🐂"]) expect(svg).toContain(symbol);
});

it.each([
  ...sources,
  ...Array.from(variants, ([name, svg]) => [name, { svg }] as const),
])("keeps %s up to date with the hall artwork", async (name, { svg }) => {
  const texture = await panelTexture(name, svg);
  expect(
    readFileSync(`public/hall-panels/${name}.webp`).equals(texture),
    "Regenerate with node --import tsx scripts/hall-panels/build.mts",
  ).toBe(true);
});

it("uses the dedicated viewer's truncated pyramids on the hall boards", () => {
  expect(relief).toEqual(reliefTemplate());
});

it("keeps every walkable face and both scripts aligned with the dedicated viewer", async () => {
  const assets = await fieldAssets();
  expect(
    new Set(Array.from(assets.keys(), (key) => key.toLowerCase())).size,
  ).toBe(assets.size);
  for (const [name, data] of assets) {
    expect(
      readFileSync("public/hall-art/fields/" + name).equals(data),
      name,
    ).toBe(true);
    if (name.endsWith(".json"))
      expect(JSON.parse(data.toString()).indices.length).toBe(
        name.includes("union") ? 100 : 780,
      );
  }
});
