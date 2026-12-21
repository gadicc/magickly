// x, row 5 and column 12. Start facing the top (Water).
export const walls = [
  { element: "water", mark: "water", tint: "#104b9e", ink: "#ffad54" },
  { element: "water", mark: "1111", tint: "#0b4699", ink: "#ffad54" },
  { element: "earth", mark: "מ", tint: "#2d2636", ink: "#fffbeb" },
  { element: "fire", mark: "water", tint: "#a1221e", ink: "#79eda2" },
];
export const airWalls = [
  { element: "fire", mark: "fire", tint: "#941b27", ink: "#a3ffbd" },
  { element: "air", mark: "2211", tint: "#d5a533", ink: "#342071" },
  { element: "water", mark: "ט", tint: "#116d8b", ink: "#ffd694" },
  { element: "water", mark: "♌︎", tint: "#105375", ink: "#ffcf73" },
];
export const cloudWalls = [
  { element: "water", mark: "water", tint: "#193470", ink: "#ffbf72" },
  { element: "water", mark: "1222", tint: "#173a60", ink: "#ffcb91" },
  { element: "air", mark: "ק", tint: "#d5993a", ink: "#382468" },
  { element: "air", mark: "♓︎", tint: "#e7b951", ink: "#262066" },
];
// The positions are one-based as in the study guide. See plan 119.
export const squareX = {
  tablet: "tablet-fire",
  row: 5,
  column: 12,
  letter: "x",
  asset: "x",
  sides: walls,
} as const;
export const squareA = {
  tablet: "tablet-water",
  row: 5,
  column: 4,
  letter: "A",
  asset: "A",
  sides: airWalls,
} as const;
export const squareC = {
  tablet: "tablet-air",
  row: 4,
  column: 12,
  letter: "C",
  asset: "C",
  sides: cloudWalls,
} as const;
// Lowercase a is distinct from the Water tablet's uppercase A, including
// on filesystems which would treat a.webp and A.webp as the same file.
export const earth = {
  tablet: "tablet-earth",
  row: 13,
  column: 1,
  letter: "a",
  asset: "earth-a",
  sides: ["earth", "2111", "ת", "♄︎"].map((mark) => ({
    element: "earth",
    mark,
    tint: "#151524",
    ink: "#faf1df",
  })),
} as const;
export const studies = [squareX, squareA, squareC, earth];
export type Study = (typeof studies)[number];
