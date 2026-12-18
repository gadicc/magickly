import type art from "./vestments.json";

export const black = "#302e37",
  ivory = "#fff4da",
  red = "#b22025";
export const gold = "#e8b25a";
const yellow = "#ffe039",
  blue = "#25448d",
  orange = "#f88b33",
  violet = "#883e95";

// Mantle/robe, collar, contrast trim, nemyss stripe, shoes, hand pose, other pieces.
// See plan 118 for the two headcloth conventions.
type Colours = [string, string, string, string, string];
type Office = [...Colours, "right" | "both" | "rest", ...(keyof typeof art)[]];
const dais = ["portal", "mantle"] as const;
const adept = ["right", ...dais] as const;
const east = [gold, ...adept] as const;
const chief = [...east, "triangle"] as const;
const sceptre = [...chief, "sceptre"] as const;
const wands = [...adept, "sceptre"] as const;
const lesser = [black, black, ivory, ivory, red] as const;
const green = "#22854c";
const mitre = ["right", "mantle", "sceptre", "mitre"] as const;
const long = ["theatre", "longProp"] as const;
export const dress = new Map<string, Office>([
  // Regardie II p. 156. See plans/118-portal-dress.md.
  ["chiefAdept", [red, yellow, ivory, ivory, yellow, ...adept, "pentagram"]],
  ["secondAdept", [blue, ivory, orange, orange, blue, ...wands, "sulphur"]],
  ["thirdAdept", [red, blue, green, green, red, ...wands, "salt"]],
  ["portal-hegemon", [ivory, yellow, red, violet, red, ...mitre]],
  ["hierophant", [red, ivory, ivory, ivory, ...east, "sceptre", "crown"]],
  ["pastHierophant", [red, ivory, ivory, red, gold, "rest", ...dais]],
  ["imperator", [red, red, green, green, ...chief, ...long]],
  ["praemonstrator", [blue, "#407cd8", orange, orange, ...sceptre, "elements"]],
  ["cancellarius", ["#f3bf24", violet, violet, violet, ...sceptre, "star"]],
  ["hegemon", [ivory, black, red, ivory, red, ...mitre]],
  ["hiereus", [black, red, ivory, ivory, red, "right", "mantle", ...long]],
  ["dadouchos", [...lesser, "right", "censer"]],
  ["stolistes", [...lesser, "right", "chalice"]],
  ["keryx", [...lesser, "both", "lamp", "wand"]],
  ["sentinel", [...lesser, "right", "theatre", "shortProp"]],
]);
