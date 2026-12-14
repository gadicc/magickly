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
const staff = ["right", "mantle", "sceptre"] as const;
const chief = [gold, "right", "mantle", "triangle", "sceptre"] as const;
const lesser = [black, black, ivory, ivory, red] as const;
const green = "#22854c";
export const dress = new Map<string, Office>([
  ["hierophant", [red, ivory, ivory, ivory, gold, ...staff, "crown"]],
  ["pastHierophant", [red, ivory, ivory, red, gold, "rest", "mantle"]],
  ["imperator", [red, red, green, green, gold, "rest", "mantle", "triangle"]],
  ["praemonstrator", [blue, "#407cd8", orange, orange, ...chief, "elements"]],
  ["cancellarius", ["#f3bf24", violet, violet, violet, ...chief, "star"]],
  ["hegemon", [ivory, black, red, ivory, red, ...staff, "mitre"]],
  ["hiereus", [black, red, ivory, ivory, red, "rest", "mantle"]],
  ["dadouchos", [...lesser, "right", "censer"]],
  ["stolistes", [...lesser, "right", "chalice"]],
  ["keryx", [...lesser, "both", "lamp", "wand"]],
  ["sentinel", [...lesser, "rest"]],
]);
