import { Box, ImageListItemBar } from "@mui/material";
import Image from "next/image";
import Link from "./Link";
import { TILE_HEIGHT, tileImageSx } from "./tileImages";

/**
 * Linked tiles, each previewing its destination with `img` or `Component`.
 * Mark a tile `plate` when its image is dark artwork on a transparent
 * background, so the dark scheme puts it on a light card.
 * Mark a tile `informative` when its preview shows information rather than
 * decoration and has no links of its own, so screen readers read it.
 * Give a tile `images` (`tileImages.ts`) for a drawing made ahead of time
 * in each colour scheme, width and density: it is the preview's
 * background, decorative beside the title, and only the image the reader's
 * scheme, tile width and screen want is downloaded.
 *
 * Tiles fill the width they are given, so a page can put them in any
 * container without telling them how wide to be.
 */
function Tiles({ tiles }) {
  return (
    <Box
      sx={{
        display: "grid",
        // As many tiles as fit, at least two, each at most 200px before the
        // row grows another column.
        gridTemplateColumns: "repeat(auto-fill, minmax(min(45%, 200px), 1fr))",
      }}
    >
      {tiles.map((tile) => (
        <Box
          key={tile.to}
          sx={{
            height: TILE_HEIGHT,
            position: "relative",
            overflow: "hidden",
            // The images' width follows the tile's own.
            ...(tile.images && { containerType: "inline-size" }),
          }}
        >
          {/*
            A preview can draw its own links (GradeTree does), and links
            can't nest, so the tile's link sits beside the preview and covers
            it. The link comes first so screen readers reach the title before
            an informative preview.
          */}
          <Link
            href={tile.to}
            underline="none"
            sx={{
              position: "absolute",
              inset: 0,
              // The preview comes later and may make its own layer.
              zIndex: 1,
              // The tile clips overflow, so draw the focus ring inside it.
              "&:focus-visible": { outlineOffset: "-3px" },
            }}
          >
            <ImageListItemBar
              sx={{ background: "rgba(0, 0, 0, 0.6)" }}
              title={tile.title}
            />
          </Link>
          {/*
            `inert` keeps a decorative preview, and any links in it, out of
            the tab order and the accessibility tree. Text previews keep the
            link colour they had when they sat inside the link.
          */}
          <Box
            inert={!tile.informative}
            sx={{
              width: "100%",
              height: "100%",
              overflow: "hidden",
              color: "primary.main",
              // A `plate` tile's artwork is dark on transparent: a light
              // card behind it in dark, nothing in light.
              ...(tile.plate && { bgcolor: "plate" }),
              ...(tile.images && tileImageSx(tile.images)),
            }}
          >
            {tile.Component ? (
              <tile.Component
                height="100%"
                // className="MuiGridListTile-imgFullHeight"
              />
            ) : null}
            {tile.img ? (
              typeof tile.img === "string" ? (
                // biome-ignore lint/performance/noImgElement: conditional, check elsewhere
                <img
                  src={typeof tile.img === "object" ? tile.img.src : tile.img}
                  alt={tile.title}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              ) : (
                <Image
                  src={tile.img}
                  style={{ objectFit: "cover", width: "100%", height: "100%" }}
                  alt={tile.alt}
                  sizes="(max-width: 1200px) 300px"
                />
              )
            ) : null}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default Tiles;
