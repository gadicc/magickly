import { inksOf, sideSymbol } from "magick-components/enochian/pyramidMarks";
import { PYRAMID_COLOURS } from "magick-components/enochian/Tablet";
import { tabletPyramids } from "magick-data/enochian/tabletPyramids";
import enochianTablets, {
  TABLET_VERSIONS,
  type TabletView,
  tabletVersion,
} from "magick-data/enochian/tablets";
import { describe, expect, it } from "vitest";
import { markKey, pyramidSides } from "../pyramidSides";
import { MARKS_SHEET } from "./marksSheet.generated";
import {
  type MarksSheet,
  type Pyramid3D,
  type PyramidSide3D,
  srgbToLinear,
  type Tablet3DModel,
  tabletModel,
} from "./model";

const view = (tablet: keyof typeof enochianTablets, version: string) =>
  tabletVersion(
    enochianTablets[tablet],
    version as TabletView["version"],
  ) as TabletView;

/** A view's model from its own sides, as the pages build it. */
const modelOf = (each: TabletView, options?: { mirrorReversed?: boolean }) =>
  tabletModel(each, pyramidSides(each), MARKS_SHEET, options);

/**
 * The model as plan 101 built it, from the rules in the browser, kept as
 * the reference that the model from sides must equal (plan 108).
 */
function rulesModel(
  view: TabletView,
  sheet: MarksSheet,
  { mirrorReversed = true }: { mirrorReversed?: boolean } = {},
): Tablet3DModel {
  const reversed = new Set(
    mirrorReversed
      ? view.marks
          .filter((mark) => mark.reversed)
          .map(({ row, column }) => `${row},${column}`)
      : [],
  );
  const pyramids = tabletPyramids(view).map((pyramid): Pyramid3D => {
    const letter = view.grid[pyramid.row][pyramid.column];
    return {
      row: pyramid.row,
      column: pyramid.column,
      letter,
      letterCell: letter === null ? -1 : sheet.letters[letter],
      mirrored: reversed.has(`${pyramid.row},${pyramid.column}`),
      sides: pyramid.sides.map((side): PyramidSide3D => {
        const element = (side.elementId ??
          "none") as keyof typeof PYRAMID_COLOURS;
        const inks = inksOf(side);
        const colour = PYRAMID_COLOURS[element];
        const own = inks.outline.toLowerCase() === inks.ink.toLowerCase();
        return {
          colour: srgbToLinear(colour),
          ink: srgbToLinear(inks.ink),
          outline: srgbToLinear(own ? colour : inks.outline),
          cell: sheet.marks[markKey(sideSymbol(side))],
        };
      }) as unknown as Pyramid3D["sides"],
    };
  });
  const rows = view.grid.length;
  const columns = Math.max(0, ...view.grid.map((row) => row.length));
  const squares = new Array<number>(rows * columns).fill(-1);
  pyramids.forEach(({ row, column }, index) => {
    squares[row * columns + column] = index;
  });
  return { rows, columns, pyramids, squares };
}

describe("srgbToLinear", () => {
  it("decodes sRGB by its transfer function", () => {
    expect(srgbToLinear("#000000")).toEqual([0, 0, 0]);
    expect(srgbToLinear("#FFFFFF")).toEqual([1, 1, 1]);
    // The linear segment below 0.04045, and the curve above it.
    const [low, mid, high] = srgbToLinear("#0a80ff");
    expect(low).toBeCloseTo(10 / 255 / 12.92, 12);
    expect(mid).toBeCloseTo(0.2158605, 6);
    expect(high).toBe(1);
  });

  it("refuses anything but #rrggbb", () => {
    expect(() => srgbToLinear("#fff")).toThrow(/Not an sRGB colour/);
    expect(() => srgbToLinear("white")).toThrow(/Not an sRGB colour/);
  });
});

