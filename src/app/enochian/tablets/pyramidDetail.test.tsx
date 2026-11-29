// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { tabletPyramid } from "magick-data/enochian/tabletPyramids";
import tablets, { tabletVersion } from "magick-data/enochian/tablets";
import { afterEach, describe, expect, it, vi } from "vitest";
import LocaleProvider from "@/i18n/LocaleProvider";
import { messages as hebrew } from "@/locales/he/messages.js";
import { displayName } from "./nameWords";
import PyramidDetail from "./PyramidDetail";
import { squareLetter } from "./squareReadings";

// The locale provider refreshes the router; no app router is mounted here.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

afterEach(cleanup);

describe("a square's pyramid detail in a Hebrew interface", () => {
  it("spells the angels and letters in the Enochian font", () => {
    const view = tabletVersion(tablets.air, "gd");
    if (!view) throw new Error("air gd");
    // Air's row 10, square 1: a servient square with a reversed A.
    const pyramid = tabletPyramid(view, { row: 9, column: 0 });
    if (!pyramid?.angel || !pyramid.greatAngel?.unionLetter)
      throw new Error("No servient square");
    const { letter, reversed } = squareLetter(view, 9, 0);
    expect([letter, reversed]).toEqual(["A", true]);
    if (letter === null) throw new Error("An empty square");
    const { container } = render(
      <LocaleProvider locale="he" messages={hebrew}>
        <PyramidDetail
          tablet="air"
          version="gd"
          pyramid={pyramid}
          letter={letter}
          reversed={reversed}
          heading={{ current: null }}
          upright={false}
          setUpright={() => {}}
          enochian
        />
      </LocaleProvider>,
    );
    const inFont = (paragraph: Element) =>
      [...paragraph.querySelectorAll<HTMLElement>("span[style]")]
        .filter((span) => span.style.fontFamily.includes("Enochian"))
        .map((span) => span.textContent);
    const paragraphs = [...container.querySelectorAll("p")];
    const holding = (text: string) =>
      paragraphs.find((p) => p.textContent?.includes(text)) as Element;
    const angel = holding("המלאך שלה הוא");
    expect(inFont(angel)).toEqual([displayName(pyramid.angel.spelling)]);
    const great = holding("המלאך הגדול שלה הוא");
    expect(inFont(great)).toEqual([
      displayName(pyramid.greatAngel.spelling),
      pyramid.greatAngel.unionLetter.letter,
    ]);
    // "Reversed" in Hebrew words, outside the letter's span.
    const colours = container.querySelector("[data-colours] p") as Element;
    expect(inFont(colours)).toEqual(["A"]);
    expect(colours.textContent).toContain("הפוכה");
  });
});
