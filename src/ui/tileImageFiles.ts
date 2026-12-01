/**
 * How pre-rendered tile images (`tileImages.ts`) are named, apart from the
 * rest of that module so that `next.config.ts` can import it: a drawing's
 * name, its scheme, its width and its density, as
 * `oration-dark-wide@2x.webp`.
 */

/** A tile image's file name. */
export const tileImageFile = (
  name: string,
  scheme: "light" | "dark",
  width: "narrow" | "medium" | "wide",
  density: 1 | 2,
) => `${name}-${scheme}-${width}@${density}x.webp`;

/**
 * A tile image as a webpack asset, for Serwist's `exclude`: the service
 * worker does not precache them. A reader's browser needs one image a
 * tile, of six widths and densities in up to two schemes, and Serwist's
 * default runtime cache keeps the ones a reader has seen. next-image-loader
 * names a client build's asset `/static/media/[name].[hash:8].[ext]`, with
 * the leading slash, which a production build's `public/sw.js` confirms.
 */
export const TILE_IMAGE_ASSET =
  /^\/?static\/media\/[a-z]+-(light|dark)-(narrow|medium|wide)@[12]x\.[\w-]+\.webp$/;
