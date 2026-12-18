import { Color } from "three";
import { expect, it } from "vitest";
import { black, gold, ivory, red } from "./dress";
import { figure, seatOffset } from "./figure";

const yellow = "#ffe039",
  blue = "#25448d",
  green = "#22854c",
  orange = "#f88b33";

// Read the actual vertex colours, including the two sides of each fabric change.
function costume(role: string, seated: boolean) {
  const marks: [string, number][] = [];
  const mesh = figure(role, seated, (name, start) => marks.push([name, start]));
  const { position, color } = mesh.attributes;
  const parts = new Map<string, Set<string>>();
  const tint = new Color();
  for (const [index, [name, start]] of marks.entries()) {
    const colours = parts.get(name) ?? new Set<string>();
    const end = marks[index + 1]?.[1] ?? color.count;
    for (let v = start; v < end; v++)
      colours.add("#" + tint.fromBufferAttribute(color, v).getHexString());
    parts.set(name, colours);
  }
  mesh.dispose();
  return { parts, position, marks };
}

const adepts = [
  {
    role: "chiefAdept",
    cloak: red,
    trim: ivory,
    nemyss: yellow,
    collar: yellow,
    shoes: yellow,
    shaft: [gold, black, "#16429a", "#ffff00", red, ivory],
    head: "pentagram",
    colour: gold,
  },
  {
    role: "secondAdept",
    cloak: blue,
    trim: orange,
    nemyss: blue,
    collar: ivory,
    shoes: blue,
    shaft: [gold, red],
    head: "sulphur",
    colour: red,
  },
  {
    role: "thirdAdept",
    cloak: red,
    trim: green,
    nemyss: red,
    collar: blue,
    shoes: red,
    shaft: [gold, blue],
    head: "salt ring",
    colour: blue,
  },
];

it.each(adepts)(
  "keeps $role in Portal dress with the wand in the right hand in either pose",
  (office) => {
    for (const seated of [true, false]) {
      const { parts, position, marks } = costume(office.role, seated);
      expect(parts.get("tunic")).toEqual(new Set([ivory]));
      expect(parts.get("shoes")).toEqual(new Set([office.shoes]));
      expect(parts.get("collar")).toEqual(new Set([office.collar]));
      expect(parts.get("shoulders")).toEqual(
        new Set([office.trim, office.cloak]),
      );
      expect(parts.get("nemyss back")).toEqual(
        new Set([office.nemyss, office.trim]),
      );
      expect(parts.get("headcloth")).toEqual(
        new Set([gold, office.nemyss, office.trim]),
      );
      expect(parts.get(office.head)).toEqual(new Set([office.colour]));
      if (office.role === "secondAdept")
        expect(parts.get("green oval")).toEqual(new Set([green]));
      if (office.role === "thirdAdept")
        expect(parts.get("salt bar")).toEqual(new Set([blue]));

      const shaft = office.role === "chiefAdept" ? "elemental shaft" : "shaft";
      expect(parts.get(shaft)).toEqual(new Set(office.shaft));
      const index = marks.findIndex(([name]) => name === shaft);
      const start = marks[index][1],
        end = marks[index + 1][1] - 1;
      const grip = marks.find(([name]) => name === "hands")![1];
      expect(position.getX(grip)).toBeLessThan(0);
      expect(position.getX(start)).toBeCloseTo(position.getX(grip), 1);
      expect(position.getZ(start)).toBeCloseTo(
        0.247 - (seated ? seatOffset : 0),
        2,
      );
      expect(position.getY(start)).toBeLessThan(position.getY(grip));
      expect(position.getY(end)).toBeGreaterThan(position.getY(grip));
      expect(parts.has("palms")).toBe(true);
    }
  },
);

it("distinguishes the Portal Hegemon's nemyss without changing the Neophyte's", () => {
  const cloth = (role: string) => costume(role, false).parts.get("nemyss back");
  expect(cloth("portal-hegemon")).toEqual(new Set([yellow, "#883e95"]));
  expect(cloth("hegemon")).toEqual(new Set([ivory]));
});
