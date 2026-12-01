import type { StaticImageData } from "next/image";
import { DARK_SELECTOR } from "@/colorScheme";

/**
 * Pre-rendered tile images (`Tiles`' `images`): a drawing made ahead of
 * time in each colour scheme it follows, at three widths and two densities,
 * shown as the tile's CSS background so that a reader downloads only the
 * one image their scheme, tile width and screen want.
 * `scripts/enochian-tiles/render.mts` makes the `/enochian` hub's.
 */

/** A tile's height, as `Tiles` lays it out. */
export const TILE_HEIGHT = 180;

/** The height of the title bar over a tile's bottom (MUI's `ImageListItemBar`). */
export const TILE_TITLE_BAR = 48;

/**
 * The widths each image is drawn at, and the tile width each serves from.
 * A tile is from 160 to 300 px wide (`Tiles`' grid, from a 320 px phone
 * up: 187.5 px on a 375 px phone, 200 to 214 px on a desktop, 256 px on a
 * 768 px tablet), so one width would crop or blur too much somewhere. Each
 * image is cropped to its tile from the middle, at most 14 px a side, and
 * stretched, where a tile is wider than its image, by at most an eighth;
 * the height that stretch adds is cropped from the bottom, under the
 * tile's title bar (`TILE_TITLE_BAR`).
 */
export const TILE_IMAGE_WIDTHS = {
  narrow: { width: 188, from: 0 },
  medium: { width: 216, from: 196 },
  wide: { width: 272, from: 244 },
} as const;

export type TileImageWidth = keyof typeof TILE_IMAGE_WIDTHS;

/** One drawing at 1x and 2x. */
export interface TileImageDensities {
  x1: StaticImageData;
  x2: StaticImageData;
}

/** One scheme's drawing at each width. */
export type TileImageSizes = Readonly<
  Record<TileImageWidth, TileImageDensities>
>;

/** A tile's images: `light`, and `dark` when the drawing follows the scheme. */
export interface TileImages {
  light: TileImageSizes;
  dark?: TileImageSizes;
}

const imageSet = ({ x1, x2 }: TileImageDensities) =>
  `image-set(url("${x1.src}") 1x, url("${x2.src}") 2x)`;

/**
 * The `sx` that shows a tile's images as its background: the scheme's
 * drawing (the theme's `dark` class, not the media query, so a reader's
 * own choice in the drawer counts), at the width for the tile's own width
 * (a container query on `Tiles`' tile) and the screen's density. Only the
 * rule that applies fetches its image.
 */
export function tileImageSx({ light, dark }: TileImages) {
  const at = (width: TileImageWidth) => ({
    backgroundImage: imageSet(light[width]),
    ...(dark && {
      [DARK_SELECTOR]: { backgroundImage: imageSet(dark[width]) },
    }),
  });
  return {
    backgroundSize: "cover",
    // A tile wider than its image scales it up: the extra height goes off
    // the bottom, under the title bar, and never off the drawing's top.
    backgroundPosition: "center top",
    backgroundRepeat: "no-repeat",
    ...at("narrow"),
    // Later rules win: each wider image from its own width on.
    [`@container (min-width: ${TILE_IMAGE_WIDTHS.medium.from}px)`]:
      at("medium"),
    [`@container (min-width: ${TILE_IMAGE_WIDTHS.wide.from}px)`]: at("wide"),
  };
}
