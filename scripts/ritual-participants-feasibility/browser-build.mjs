import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const rootRequire = createRequire(
  new URL("../../package.json", import.meta.url),
);
const { build } = createRequire(rootRequire.resolve("tsx"))("esbuild");
const out = new URL(
  "../../output/playwright/ritual-participants-probe/",
  import.meta.url,
);
await mkdir(out, { recursive: true });
const result = await build({
  entryPoints: [fileURLToPath(new URL("browser.mjs", import.meta.url))],
  outfile: fileURLToPath(new URL("probe.js", out)),
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  minify: true,
  metafile: true,
});
const bytes = await readFile(new URL("probe.js", out));
const production = await build({
  entryPoints: [
    fileURLToPath(new URL("production-browser.mjs", import.meta.url)),
  ],
  outfile: fileURLToPath(new URL("production.js", out)),
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  minify: true,
  metafile: true,
});
const productionBytes = await readFile(new URL("production.js", out));
const reader = await build({
  entryPoints: [fileURLToPath(new URL("reader-browser.mjs", import.meta.url))],
  outfile: fileURLToPath(new URL("reader.js", out)),
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  minify: true,
  metafile: true,
});
const readerBytes = await readFile(new URL("reader.js", out));
// Match Next's built-in browser assert shim used by the existing Pug editor.
const workerOptions = {
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  minify: true,
  alias: { assert: rootRequire.resolve("next/dist/compiled/assert") },
  define: { __dirname: '"/"', global: "globalThis" },
  inject: [fileURLToPath(new URL("browser-node-globals.mjs", import.meta.url))],
};
const sourceWorker = await build({
  ...workerOptions,
  entryPoints: [
    fileURLToPath(
      new URL("../../src/doc/ritualSourceV2.worker.ts", import.meta.url),
    ),
  ],
  outfile: fileURLToPath(new URL("source-worker.js", out)),
  metafile: true,
});
const sourceHost = await build({
  ...workerOptions,
  entryPoints: [
    fileURLToPath(new URL("source-worker-browser.mjs", import.meta.url)),
  ],
  outfile: fileURLToPath(new URL("source-worker-host.js", out)),
  metafile: true,
});
const parserInputs = Object.keys(sourceHost.metafile.inputs).filter((input) =>
  /ritualPugV2|pug-|messageformat/.test(input),
);
if (parserInputs.length)
  throw Error("Source parser leaked into the worker host proof");
const sourceWorkerBytes = await readFile(new URL("source-worker.js", out));
const sourceHostBytes = await readFile(new URL("source-worker-host.js", out));
await writeFile(
  new URL("index.html", out),
  '<!doctype html><meta charset="utf-8"><title>Ritual participant feasibility</title><h1>Synthetic participant probe</h1><script type="module" src="probe.js"></script><script type="module" src="production.js"></script><script type="module" src="reader.js"></script><script type="module" src="source-worker-host.js"></script>',
);
console.log(
  JSON.stringify(
    {
      directory: fileURLToPath(out),
      minifiedBytes: bytes.length,
      gzipBytes: gzipSync(bytes).length,
      inputs: Object.keys(result.metafile.inputs).length,
      production: {
        minifiedBytes: productionBytes.length,
        gzipBytes: gzipSync(productionBytes).length,
        inputs: Object.keys(production.metafile.inputs).length,
      },
      reader: {
        minifiedBytes: readerBytes.length,
        gzipBytes: gzipSync(readerBytes).length,
        inputs: Object.keys(reader.metafile.inputs).length,
      },
      sourceWorker: {
        minifiedBytes: sourceWorkerBytes.length,
        gzipBytes: gzipSync(sourceWorkerBytes).length,
        inputs: Object.keys(sourceWorker.metafile.inputs).length,
      },
      sourceHost: {
        minifiedBytes: sourceHostBytes.length,
        gzipBytes: gzipSync(sourceHostBytes).length,
        inputs: Object.keys(sourceHost.metafile.inputs).length,
        parserInputs: parserInputs.length,
      },
    },
    null,
    2,
  ),
);
