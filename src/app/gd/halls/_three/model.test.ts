// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { hallPreset } from "magick-components/gd/hall/presets";
import { Lamen } from "magick-components/gd/Lamen";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type Mesh, Texture, TextureLoader } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { scenePlan } from "../scenePlan";
import { dress } from "./dress";
import { furnish } from "./model";
import { room } from "./room";

const hall = room(scenePlan(hallPreset("neophyte")!.hall)!, 0.5);
afterEach(() => {
  vi.restoreAllMocks();
});

it("ships the same lamen that the diagram uses at each station", () => {
  for (const { type, kind } of hall.parts) {
    if (type !== "officer") continue;
    expect(dress.has(kind), kind).toBe(true);
    const art = readFileSync("public/hall-art/" + kind + ".svg", "utf8");
    expect(art.trim(), kind).toBe(
      renderToStaticMarkup(
        createElement(Lamen, { officer: kind, width: 256, height: 256 }),
      ),
    );
  }
});
it("draws ready textures once and ignores late arrivals after changing scale", () => {
  const gradient = () => ({ addColorStop: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    fillRect() {},
    strokeRect() {},
    translate() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    stroke() {},
    fill() {},
  } as unknown as CanvasRenderingContext2D);
  const loads = new Map<string, () => void>();
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation((url, ready) => {
    const map = new Texture(new Image());
    loads.set(url, () => ready?.(map));
    return map;
  });
  const invalidate = vi.fn();
  const model = furnish(hall, invalidate);
  const badge = model.root.getObjectByName("hegemon") as Mesh;
  expect(badge.visible).toBe(false);
  expect(model.root.getObjectByName("black")?.visible).toBe(true);
  loads.get("/hall-art/hegemon.svg")!();
  expect(badge.visible).toBe(true);
  expect(invalidate).toHaveBeenCalledTimes(1);
  model.dispose();
  loads.get("/hall-art/white.svg")!();
  expect(invalidate).toHaveBeenCalledTimes(1);
});
