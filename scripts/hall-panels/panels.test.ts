import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { panelNames, panels } from "@/app/gd/halls/_three/panels.generated";
import { panelSources, panelTexture } from "./panels";

const sources = panelSources();

it("ships exactly the hall panel files and their layout ratios", () => {
  expect(Object.keys(panels).sort()).toEqual([...sources.keys()].sort());
  expect(readdirSync("public/hall-panels").sort()).toEqual(
    [...sources.keys()].map((name) => `${name}.webp`).sort(),
  );
  for (const [name, { ratio, id }] of sources) {
    expect(panelNames.get(id)).toBe(name);
    expect(panels[name], name).toBe(ratio);
  }
});

it.each([...sources])(
  "keeps %s up to date with the hall artwork",
  async (name, { svg }) => {
    const texture = await panelTexture(svg);
    expect(
      readFileSync(`public/hall-panels/${name}.webp`).equals(texture),
      "Regenerate with node --import tsx scripts/hall-panels/build.mts",
    ).toBe(true);
  },
);
