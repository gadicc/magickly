import { readFileSync } from "node:fs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import {
  type HallNode,
  hallRoot,
  resolveHall,
} from "magick-components/gd/hall";
import { hallArtKey } from "magick-components/gd/hall/editor";
import { HALL_PRESETS } from "magick-components/gd/hall/presets";
import { Lamen } from "magick-components/gd/Lamen";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { bareHallFonts, hallImageArt } from "@/render/gdHallImage";

/** Only the original drawings used as panels, altar emblems or worn badges. */
function stem(node: HallNode) {
  switch (node.type) {
    case "tablet":
      return `tablet-${node.element}`;
    case "board":
    case "card":
      return `${node.type}-${node.kind}`;
    case "hebrewLetter":
      return `hebrewLetter-${node.letter}`;
    case "tarotKey":
      return `tarotKey-${node.n}`;
    case "kamea":
    case "seal":
      return `${node.type}-${node.planet}`;
    case "officer":
      if (node.grade === "portal" || String(node.role).endsWith("Adept"))
        return `portal-${node.role}`;
      break;
    case "item":
      switch (node.kind) {
        case "pantacle":
        case "pentagram":
          return node.kind;
        case "lightning":
          return node.stroke ? `lightning-${node.stroke}` : "lightning";
        case "triangle":
          return `triangle-${node.dir ?? "up"}`;
        case "cross":
          return `cross-${node.form ?? "latin"}`;
      }
  }
}

// Acute joins and outlines extend beyond the layout box. Preserve
// their tips and the original aspect even on transparent textures.
const margins = new Map([
  ["item:pentagram", 1.2],
  ["item:triangle", 1.2],
  ["item:cross", 1.07],
  ["item:lightning", 1.28],
]);

// Reserve higher resolutions for small inscriptions and lettering.
const sizes = new Map([
  ["tablet", 768],
  ["kamea", 512],
  ["item:pantacle", 512],
  ["card", 384],
  ["tarotKey", 384],
]);

function drawing(node: HallNode) {
  const key = hallArtKey(node);
  const art = hallImageArt.get(key);
  if (art?.provenance.origin !== "original")
    throw new Error(`Missing original panel art: ${JSON.stringify(node)}`);
  const box = typeof art.box === "function" ? art.box(node) : art.box;
  const ratio = box.width / box.height;
  const margin = margins.get(key) ?? 1;
  const w = box.width * margin;
  const h = box.height * margin;
  const size = sizes.get(key) ?? 256;
  // A lamen's outer ring represents the collar, already on the figure.
  // Frame just the disc (radius 42 plus its stroke).
  const badge = node.type === "officer";
  const svg = renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={Math.round(size * Math.min(1, ratio))}
      height={Math.round(size * Math.min(1, 1 / ratio))}
      viewBox={badge ? "7 7 86 86" : `${-w / 2} ${-h / 2} ${w} ${h}`}
    >
      {badge ? (
        <Lamen
          officer={String(node.role)}
          grade="portal"
          width={100}
          height={100}
          ringStyle={{ fill: "none", stroke: "none" }}
        />
      ) : (
        <art.Component
          node={node}
          box={box}
          defId={(name) => `panel-${name}`}
        />
      )}
    </svg>,
  );
  return { id: key + ":" + art.variant(node), ratio, svg: bareHallFonts(svg) };
}

/** Collect the preset art, checking two distinct designs never share a file. */
export function panelSources() {
  const nodes = HALL_PRESETS.flatMap(({ hall }) =>
    resolveHall(hallRoot(hall), { art: hallImageArt }).objects.map(
      ({ node }) => node,
    ),
  );
  // The fifth cross form is only used in the editor.
  nodes.push({ type: "item", kind: "cross", form: "calvary" });
  const sources = new Map<string, ReturnType<typeof drawing>>();
  for (const node of nodes) {
    const name = stem(node);
    if (!name) continue;
    const panel = drawing(node);
    if (
      !/^[a-zA-Z0-9-]+$/.test(name) ||
      (sources.has(name) && sources.get(name)?.svg !== panel.svg)
    )
      throw new Error(`Invalid or ambiguous hall panel: ${name}`);
    sources.set(name, panel);
  }
  return sources;
}

const fontBuffers = [
  "NotoSerif-Italic-latin1.ttf",
  "FrankRuhlLibre-Bold-letters.ttf",
  "EnochianPlain.ttf",
].map((name) => readFileSync(`assets/fonts/${name}`));

let ready: Promise<void> | undefined;

/** Use the same bundled faces and rasterizer as the hall image export. */
export async function panelTexture(svg: string) {
  ready ??= initWasm(
    readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm"),
  );
  await ready;
  const renderer = new Resvg(svg, { font: { fontBuffers } });
  try {
    const image = renderer.render();
    try {
      return sharp(image.asPng()).webp({ lossless: true }).toBuffer();
    } finally {
      image.free();
    }
  } finally {
    renderer.free();
  }
}
