import { JSDOM } from "jsdom";
import { resolveSitemap } from "next/dist/build/webpack/loaders/metadata/resolve-route-data";
import { describe, expect, it } from "vitest";
import { stillOf } from "@/app/enochian/tablets/stills/stills";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { indexableLocalizedPaths, publicAlternates } from "@/i18n/publications";
import { stillSitemapImages } from "@/seo/tablets";
import { componentPages } from "./components";
import { keyPages } from "./enochianKeys";
import { entityPages } from "./entities";
import { hallPages } from "./halls";
import { lenainPages } from "./lenain";
import { PUBLIC_PAGES } from "./pages";

describe("sitemap", () => {
  const urls = sitemap().map((entry) => entry.url);

  it("lists every public and entity page once, as its canonical", () => {
    expect(urls).toHaveLength(
      Object.keys(PUBLIC_PAGES).length +
        entityPages().length +
        lenainPages().length +
        keyPages().length +
        hallPages().length +
        11 +
        componentPages().length +
        indexableLocalizedPaths().length,
    );
    expect(urls).toContain("https://magick.ly/open-source/components");
    expect(urls).toContain(
      "https://magick.ly/open-source/components/tree-of-life",
    );
    expect(urls).toContain("https://magick.ly/gd/halls/zelator-1");
    expect(urls).toContain("https://magick.ly/gd/halls");
    expect(urls).toContain("https://magick.ly/gd/halls/editor");
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls[0]).toBe("https://magick.ly");
    expect(urls).toContain("https://magick.ly/gd/grade/0=0");
    expect(urls).toContain("https://magick.ly/kabbalah/sephirah/daat");
    expect(urls).toContain("https://magick.ly/kabbalah/path/9_10");
    expect(urls).toContain(
      "https://magick.ly/books/la-science-cabalistique/chapitre-6",
    );
    // Each of the nineteen Keys (plan 115).
    for (let n = 1; n <= 19; n++)
      expect(urls).toContain(`https://magick.ly/enochian/keys/${n}`);
  });

  it("leaves out private pages and query variants", () => {
    for (const url of urls) {
      expect(url).toMatch(/^https:\/\/magick\.ly(\/[^?#]*)?$/);
      // The temples guide under /help is public; the temple screens are not.
      expect(url).not.toMatch(
        /\/(admin|signin|upload|offline|chat\/train|gd\/components)\b|^https:\/\/magick\.ly\/temples\b/,
      );
    }
  });

  it("indexes current authoring and temple help but excludes retired syntax recovery", () => {
    expect(urls).toContain("https://magick.ly/help/ritual-pug");
    expect(urls).toContain("https://magick.ly/help/temples");
    expect(urls).not.toContain("https://magick.ly/help/ritual-text");
  });

  it("claims no change frequency, priority or modification date", () => {
    for (const entry of sitemap())
      expect(Object.keys(entry)).toEqual(
        /\/gd\/halls\/(?!editor$)[^/]+$|\/kabbalah\/angel\/[^/]+$|\/astrology\/kamea\/(?!sigils$)[^/]+$|\/astrology\/(?:intelligence|spirit)\/[^/]+$|\/enochian\/tablets\/(?!pyramids$)[^/]+$/.test(
          entry.url,
        ) ||
          // The pyramids' page lists Fire's still once it is captured.
          entry.url.startsWith("https://magick.ly/gd/officers") ||
          (entry.url.endsWith("/enochian/tablets/pyramids") && stillOf("fire"))
          ? ["url", "images"]
          : publicAlternates(new URL(entry.url).pathname)
            ? ["url", "alternates"]
            : ["url"],
      );
  });

  it("lists each hall's PNG and SVG, absolute and safe to write unescaped", () => {
    const halls = sitemap().filter(
      (entry) => entry.images && entry.url.includes("/gd/halls/"),
    );
    expect(halls).toHaveLength(14);
    expect(halls[1]).toEqual({
      url: "https://magick.ly/gd/halls/zelator-1",
      images: [
        "https://magick.ly/gd/halls/zelator-1/golden-dawn-zelator-1-temple.png",
        "https://magick.ly/gd/halls/zelator-1/golden-dawn-zelator-1-temple.svg",
      ],
    });
    for (const entry of halls)
      for (const image of entry.images ?? [])
        expect(image).toMatch(
          /^https:\/\/magick\.ly\/(gd\/halls|pics\/neophyte)\/[a-z0-9/.-]+$/,
        );
  });

  it("lists each angel's sigils, the band's PNG first (plan 096, decision 4)", () => {
    const angels = sitemap().filter((entry) =>
      entry.url.includes("/kabbalah/angel/"),
    );
    expect(angels).toHaveLength(72);
    const page = "https://magick.ly/kabbalah/angel/vehuiah";
    expect(angels[0]).toEqual({
      url: page,
      images: [
        `${page}/vehuiah-rose-cross-sigil-band.png`,
        `${page}/vehuiah-rose-cross-sigil-band.svg`,
        `${page}/vehuiah-rose-cross-sigil-bare.png`,
        `${page}/vehuiah-rose-cross-sigil-bare.svg`,
        // The rose's, plan 088's files.
        `${page}/vehuiah-rose-cross-sigil.png`,
        `${page}/vehuiah-rose-cross-sigil.svg`,
        `${page}/vehuiah-rose-cross-sigil-talisman.png`,
        `${page}/vehuiah-rose-cross-sigil-talisman.svg`,
      ],
    });
    for (const entry of angels) {
      const page = entry.url;
      expect(entry.images).toEqual(
        ["-band.png", "-band.svg", "-bare.png", "-bare.svg", ".png", ".svg"]
          .concat(["-talisman.png", "-talisman.svg"])
          .map(
            (end) => `${page}/${page.split("/").at(-1)}-rose-cross-sigil${end}`,
          ),
      );
      for (const image of entry.images ?? [])
        expect(image).toMatch(
          /^https:\/\/magick\.ly\/kabbalah\/angel\/[a-z0-9-]+\/[a-z0-9-]+\.(?:png|svg)$/,
        );
    }
    // The pyramids page (plan 104) holds Fire's 3D still once captured.
    expect(sitemap().filter((entry) => entry.images)).toHaveLength(
      14 + 72 + 7 + 16 + 5 + 12 + (stillOf("fire") ? 1 : 0),
    );
  });

  it("lists each kamea's square, the PNG then the SVG (plan 093, K4)", () => {
    const kameas = sitemap().filter((entry) =>
      /\/astrology\/kamea\/(?!sigils$)[^/]+$/.test(entry.url),
    );
    expect(kameas.map((entry) => entry.url)).toEqual(
      ["saturn", "jupiter", "mars", "sol", "venus", "mercury", "luna"].map(
        (planet) => `https://magick.ly/astrology/kamea/${planet}`,
      ),
    );
    expect(kameas[3]).toEqual({
      url: "https://magick.ly/astrology/kamea/sol",
      images: [
        "https://magick.ly/astrology/kamea/sol/kamea-of-the-sun-magic-square.png",
        "https://magick.ly/astrology/kamea/sol/kamea-of-the-sun-magic-square.svg",
      ],
    });
    // The hub and the generator have no image files of their own.
    for (const path of ["/astrology/kamea", "/astrology/kamea/sigils"])
      expect(
        sitemap().find((entry) => entry.url === `https://magick.ly${path}`),
      ).toEqual({ url: `https://magick.ly${path}` });
  });

  it("lists each tablet's four images, the PNGs first (plan 100)", () => {
    const tablets = sitemap().filter((entry) =>
      /\/enochian\/tablets\/(?!pyramids$)[^/]+$/.test(entry.url),
    );
    expect(tablets.map((entry) => entry.url)).toEqual(
      ["earth", "air", "water", "fire", "union"].map(
        (id) => `https://magick.ly/enochian/tablets/${id}`,
      ),
    );
    const page = "https://magick.ly/enochian/tablets/fire";
    // Its 3D still after them, once captured (plan 104).
    const still = stillOf("fire");
    expect(tablets[3]).toEqual({
      url: page,
      images: [
        `${page}/enochian-fire-tablet.png`,
        `${page}/enochian-fire-tablet-pyramids.png`,
        `${page}/enochian-fire-tablet.svg`,
        `${page}/enochian-fire-tablet-pyramids.svg`,
        ...(still ? [`https://magick.ly${still.path}`] : []),
      ],
    });
    // The pyramids' page: Fire's light still alone, never the dark one.
    expect(
      sitemap().find(
        (entry) => entry.url === "https://magick.ly/enochian/tablets/pyramids",
      ),
    ).toEqual({
      url: "https://magick.ly/enochian/tablets/pyramids",
      ...(still && { images: [`https://magick.ly${still.path}`] }),
    });
    expect(JSON.stringify(sitemap())).not.toContain("-3d-dark");
    expect(tablets[4]?.images?.[0]).toBe(
      "https://magick.ly/enochian/tablets/union/enochian-tablet-of-union.png",
    );
    // The tool has no image files of its own.
    expect(
      sitemap().find(
        (entry) => entry.url === "https://magick.ly/enochian/tablets",
      ),
    ).toEqual({ url: "https://magick.ly/enochian/tablets" });
  });

  it("lists each planetary name's sigil, the PNG then the SVG (plan 093, K4)", () => {
    const names = sitemap().filter((entry) =>
      /\/astrology\/(?:intelligence|spirit)\//.test(entry.url),
    );
    expect(names).toHaveLength(16);
    expect(names[1]).toEqual({
      url: "https://magick.ly/astrology/spirit/zazel",
      images: [
        "https://magick.ly/astrology/spirit/zazel/sigil-of-zazel.png",
        "https://magick.ly/astrology/spirit/zazel/sigil-of-zazel.svg",
      ],
    });
  });

  it("writes XML that parses, with the image namespace", () => {
    const xml = resolveSitemap(sitemap());
    const { DOMParser } = new JSDOM().window;
    const document = new DOMParser().parseFromString(xml, "application/xml");
    expect(document.getElementsByTagName("parsererror")).toHaveLength(0);
    const urls = document.getElementsByTagName("url");
    expect(urls).toHaveLength(sitemap().length);
    const images = document.getElementsByTagNameNS(
      "http://www.google.com/schemas/sitemap-image/1.1",
      "loc",
    );
    // The kameas' and the tablets' come first, with the public pages; then
    // the angels' and the planetary names', with the entity pages; then
    // the halls'. With the 3D stills (plan 104), each tablet's on its own
    // page and Fire's on the pyramids page too.
    const stills = stillSitemapImages().length;
    expect(images).toHaveLength(14 + 20 + 576 + 32 + 28 + stills + 15);
    expect(images[0].textContent).toBe(
      "https://magick.ly/astrology/kamea/saturn/kamea-of-saturn-magic-square.png",
    );
    expect(images[14].textContent).toBe(
      "https://magick.ly/enochian/tablets/earth/enochian-earth-tablet.png",
    );
    // The tablets' pages and the pyramids page hold the stills too.
    const tablets = 14 + 20 + stills + 1; // The officers hub adds its group portrait.
    expect(images[tablets].textContent).toBe(
      "https://magick.ly/kabbalah/angel/vehuiah/vehuiah-rose-cross-sigil-band.png",
    );
    expect(images[tablets + 576].textContent).toBe(
      "https://magick.ly/astrology/intelligence/agiel/sigil-of-agiel.png",
    );
    expect(images[tablets + 576 + 32 + 11].textContent).toBe(
      "https://magick.ly/gd/halls/neophyte/golden-dawn-neophyte-temple.png",
    );
  });
});

describe("robots", () => {
  it("keeps APIs out of the crawl except the public renderers", () => {
    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: ["/", "/api/render/", "/api/treeOfLife"],
        disallow: ["/api/", "/chat/api/"],
      },
      sitemap: "https://magick.ly/sitemap.xml",
    });
  });
});
