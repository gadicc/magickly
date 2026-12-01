import { readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { TILE_IMAGE_ASSET, tileImageFile } from "@/ui/tileImageFiles";
import {
  TILE_HEIGHT,
  TILE_IMAGE_WIDTHS,
  type TileImageWidth,
} from "@/ui/tileImages";
import { TILE_ARTWORK } from "./art";
import { TILE_IMAGES } from "./images";

const IMG = join(import.meta.dirname, "img");

/** Every file `scripts/enochian-tiles/render.mts` writes for the drawings. */
const expected = TILE_ARTWORK.flatMap(({ name, schemes }) =>
  schemes.flatMap((scheme) =>
    (Object.keys(TILE_IMAGE_WIDTHS) as TileImageWidth[]).flatMap((width) =>
      ([1, 2] as const).map((density) =>
        tileImageFile(name, scheme, width, density),
      ),
    ),
  ),
);

describe("the /enochian tiles' images", () => {
  it("are every drawing, in its schemes, and nothing else", () => {
    // A drawing added, renamed or given a scheme needs `pnpm enochian:tiles`.
    expect(readdirSync(IMG).sort()).toEqual([...expected].sort());
    expect(Object.keys(TILE_IMAGES)).toEqual(
      TILE_ARTWORK.map(({ name }) => name),
    );
    for (const { name, schemes } of TILE_ARTWORK)
      expect(
        "dark" in TILE_IMAGES[name as keyof typeof TILE_IMAGES],
        name,
      ).toBe(schemes.includes("dark"));
  });

  it("are drawn at the tile's height and their width, at 1x and 2x", async () => {
    for (const file of expected) {
      const [, width, density] = /-(\w+)@(\d)x\.webp$/.exec(file) ?? [];
      const {
        format,
        width: w,
        height: h,
      } = await sharp(join(IMG, file)).metadata();
      expect({ file, format, w, h }).toEqual({
        file,
        format: "webp",
        w:
          TILE_IMAGE_WIDTHS[width as keyof typeof TILE_IMAGE_WIDTHS].width *
          Number(density),
        h: TILE_HEIGHT * Number(density),
      });
    }
  });

  it("stay out of the service worker's precache, as webpack names them", () => {
    // next-image-loader's `/static/media/[name].[hash:8].[ext]`.
    for (const file of expected)
      expect(
        TILE_IMAGE_ASSET.test(
          `/static/media/${file.replace(/\.webp$/, ".1a2b3c4d.webp")}`,
        ),
        file,
      ).toBe(true);
  });
});
