import enochianTablets, {
  type TabletView,
  tabletVersion,
} from "magick-data/enochian/tablets";
import type { Poster } from "./PyramidsParts";
import { pyramidSides } from "./pyramidSides";
import type { PyramidSides } from "./pyramidSidesData";
import { stillOf } from "./stills/stills";
import { TABLET_PAGE_IDS, type TabletPageId } from "./tabletPages";

/**
 * What the pyramids page (plan 104) builds on the server and sends its
 * view as props: the five tablets in the Golden Dawn's version, the only
 * one with pyramids, their pyramids' sides (plan 108), and each tablet's
 * stills where they are captured.
 */

/** Each tablet in the Golden Dawn's version. */
export function pyramidsViews(): Record<TabletPageId, TabletView> {
  return Object.fromEntries(
    TABLET_PAGE_IDS.map((id) => {
      const view = tabletVersion(enochianTablets[id], "gd");
      if (!view) throw new Error(`No Golden Dawn ${id} tablet`);
      return [id, view];
    }),
  ) as Record<TabletPageId, TabletView>;
}

/**
 * Each tablet's pyramids' sides, worked out from the rules once, when the
 * page is prerendered, and sent in it (plan 108, design 3).
 */
export function pyramidsSides(
  views: Readonly<Record<TabletPageId, TabletView>>,
): Record<TabletPageId, PyramidSides> {
  return Object.fromEntries(
    TABLET_PAGE_IDS.map((id) => [id, pyramidSides(views[id])]),
  ) as Record<TabletPageId, PyramidSides>;
}

/** Each tablet's posters: its light still, and Fire's dark one. */
export function pyramidsPosters(): Partial<Record<TabletPageId, Poster>> {
  const image = (still: ReturnType<typeof stillOf>) =>
    still && { path: still.path, width: still.width, height: still.height };
  return Object.fromEntries(
    TABLET_PAGE_IDS.flatMap((id) => {
      const light = image(stillOf(id));
      const dark = image(stillOf(id, "dark"));
      return light ? [[id, { light, ...(dark && { dark }) }]] : [];
    }),
  );
}
