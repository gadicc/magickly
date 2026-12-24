import { hallNodeName } from "./hallEdits";
import type { HallElement } from "./hallModel";

// App-owned presentation vocabulary. Stored attributes and authored labels stay unchanged.
const LABELS = new Set([
  /*i18n*/ "Cross",
  /*i18n*/ "Triangle",
  /*i18n*/ "Pentagram",
  /*i18n*/ "Gong",
  /*i18n*/ "Brazier",
  /*i18n*/ "Candle",
  /*i18n*/ "Cup",
  /*i18n*/ "Chalice",
  /*i18n*/ "Censer",
  /*i18n*/ "Lamp",
  /*i18n*/ "Lantern",
  /*i18n*/ "Rose",
  /*i18n*/ "Salt",
  /*i18n*/ "Bread",
  /*i18n*/ "Fan",
  /*i18n*/ "Altar",
  /*i18n*/ "White altar",
  /*i18n*/ "Black pillar",
  /*i18n*/ "White pillar",
  /*i18n*/ "Platform",
  /*i18n*/ "Throne",
  /*i18n*/ "Veil",
  /*i18n*/ "Door (West wall)",
  /*i18n*/ "Banner of the East",
  /*i18n*/ "Banner of the West",
  /*i18n*/ "Tarot key",
  /*i18n*/ "Enochian tablet",
  /*i18n*/ "Table of Shewbread",
  /*i18n*/ "Seven-branched candlestick",
  /*i18n*/ "Kamea",
  /*i18n*/ "Planetary seals",
  /*i18n*/ "Hebrew letter",
  /*i18n*/ "Label",
  /*i18n*/ "Marker (text in a box)",
  /*i18n*/ "Officer",
  /*i18n*/ "Officers",
  /*i18n*/ "Furniture",
  /*i18n*/ "Banner",
  /*i18n*/ "Banners",
  /*i18n*/ "Item",
  /*i18n*/ "Items",
  /*i18n*/ "Symbol",
  /*i18n*/ "Symbols",
  /*i18n*/ "Text",
  /*i18n*/ "Floor",
  /*i18n*/ "Hall",
  /*i18n*/ "Lamen",
  /*i18n*/ "Pillar",
  /*i18n*/ "Board",
  /*i18n*/ "Card",
  /*i18n*/ "Tablet",
  /*i18n*/ "Marker",
  /*i18n*/ "Seals",
  /*i18n*/ "Tablet of Union",
  /*i18n*/ "White",
  /*i18n*/ "Black",
  /*i18n*/ "East",
  /*i18n*/ "West",
  /*i18n*/ "east",
  /*i18n*/ "west",
  /*i18n*/ "north",
  /*i18n*/ "south",
]);

/** Localize known UI vocabulary, leaving source tokens and custom names verbatim. */
export function hallLabel(
  label: string,
  t: (message: string) => string,
): string {
  return LABELS.has(label) ? t(label) : label;
}

/** The scoped UI translator used by hall presentation adapters. */
export type HallTranslator = (
  message: string,
  values?: Record<string, string | number>,
) => string;

/** Source-derived proper names stay intact; only the surrounding editor vocabulary changes. */
export function hallEditorName(node: HallElement, t: HallTranslator): string {
  const name = hallNodeName(node);
  if (
    (node.tag === "label" || node.tag === "marker") &&
    typeof node.attrs.text === "string" &&
    node.attrs.text.trim()
  )
    return name;
  if ((node.tag === "officer" || node.tag === "lamen") && node.attrs.role)
    return name;
  const patterns: [RegExp, string][] = [
    [/^Board: (.+)$/, /*i18n*/ "Board: {value}"],
    [/^Card: (.+)$/, /*i18n*/ "Card: {value}"],
    [/^Hebrew letter (.+)$/, /*i18n*/ "Hebrew letter {value}"],
    [/^Tarot key (.+)$/, /*i18n*/ "Tarot key {value}"],
    [/^(.+) pillar$/, /*i18n*/ "{value} pillar"],
    [/^Banner of the (.+)$/, /*i18n*/ "Banner of the {value}"],
    [/^(.+) tablet$/, /*i18n*/ "{value} tablet"],
    [/^Kamea of (.+)$/, /*i18n*/ "Kamea of {value}"],
    [/^Seals of (.+)$/, /*i18n*/ "Seals of {value}"],
    [/^Door \((.+)\)$/, /*i18n*/ "Door ({value})"],
  ];
  for (const [pattern, message] of patterns) {
    const match = pattern.exec(name);
    if (match) return t(message, { value: hallLabel(match[1], t) });
  }
  return hallLabel(name, t);
}
