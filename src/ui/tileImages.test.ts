import type { StaticImageData } from "next/image";
import { describe, expect, it } from "vitest";
import { DARK_SELECTOR } from "@/colorScheme";
import {
  TILE_IMAGE_WIDTHS,
  type TileImageSizes,
  type TileImageWidth,
  tileImageSx,
} from "./tileImages";

const image = (src: string) =>
  ({ src, width: 1, height: 1 }) as StaticImageData;

const sizes = (scheme: string): TileImageSizes => ({
  narrow: { x1: image(`/${scheme}-n1`), x2: image(`/${scheme}-n2`) },
  medium: { x1: image(`/${scheme}-m1`), x2: image(`/${scheme}-m2`) },
  wide: { x1: image(`/${scheme}-w1`), x2: image(`/${scheme}-w2`) },
});

const set = (scheme: string, w: string) =>
  `image-set(url("/${scheme}-${w}1") 1x, url("/${scheme}-${w}2") 2x)`;

describe("tileImageSx", () => {
  it("shows the scheme's image at the tile's width and the screen's density", () => {
    const sx = tileImageSx({ light: sizes("light"), dark: sizes("dark") });
    expect(sx).toMatchObject({
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundImage: set("light", "n"),
      [DARK_SELECTOR]: { backgroundImage: set("dark", "n") },
      "@container (min-width: 196px)": {
        backgroundImage: set("light", "m"),
        [DARK_SELECTOR]: { backgroundImage: set("dark", "m") },
      },
      "@container (min-width: 244px)": {
        backgroundImage: set("light", "w"),
        [DARK_SELECTOR]: { backgroundImage: set("dark", "w") },
      },
    });
    // Wider images come later, so their rules win from their width on.
    expect(Object.keys(sx).filter((key) => key.startsWith("@"))).toEqual([
      "@container (min-width: 196px)",
      "@container (min-width: 244px)",
    ]);
  });

  it("keeps one image in both schemes when there is no dark one", () => {
    const sx = tileImageSx({ light: sizes("light") });
    expect(sx).not.toHaveProperty([DARK_SELECTOR]);
    expect(sx["@container (min-width: 244px)"]).toEqual({
      backgroundImage: set("light", "w"),
    });
  });

  it("crops at most 14 px a side and stretches by at most an eighth", () => {
    // Tiles' grid makes tiles from 160 px (a 320 px phone) to under 300.
    const [MIN, MAX] = [160, 300];
    const widths = Object.entries(TILE_IMAGE_WIDTHS) as [
      TileImageWidth,
      (typeof TILE_IMAGE_WIDTHS)[TileImageWidth],
    ][];
    widths.forEach(([, { width, from }], i) => {
      const lowest = Math.max(from, MIN);
      const highest = (widths[i + 1]?.[1].from ?? MAX + 1) - 1;
      expect((width - lowest) / 2).toBeLessThanOrEqual(14);
      expect(highest / width).toBeLessThanOrEqual(1.125);
    });
  });
});
