import { describe, expect, it } from "vitest";
import * as Tablet from "./Tablet.tsx";
import * as style from "./tabletStyle.ts";

describe("enochian/tabletStyle (plan 107)", () => {
  it("exports the very values enochian/Tablet does, and nothing else", () => {
    expect(Object.keys(style).sort()).toEqual([
      "HIGHLIGHT_INK",
      "HIGHLIGHT_OUTLINE",
      "HIGHLIGHT_RING",
      "PYRAMID_COLOURS",
      "PYRAMID_TOP",
      "PYRAMID_TOP_SYMBOLS",
    ]);
    for (const [name, value] of Object.entries(style))
      expect(Tablet[name as keyof typeof Tablet], name).toBe(value);
    // As before the move: the colours frozen, the shares unchanged.
    expect(Object.isFrozen(style.PYRAMID_COLOURS)).toBe(true);
    expect([style.PYRAMID_TOP, style.PYRAMID_TOP_SYMBOLS]).toEqual([
      0.5,
      1 / 3,
    ]);
  });
});
