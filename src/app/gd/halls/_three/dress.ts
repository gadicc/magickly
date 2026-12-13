import type art from "./vestments.json";

export const black = "#302e37",
  ivory = "#fff4da",
  red = "#b22025";
const blue = "#25448d",
  orange = "#f88b33",
  violet = "#883e95";

// Mantle/robe, collar, contrast trim, nemyss stripe, carried pieces.
// See plan 118 for the two headcloth conventions.
type Office = [string, string, string, string, ...(keyof typeof art)[]];
const chiefStaff = ["mantle", "triangle", "sceptre"] as const;
export const dress = new Map<string, Office>([
  ["hierophant", [red, ivory, ivory, ivory, "mantle", "sceptre", "crown"]],
  ["pastHierophant", [red, ivory, ivory, red, "mantle", "sceptre", "crown"]],
  ["imperator", [red, red, "#22854c", "#22854c", "mantle", "triangle"]],
  [
    "praemonstrator",
    [blue, "#407cd8", orange, orange, ...chiefStaff, "elements"],
  ],
  ["cancellarius", ["#f3bf24", violet, violet, violet, ...chiefStaff, "star"]],
  ["hegemon", [ivory, black, red, ivory, "mantle", "sceptre", "mitre"]],
  ["hiereus", [black, red, ivory, ivory, "mantle"]],
  ["dadouchos", [black, black, ivory, ivory, "censer"]],
  ["stolistes", [black, black, ivory, ivory, "chalice"]],
  ["keryx", [black, black, ivory, ivory, "lamp", "wand"]],
  ["sentinel", [black, black, ivory, ivory]],
]);
