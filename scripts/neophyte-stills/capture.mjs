// Run with node --import tsx scripts/neophyte-stills/capture.mjs after pnpm data:build.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hallPreset } from "magick-components/gd/hall/presets";
import { build } from "vite";
import { offices } from "../../src/app/gd/officers/offices.ts";
import {
  groupPortrait,
  hallViews,
  portrait,
  stillRoot,
} from "../../src/app/gd/officers/stills.ts";
import { GD_HALLS } from "../../src/render/contracts/gdHall.ts";
import { launch } from "../three-probes/cdp.mjs";
import { fingerprint, recordPath } from "./fingerprint.ts";

const paths = new Map(offices.map((o) => [o.role, portrait(o.role)]));
paths.set("chief-officers", groupPortrait);
paths.set("east", hallViews[0].path);
paths.set("west", hallViews[1].path);
paths.set("altar", hallViews[2].path);
const art = Object.fromEntries(
  readdirSync("public/hall-art")
    .filter((f) => f.endsWith(".svg"))
    .map((f) => [
      "/hall-art/" + f,
      "data:image/svg+xml;base64," +
        readFileSync("public/hall-art/" + f).toString("base64"),
    ]),
);
const previews = {};
for (const { slug, preset } of GD_HALLS) {
  if (slug === "neophyte") continue;
  previews[slug] = hallPreset(preset).hall;
  paths.set(slug, "/hall-art/amber/" + slug + ".webp");
}
for (const file of readdirSync("public/hall-panels")) {
  if (file.endsWith(".webp"))
    art["/hall-panels/" + file] =
      "data:image/webp;base64," +
      readFileSync("public/hall-panels/" + file).toString("base64");
}
// Tablets use the rendered panels, so no Next font loader is needed.
const result = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "warn",
  publicDir: false,
  plugins: [
    {
      name: "font",
      resolveId(id) {
        if (id === "@/fonts/enochian") return "\0no-tablet";
      },
      load(id) {
        if (id === "\0no-tablet") return "export default {style:{}}";
      },
    },
  ],
  build: {
    write: false,
    lib: {
      entry: "scripts/neophyte-stills/scene.mjs",
      formats: ["iife"],
      name: "Stills",
    },
  },
});
const c = await launch();
try {
  await c.evaluate(
    (Array.isArray(result) ? result[0] : result).output[0].code + "\ntrue",
  );
  const input = {
    keys: [...paths.keys()],
    hall: hallPreset("neophyte").hall,
    art,
    previews,
  };
  const frames = await c.evaluate(
    "Stills.capture(" + JSON.stringify(input) + ")",
  );
  mkdirSync("public/hall-art/amber", { recursive: true });
  mkdirSync("public" + stillRoot, { recursive: true });
  for (const [name, path] of paths) {
    const bytes = Buffer.from(frames[name], "base64");
    if (bytes.toString("ascii", 8, 12) !== "WEBP") throw Error("Expected WebP");
    writeFileSync("public" + path, bytes);
    console.log(path, bytes.length);
  }
  writeFileSync(recordPath, JSON.stringify(fingerprint(), null, 2) + "\n");
} finally {
  c.close();
  c.proc.kill();
}
