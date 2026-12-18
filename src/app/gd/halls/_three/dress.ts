import type art from "./vestments.json";

export const black = "#302e37",
  ivory = "#fff4da",
  red = "#b22025";
export const gold = "#e8b25a";
const blue = "#25448d",
  orange = "#f88b33",
  violet = "#883e95";

// Mantle/robe, collar, contrast trim, nemyss stripe, shoes, hand pose, other pieces.
// See plan 118 for the two headcloth conventions.
type Colours = [string, string, string, string, string];
type Office = [...Colours, "right" | "both" | "rest", ...(keyof typeof art)[]];
const dais = ["portal", "mantle"] as const;
const east = [gold, "right", ...dais] as const;
const chief = [...east, "triangle"] as const;
const chiefStaff = [...chief, "sceptre"] as const;
const lesser = [black, black, ivory, ivory, red] as const;
const green = "#22854c";
const mitre = ["right", "mantle", "sceptre", "mitre"] as const;
const long = ["theatre", "longProp"] as const;
export const dress = new Map<string, Office>([
  // Portal collars follow Lamen.tsx. Plain robes until the dress is sourced.
  ...(["yellow", ivory, "#4488ff"] as const).map(
    (colour, i): [string, Office] => [
      ["chiefAdept", "secondAdept", "thirdAdept"][i],
      [ivory, colour, gold, ivory, gold, "rest", "portal", "mantle"],
    ],
  ),
  ["portal-hegemon", [ivory, "yellow", red, ivory, red, ...mitre]],
  ["hierophant", [red, ivory, ivory, ivory, ...east, "sceptre", "crown"]],
  ["pastHierophant", [red, ivory, ivory, red, gold, "rest", ...dais]],
  ["imperator", [red, red, green, green, ...chief, ...long]],
  [
    "praemonstrator",
    [blue, "#407cd8", orange, orange, ...chiefStaff, "elements"],
  ],
  ["cancellarius", ["#f3bf24", violet, violet, violet, ...chiefStaff, "star"]],
  ["hegemon", [ivory, black, red, ivory, red, ...mitre]],
  ["hiereus", [black, red, ivory, ivory, red, "right", "mantle", ...long]],
  ["dadouchos", [...lesser, "right", "censer"]],
  ["stolistes", [...lesser, "right", "chalice"]],
  ["keryx", [...lesser, "both", "lamp", "wand"]],
  ["sentinel", [...lesser, "right", "theatre", "shortProp"]],
]);
