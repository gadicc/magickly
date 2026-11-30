import { gzipSync } from "node:zlib";
import { inksOf, sideSymbol } from "magick-components/enochian/pyramidMarks";
import { tabletPyramids } from "magick-data/enochian/tabletPyramids";
import enochianTablets, {
  TABLET_VERSIONS,
  type TabletView,
  tabletVersion,
} from "magick-data/enochian/tablets";
import { describe, expect, it } from "vitest";
import { markKey, pyramidSides } from "./pyramidSides";
import { readSides, SIDE_DIGITS } from "./pyramidSidesData";
import { pyramidsSides, pyramidsViews } from "./pyramidsPageData";

const TABLETS = Object.keys(
  enochianTablets,
) as (keyof typeof enochianTablets)[];
const view = (tablet: keyof typeof enochianTablets, version: string) =>
  tabletVersion(
    enochianTablets[tablet],
    version as TabletView["version"],
  ) as TabletView;

describe("markKey", () => {
  it("names each kind of mark apart", () => {
    expect(markKey({ kind: "element", element: "fire" })).toBe("element:fire");
    expect(markKey({ kind: "figure", rows: [1, 2, 2, 1] })).toBe("figure:1221");
    expect(markKey({ kind: "text", text: "4" })).toBe("text:4");
    expect(markKey({ kind: "text", text: "א", hebrew: true })).toBe("hebrew:א");
  });
});

describe("the pyramids' sides worked out ahead (plan 108)", () => {
  it("read back as the rules give them, for every tablet and version with pyramids", () => {
    let read = 0;
    for (const version of TABLET_VERSIONS)
      for (const tablet of TABLETS) {
        const each = view(tablet, version);
        // Dee's and Raphael's tables have no Tablet of Union.
        if (!each) continue;
        const rules = tabletPyramids(each);
        const squares = readSides(each, pyramidSides(each));
        expect(squares.length, `${tablet} ${version}`).toBe(rules.length);
        squares.forEach((square, at) => {
          expect([square.row, square.column]).toEqual([
            rules[at].row,
            rules[at].column,
          ]);
          square.sides.forEach((side, place) => {
            const source = rules[at].sides[place];
            // The inks hang on the element alone: `inksOf` agrees.
            expect(side).toEqual({
              element: source.elementId ?? "none",
              mark: markKey(sideSymbol(source)),
              ...inksOf(source),
            });
            read += 1;
          });
        });
      }
    // The Golden Dawn's, Regardie's and the Equinox's; Dee's and
    // Raphael's have none.
    expect(read).toBe((4 * 156 + 20) * 4 * 3);
  });

  it("name their tablet and version, and are refused for another", () => {
    const fire = view("fire", "gd");
    expect(pyramidSides(fire)).toMatchObject({ tablet: "fire", version: "gd" });
    expect(() => readSides(fire, pyramidSides(view("air", "gd")))).toThrow(
      /Sides of air \(gd\) for fire \(gd\)/,
    );
    expect(() =>
      readSides(fire, pyramidSides(view("fire", "regardie"))),
    ).toThrow(/Sides of fire \(regardie\) for fire \(gd\)/);
    expect(pyramidSides(view("fire", "dee")).sides).toBe("");
  });

  it("refuse sides that do not fit the grid or their tables", () => {
    const fire = view("fire", "gd");
    const sides = pyramidSides(fire);
    expect(() =>
      readSides(fire, { ...sides, sides: sides.sides.slice(2) }),
    ).toThrow(/do not fit its grid/);
    // An element past `none`…`spirit`, and a mark past the table.
    expect(() =>
      readSides(fire, { ...sides, sides: `9${sides.sides.slice(1)}` }),
    ).toThrow(/no such digit at 0/);
    expect(() =>
      readSides(fire, { ...sides, marks: sides.marks.slice(0, 1) }),
    ).toThrow(/no such digit/);
    // No sides at all for a version with pyramids, or an ink missing.
    expect(() => readSides(fire, { ...sides, sides: "" })).toThrow(
      /do not fit its grid/,
    );
    expect(() =>
      readSides(fire, { ...sides, inks: sides.inks.slice(1) }),
    ).toThrow(/an ink for each element/);
    // None where there are none: Dee's and Raphael's, an empty grid.
    const dee = view("fire", "dee");
    expect(readSides(dee, pyramidSides(dee))).toEqual([]);
    expect(readSides({ ...fire, grid: [] }, { ...sides, sides: "" })).toEqual(
      [],
    );
  });

  it("are small, and escape nothing in the page", () => {
    const all = pyramidsSides(pyramidsViews());
    const json = JSON.stringify(all);
    // Measured 30 November 2026: 9,281 bytes, 2,235 gzipped (Fire alone
    // 894), against 1,296 gzipped for the five views the page sends too.
    expect(json.length).toBeLessThan(10_000);
    expect(gzipSync(json, { level: 9 }).length).toBeLessThan(2_400);
    for (const { sides } of Object.values(all))
      expect(JSON.stringify(sides)).toBe(`"${sides}"`);
    expect(SIDE_DIGITS).not.toMatch(/["\\<>&$]/);
    expect(new Set(SIDE_DIGITS).size).toBe(SIDE_DIGITS.length);
  });
});
