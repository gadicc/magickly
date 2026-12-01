/**
 * Draws the `/enochian` hub's tile images from the drawings in
 * `src/app/enochian/tiles/art.tsx`, into `src/app/enochian/tiles/img/`,
 * and writes `images.ts` beside it, which imports them for the page. Run
 * it again when a drawing, or the data one shows, changes, then look at
 * every image and commit them with `images.ts`:
 *
 *   pnpm enochian:tiles
 *
 * Each drawing is server-rendered here with React and the site's own MUI
 * theme, its scheme set as the site sets it (a `light` or `dark` class on
 * `<html>`), then shot in headless Chromium over the DevTools protocol
 * (`scripts/docs-screenshots/browser.mts`; `CHROMIUM` names another
 * binary) and encoded as WebP with sharp, lossless or lossy, whichever is
 * smaller: flat interface drawings and small text come out smaller
 * lossless, the chalk and the tablets lossy. No dev server and no
 * network: the page is a file, its fonts the repository's own.
 *
 * Every drawing is made at the three widths and two densities
 * `src/ui/tileImages.ts` gives, in each scheme it follows.
 */
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = join(root, "src/app/enochian/tiles");
const imgDir = join(outDir, "img");

/** Every CSS module the drawings import; its classes are left unhashed. */
const cssModules = new Set<string>();

registerHooks({
  resolve(specifier, context, next) {
    // The marker's empty module, as under the react-server condition.
    if (specifier === "server-only")
      return next(specifier, { ...context, conditions: ["react-server"] });
    // Next compiles `next/font/local` away. Here each font is a plain
    // family name, which the page declares itself (`FACES`).
    if (specifier === "next/font/local")
      return { url: "enochian-tiles:font", shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === "enochian-tiles:font")
      return {
        format: "module",
        shortCircuit: true,
        source: `export default function localFont(options) {
          const src = JSON.stringify(options.src);
          const family = src.includes("enochian") ? "Enochian Tile" : src.includes("Roboto") ? "Roboto" : "serif";
          return { className: "", style: { fontFamily: family } };
        }`,
      };
    if (url.endsWith(".module.css")) {
      cssModules.add(url);
      return {
        format: "module",
        shortCircuit: true,
        source: `export default new Proxy({}, { get: (_, name) => typeof name === "string" && name !== "then" ? name : undefined });`,
      };
    }
    return next(url, context);
  },
});

const { default: sharp } = await import("sharp");
const { createElement } = await import("react");
const { renderToString } = await import("react-dom/server");
const { ThemeProvider } = await import("@mui/material/styles");
const { default: theme } = await import("@/theme");
const { TILE_ARTWORK } = await import("@/app/enochian/tiles/art");
const { TILE_HEIGHT, TILE_IMAGE_WIDTHS } = await import("@/ui/tileImages");
const { tileImageFile } = await import("@/ui/tileImageFiles");
const { Browser } = await import("../docs-screenshots/browser.mts");

type Scheme = "light" | "dark";
type Width = keyof typeof TILE_IMAGE_WIDTHS;
const WIDTHS = Object.keys(TILE_IMAGE_WIDTHS) as Width[];
const DENSITIES = [1, 2] as const;

/** The lossy encoding's quality, unless a drawing gives its own. */
const QUALITY = 82;

const fileUrl = (path: string) => pathToFileURL(join(root, path)).href;

/** The faces the drawings use, from the repository's own files. */
const FACES = `
@font-face { font-family: Roboto; font-weight: 300 700; src: url(${fileUrl("src/fonts/roboto/Roboto-latin.woff2")}) format("woff2"); }
@font-face { font-family: "Enochian Tile"; src: url(${fileUrl("src/fonts/enochian/enochian-webfont.woff2")}) format("woff2"); }
@font-face { font-family: "Noto Serif"; font-style: italic; src: url(${fileUrl("public/fonts/NotoSerif-Italic-latin1.woff2")}) format("woff2"); }
`;

/** The CSS modules' rules, `:global(x)` as plain `x`, as their classes are. */
const moduleCss = () =>
  [...cssModules]
    .map((url) =>
      readFileSync(fileURLToPath(url), "utf8").replace(
        /:global\(([^)]*)\)/g,
        "$1",
      ),
    )
    .join("\n");

