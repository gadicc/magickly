import type { TreeSerpent } from "magick-components/kabbalah/TreeOfLife";
import { parseComponentImageRequest } from "@/render/componentImageRequest";
import type { ComponentImageLink } from "@/render/componentImageUrl";

/** The Tree page's display state, as its query string carries it. */
export interface TreeSettings {
  field: string;
  topText: string;
  bottomText: string;
  colorScale: string;
  letterAttr: string;
  flip: boolean;
  plate: TreeSerpent;
  serpent: boolean;
  sword: boolean;
  showDaat: boolean;
  /** The page's own 10, or the query's text verbatim. */
  fontSize: string | number;
}

// The other Tree has two different paths. Da’at covers Gimel and the upper turns.
export function canShowSerpent({
  letterAttr,
  showDaat,
}: Pick<TreeSettings, "letterAttr" | "showDaat">) {
  return letterAttr === "hermetic" && !showDaat;
}

type QueryKey = Exclude<
  keyof TreeSettings,
  "flip" | "showDaat" | "plate" | "serpent" | "sword"
>;

const TEXT_DEFAULTS = {
  field: "name.roman",
  topText: "index",
  bottomText: "name.en",
  colorScale: "queen",
  letterAttr: "hermetic",
  fontSize: 10,
} satisfies Pick<TreeSettings, QueryKey>;

/** What the page shows without a query; the prerendered HTML uses these. */
export const DEFAULT_TREE_SETTINGS: TreeSettings = treeSettings(null);

/**
 * Reads the page state from a query. Empty values fall back to the defaults,
 * and Da'at is only drawn in the Queen scale, the only one that colours it.
 */
export function treeSettings(
  searchParams: Pick<URLSearchParams, "get"> | null,
): TreeSettings {
  const text = (key: QueryKey) => searchParams?.get(key) || TEXT_DEFAULTS[key];
  const colorScale = String(text("colorScale"));
  const letterAttr = String(text("letterAttr"));
  const showDaat =
    searchParams?.get("showDaat") === "true" && colorScale !== "king";
  return {
    field: String(text("field")),
    topText: String(text("topText")),
    bottomText: String(text("bottomText")),
    colorScale,
    letterAttr,
    plate: searchParams?.get("plate") === "zigmund" ? "zigmund" : "regardie",
    serpent:
      canShowSerpent({ letterAttr, showDaat }) &&
      searchParams?.get("serpent") === "true",
    sword: searchParams?.get("sword") === "true",
    flip: searchParams?.get("flip") === "true",
    showDaat,
    fontSize: text("fontSize"),
  };
}

/**
 * The image link for these settings. The server contract validates and
 * canonicalises them; the page always sends fontSize, which the API would
 * otherwise derive from the field. Unsupported settings have no link.
 */
export function treeImageLink(
  settings: TreeSettings,
): ComponentImageLink<"tree-of-life"> | undefined {
  try {
    const params = new URLSearchParams({
      field: settings.field,
      topText: settings.topText,
      bottomText: settings.bottomText,
      colorScale: settings.colorScale,
      letterAttr: settings.letterAttr,
      flip: String(settings.flip),
      showDaat: String(settings.showDaat),
      fontSize: String(settings.fontSize),
    });
    if (settings.serpent) params.set("serpent", settings.plate);
    if (settings.sword) params.set("sword", "true");
    return {
      slug: "tree-of-life",
      props: parseComponentImageRequest("tree-of-life", params).props,
    };
  } catch {
    return undefined;
  }
}
