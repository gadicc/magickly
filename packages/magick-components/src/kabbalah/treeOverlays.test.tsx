import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { TreeOfLife, TreeOfLifeSvg, type TreeSerpent } from "./TreeOfLife.tsx";
import { SerpentBoard, TreeFigure } from "./treeOfLifeFigure.tsx";

describe("the Tree's overlays", () => {
  it("leaves the bare Tree unchanged and switches the Sword independently", () => {
    expect(renderToStaticMarkup(<TreeOfLife id="t" />)).toBe(
      renderToStaticMarkup(<TreeOfLife id="t" sword={false} />),
    );
    const plain = renderToStaticMarkup(<TreeFigure />);
    expect(plain).not.toMatch(/data-(serpent|sword)|polyline|id=|<text/);
    const flash = renderToStaticMarkup(<TreeFigure flash />);
    expect(flash).toContain("<polyline");
    expect(flash).not.toContain("data-sword");
    const sword = renderToStaticMarkup(<TreeOfLifeSvg id="t" sword />);
    expect(sword).toContain('data-sword="flaming"');
    expect(sword).not.toContain("data-serpent");
  });

  it("keeps the Tree's ids local and all its labels and links usable", () => {
    const trees = renderToStaticMarkup(
      <>
        <TreeOfLife
          serpent="regardie"
          sword
          letterAttr="hebrew"
          field="name.he"
          showDaat
          pathHref={(p) => "/" + p.id}
        />
        <TreeOfLife serpent="zigmund" colorScale="king" labels={["Crown"]} />
      </>,
    );
    const ids = Array.from(trees.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(trees.match(/<a xlink:href=|<a id=/g)).toHaveLength(44);
    expect(trees).toContain("דעת");
    expect(trees).toContain("Crown");
    expect(
      trees.match(/data-serpent="\w+" pointer-events="none"/g),
    ).toHaveLength(1);
    expect(trees.match(/data-sword=/g)).toHaveLength(1);
  });

  it("flips the whole drawing and omits incompatible coils", () => {
    const tree = renderToStaticMarkup(
      <TreeOfLifeSvg id="reverse" flip serpent="regardie" sword />,
    );
    expect(tree).toContain("svg#reverse { transform: rotateY(180deg) }");
    expect(tree).toContain('data-serpent="regardie"');
    expect(tree).toContain("data-sword");
    for (const props of [
      { showDaat: true },
      { letterAttr: "hebrew" as const },
    ]) {
      expect(
        renderToStaticMarkup(<TreeOfLife {...props} serpent="regardie" />),
      ).not.toContain("data-serpent");
    }
  });

  it("draws a fixed 1937 hall board with both names, sphere numbers and the 22 letters", () => {
    const drawing = renderToStaticMarkup(<SerpentBoard />);
    expect(drawing).toContain('data-serpent="regardie"');
    expect(drawing).not.toMatch(/data-sword| id=|<style/);
    expect(drawing).toContain(">מלכות</text>");
    expect(drawing).toContain(">Malchut</text>");
    expect(drawing).toContain(">10</text>");
    const letters = Array.from(
      drawing.matchAll(/>([א-ת])<\/text>/g),
      (m) => m[1],
    );
    expect(letters.sort().join("")).toBe("אבגדהוזחטיכלמנסעפצקרשת");
  });

  it("rejects a misspelled source instead of silently drawing the other plate", () => {
    expect(() =>
      renderToStaticMarkup(<TreeOfLife serpent={"other" as TreeSerpent} />),
    ).toThrow(/Unknown serpent/);
  });

  it.each(["regardie", "zigmund"] as const)(
    "weaves the %s strand on the correct side of each band",
    async (serpent) => {
      // A single unit per pixel with x=0 on the middle pillar. Read the
      // actual exported drawing, away from antialiased edges and lettering.
      const markup = renderToStaticMarkup(
        <TreeFigure width={341} height={598} serpent={serpent} />,
      );
      const pixels = await sharp(Buffer.from(markup))
        .ensureAlpha()
        .raw()
        .toBuffer();
      const inFront = (x: number, y: number) => {
        const offset = 4 * (341 * y + 170 + x);
        return pixels[offset + 1] > pixels[offset] + 20;
      };
      const early = serpent === "regardie";
      expect(inFront(0, 493), "Tav").toBe(early);
      expect(inFront(-48, 399), "Resh").toBe(early);
      expect(inFront(46, 402), "Tsadi inbound").toBe(false);
      expect(inFront(73, 389), "Tsadi outbound").toBe(true);
      expect(inFront(47, 363), "Peh").toBe(early);
      expect(inFront(-69, 338), "Ayin inbound").toBe(false);
      expect(inFront(-45, 325), "Ayin outbound").toBe(true);
      expect(inFront(0, 345), "Samekh").toBe(true);
      expect(inFront(43, 322), "Nun").toBe(true);
      expect(inFront(-67, 260), "Lamed").toBe(true);
      expect(inFront(60, 235), "Tet").toBe(true);
      expect(inFront(0, 205), "Gimel").toBe(false);
      expect(inFront(62, 192), "Heh inbound").toBe(!early);
      expect(inFront(84, 151), "Heh outbound").toBe(early);
      expect(inFront(0, 106), "Dalet").toBe(early);
      for (const x of [-111, 111])
        for (let y = 150; y <= 190; y++)
          expect(inFront(x, y), "stays inside Het and Vav").toBe(false);
    },
  );
});