/** One page per scheme: every drawing at each width, one under another. */
function page(scheme: Scheme) {
  const body = renderToString(
    createElement(
      ThemeProvider,
      { theme },
      TILE_ARTWORK.flatMap(({ name, Art }) =>
        WIDTHS.map((width) =>
          createElement(
            "div",
            {
              key: `${name}-${width}`,
              id: `${name}-${width}`,
              className: "tile",
              style: {
                width: TILE_IMAGE_WIDTHS[width].width,
                height: TILE_HEIGHT,
              },
            },
            createElement(Art),
          ),
        ),
      ),
    ),
  );
  return `<!doctype html><html lang="en" class="${scheme}"><head><meta charset="utf-8">
<style>${FACES}${moduleCss()}
html, body { margin: 0; background: transparent; }
body { font-family: Roboto, sans-serif; }
.tile { position: relative; overflow: hidden; margin-bottom: 20px; }
</style></head><body>${body}</body></html>`;
}

/** The smaller of the drawing's lossless and lossy WebP. */
async function encode(png: Buffer, quality: number) {
  const [lossless, lossy] = await Promise.all([
    sharp(png).webp({ lossless: true, effort: 6 }).toBuffer(),
    sharp(png).webp({ quality, alphaQuality: 90, effort: 6 }).toBuffer(),
  ]);
  return lossless.length <= lossy.length ? lossless : lossy;
}

// The images are drawn into a scratch directory and replace the committed
// ones only once every one is made, so a failed run leaves those alone.
const scratch = join(tmpdir(), `enochian-tiles-${process.pid}`);
const drawn = join(scratch, "img");
mkdirSync(drawn, { recursive: true });

const browser = await Browser.launch(process.env.CHROMIUM ?? "chromium");
try {
  // A transparent page, for a drawing on a transparent ground.
  await browser.send("Emulation.setDefaultBackgroundColorOverride", {
    color: { r: 0, g: 0, b: 0, a: 0 },
  });
  for (const scheme of ["light", "dark"] as const) {
    const html = join(scratch, `${scheme}.html`);
    writeFileSync(html, page(scheme));
    for (const density of DENSITIES) {
      await browser.viewport(600, 900, false, density);
      await browser.goto(pathToFileURL(html).href);
      await browser.evaluate("document.fonts.ready.then(() => true)");
      for (const { name, schemes, quality = QUALITY } of TILE_ARTWORK) {
        if (!schemes.includes(scheme)) continue;
        for (const width of WIDTHS) {
          const box = await browser.evaluate<{ x: number; y: number }>(
            `(() => { const r = document.getElementById(${JSON.stringify(`${name}-${width}`)}).getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; })()`,
          );
          const { data } = await browser.send<{ data: string }>(
            "Page.captureScreenshot",
            {
              format: "png",
              captureBeyondViewport: true,
              clip: {
                ...box,
                width: TILE_IMAGE_WIDTHS[width].width,
                height: TILE_HEIGHT,
                scale: 1,
              },
            },
          );
          writeFileSync(
            join(drawn, tileImageFile(name, scheme, width, density)),
            await encode(Buffer.from(data, "base64"), quality),
          );
        }
      }
    }
  }
  rmSync(imgDir, { recursive: true, force: true });
  cpSync(drawn, imgDir, { recursive: true });
} finally {
  await browser.close();
  rmSync(scratch, { recursive: true, force: true });
}

/** An image's variable in `images.ts`: `oration-dark-wide@2x` → `orationDarkWide2x`. */
const ident = (name: string, scheme: Scheme, width: Width, density: number) =>
  `${name}${scheme[0].toUpperCase()}${scheme.slice(1)}${width[0].toUpperCase()}${width.slice(1)}${density}x`;

const imports: string[] = [];
const entries: string[] = [];
for (const { name, schemes } of TILE_ARTWORK) {
  const sizes = schemes.map((scheme) => {
    const widths = WIDTHS.map((width) => {
      const [x1, x2] = DENSITIES.map((density) => {
        const id = ident(name, scheme, width, density);
        imports.push(
          `import ${id} from "./img/${tileImageFile(name, scheme, width, density)}";`,
        );
        return id;
      });
      return `${width}: { x1: ${x1}, x2: ${x2} }`;
    });
    return `    ${scheme}: {\n      ${widths.join(",\n      ")},\n    },`;
  });
  entries.push(`  ${name}: {\n${sizes.join("\n")}\n  },`);
}
writeFileSync(
  join(outDir, "images.ts"),
  [
    "// Written by scripts/enochian-tiles/render.mts (`pnpm enochian:tiles`).",
    'import type { TileImages } from "@/ui/tileImages";',
    ...imports.sort(),
    "",
    "/** Each tile's images, by scheme, width (`TILE_IMAGE_WIDTHS`) and density. */",
    "export const TILE_IMAGES = {",
    ...entries,
    "} satisfies Record<string, TileImages>;",
    "",
  ].join("\n"),
);

let total = 0;
for (const file of readdirSync(imgDir).sort()) {
  const { size } = statSync(join(imgDir, file));
  total += size;
  console.log(`${size}\t${file}`);
}
console.log(`${total}\ttotal`);