describe("tabletModel", () => {
  it("is from its sides exactly the model the rules give, for every tablet, version and mirroring (plan 108)", () => {
    let compared = 0;
    for (const version of TABLET_VERSIONS)
      for (const tablet of Object.keys(
        enochianTablets,
      ) as (keyof typeof enochianTablets)[])
        for (const mirrorReversed of [true, false]) {
          const each = view(tablet, version);
          // Dee's and Raphael's tables have no Tablet of Union.
          if (!each) continue;
          const options = { mirrorReversed };
          const model = modelOf(each, options);
          expect(model, `${tablet} ${version}`).toStrictEqual(
            rulesModel(each, MARKS_SHEET, options),
          );
          compared += model.pyramids.length;
        }
    // Four Watchtowers and the Union, in three versions, both ways.
    expect(compared).toBe((4 * 156 + 20) * 3 * 2);
  });

  it("refuses another tablet's or version's sides (plan 108, invariant 4)", () => {
    const fire = view("fire", "gd");
    expect(() =>
      tabletModel(fire, pyramidSides(view("water", "gd")), MARKS_SHEET),
    ).toThrow(/Sides of water \(gd\) for fire \(gd\)/);
    expect(() =>
      tabletModel(fire, pyramidSides(view("fire", "equinox")), MARKS_SHEET),
    ).toThrow(/Sides of fire \(equinox\) for fire \(gd\)/);
  });

  it("lays out a tablet's squares and points each at its pyramid", () => {
    const model = modelOf(view("union", "gd"));
    expect([model.rows, model.columns]).toEqual([4, 5]);
    model.pyramids.forEach(({ row, column }, index) => {
      expect(model.squares[row * model.columns + column]).toBe(index);
    });
  });

  it("mirrors the version's reversed letters unless told not to", () => {
    const gd = view("earth", "gd");
    const reversed = gd.marks
      .filter((mark) => mark.reversed)
      .map(({ row, column }) => `${row},${column}`);
    expect(reversed.length).toBeGreaterThan(0);
    const mirrored = (model: ReturnType<typeof tabletModel>) =>
      model.pyramids
        .filter((p) => p.mirrored)
        .map(({ row, column }) => `${row},${column}`);
    expect(mirrored(modelOf(gd))).toEqual(reversed);
    expect(mirrored(modelOf(gd, { mirrorReversed: false }))).toEqual([]);
  });

  it("draws nothing for a version without pyramids", () => {
    const model = modelOf(view("earth", "dee"));
    expect(model.pyramids).toEqual([]);
    expect(model.squares.every((index) => index === -1)).toBe(true);
  });

  it("gives a square with no letter no letter's cell", () => {
    const gd = view("earth", "gd");
    const holed: TabletView = {
      ...gd,
      grid: gd.grid.map((row, at) =>
        at === 0 ? [null, ...row.slice(1)] : row,
      ),
    };
    const [first] = modelOf(holed).pyramids;
    expect(first).toMatchObject({ letter: null, letterCell: -1 });
  });

  it("outlines a mark in its side's colour where its source outlines it in its own ink", () => {
    let own = 0;
    let other = 0;
    for (const version of ["gd", "regardie", "equinox"])
      for (const tablet of Object.keys(
        enochianTablets,
      ) as (keyof typeof enochianTablets)[]) {
        const each = view(tablet, version);
        const sources = tabletPyramids(each);
        modelOf(each).pyramids.forEach((pyramid, index) =>
          pyramid.sides.forEach((side, at) => {
            const source = sources[index].sides[at];
            const { ink, outline } = inksOf(source);
            const ground =
              PYRAMID_COLOURS[
                (source.elementId ?? "none") as keyof typeof PYRAMID_COLOURS
              ];
            if (outline === ink) own += 1;
            else other += 1;
            expect(side.outline).toEqual(
              srgbToLinear(outline === ink ? ground : outline),
            );
          }),
        );
      }
    // Both kinds are there: Earth's and Spirit's, and the coloured inks'.
    expect(own).toBeGreaterThan(0);
    expect(other).toBeGreaterThan(0);
  });

  it("fails on a sheet that lacks a mark", () => {
    expect(() =>
      tabletModel(view("union", "gd"), pyramidSides(view("union", "gd")), {
        ...MARKS_SHEET,
        marks: {},
      }),
    ).toThrow(/run pnpm tablet3d:sheet/);
  });
});
