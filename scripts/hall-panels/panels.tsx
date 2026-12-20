import { readFileSync } from "node:fs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import Tablet from "magick-components/enochian/Tablet";
import {
  type HallNode,
  hallRoot,
  resolveHall,
} from "magick-components/gd/hall";
import { hallArtKey } from "magick-components/gd/hall/editor";
import { HALL_PRESETS } from "magick-components/gd/hall/presets";
import { Lamen } from "magick-components/gd/Lamen";
import TableOfShewbread from "magick-components/gd/TableOfShewbread";
import tablets, { tabletVersion } from "magick-data/enochian/tablets";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { pyramidSides } from "@/app/enochian/tablets/pyramidSides";
import { MARKS_SHEET } from "@/app/enochian/tablets/three/marksSheet.generated";
import { tabletModel } from "@/app/enochian/tablets/three/model";
import { pyramidGeometry } from "@/app/enochian/tablets/three/pyramidGeometry";
import { bareHallFonts, hallImageArt } from "@/render/gdHallImage";

/** Only the original drawings used as panels, altar emblems or worn badges. */
function stem(node: HallNode) {
  switch (node.type) {
    case "shewbread":
      return node.type;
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
  ["board", 960],
  ["tablet", 1536],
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
  const id = key + ":" + art.variant(node);
  // The whole 2D symbol fits within the ring of loaves. Keep its original
  // coordinates, Hebrew text paths and zodiac order, changing only the finish.
  // The outer stroke ends at 40.175. Leave room for the dark edge at 40.6.
  if (key === "shewbread") {
    const svg = renderToStaticMarkup(
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="1280"
        height="1280"
        viewBox="-41 -41 82 82"
      >
        <circle r="40.6" fill="#1c2735" />
        <g fontFamily="Frank Ruhl Libre" fill="#f7dc9d">
          <svg x="-50" y="-50" width="100" height="100" viewBox="0 0 100 100">
            <TableOfShewbread />
          </svg>
        </g>
      </svg>,
    )
      .replaceAll('"black"', '"#f7dc9d"')
      .replaceAll('"white"', '"#1c2735"');
    return { id, ratio, svg };
  }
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
  return { id, ratio, svg: bareHallFonts(svg) };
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

/** Only the chosen alternative is requested, and only after a visit.
 * Keep the original tablet textures as the default. */
export function tabletVariants() {
  const variants = new Map<string, string>();
  for (const tablet of ["air", "earth", "fire", "water", "union"]) {
    const union = tablet === "union";
    const w = union ? 124 : 210,
      h = union ? 104 : 297;
    for (const variant of ["latin", "pyramids", "pyramids-latin"]) {
      const pyramids = variant.startsWith("pyramids");
      const scale = (pyramids ? 2048 : 1536) / Math.max(w, h);
      const svg = renderToStaticMarkup(
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width={Math.round(w * scale)}
          height={Math.round(h * scale)}
          viewBox={`0 0 ${w} ${h}`}
          fontFamily="Noto Serif"
        >
          <rect
            width={w}
            height={h}
            fill="white"
            stroke="black"
            strokeWidth={2}
          />
          <Tablet
            tablet={tablet}
            width={w}
            height={h}
            label={false}
            pyramids={pyramids}
            pyramidSymbols="outward"
            enochianStyle={
              variant.endsWith("latin") ? undefined : { fontFamily: "Enochian" }
            }
          />
        </svg>,
      );
      variants.set(`tablet-${tablet}-${variant}`, svg);
    }
  }
  return variants;
}

const fontBuffers = [
  "NotoSerif-Italic-latin1.ttf",
  "FrankRuhlLibre-Bold-letters.ttf",
  "EnochianPlain.ttf",
].map((name) => readFileSync(`assets/fonts/${name}`));

// The letters-only subset lacks the mappiq. Supply the same fallback
// faces as the symbol export, only for the table.
const tableFonts = [
  ...fontBuffers,
  ...[
    "public/fonts/NotoSansHebrew-Regular.ttf",
    "public/fonts/NotoSansSymbols-Regular.ttf",
    "public/fonts/NotoSansSymbols2-Regular.ttf",
    "assets/fonts/NotoEmoji-Variable.ttf",
  ].map((f) => readFileSync(f)),
];
const latinFonts = [
  readFileSync("assets/fonts/NotoSerif-Regular-latin1.ttf"),
  ...fontBuffers,
];
let ready: Promise<void> | undefined;

/** Use the same bundled faces and rasterizer as the hall image export. */
export async function panelTexture(name: string, svg: string) {
  ready ??= initWasm(
    readFileSync("node_modules/@resvg/resvg-wasm/index_bg.wasm"),
  );
  await ready;
  const renderer = new Resvg(svg, {
    font: {
      fontBuffers:
        name === "shewbread"
          ? tableFonts
          : name.endsWith("-latin")
            ? latinFonts
            : fontBuffers,
    },
  });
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

/** Bake one unit square from the dedicated viewer. The hall needs only
 * its triangle vertices, never the rules, mark sheet or picking code. */
export function reliefTemplate() {
  const view = tabletVersion(tablets.earth, "gd")!;
  const model = tabletModel(view, pyramidSides(view), MARKS_SHEET);
  const first = { ...model.pyramids[0], row: 0, column: 0 };
  const { positions, index } = pyramidGeometry(
    { ...model, columns: 1, rows: 1, pyramids: [first] },
    MARKS_SHEET,
  );
  return Array.from(index, (i) =>
    Array.from(
      positions.slice(i * 3, i * 3 + 3),
      (value) => Math.round(value * 6e5) / 6e5,
    ),
  );
}
