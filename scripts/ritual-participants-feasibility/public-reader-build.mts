import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

/** Fingerprint the actual pinned Next reader/runtime artifacts, not an argv label. */
export function nativePublicBuild(root: string) {
  const build = resolve(root, ".next");
  const id = readFileSync(`${build}/BUILD_ID`, "utf8").trim();
  assert(id);
  const manifestBytes = readFileSync(`${build}/server/app-paths-manifest.json`);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const pagePath = manifest["/(reader)/doc/[_id]/page"];
  assert.equal(pagePath, "app/(reader)/doc/[_id]/page.js");
  const page = resolve(build, "server", pagePath);
  const pageBytes = readFileSync(page);
  const source = pageBytes.toString("utf8");
  const webpack = /\brequire\(["']([^"']*\/webpack-runtime\.js)["']\)/.exec(
    source,
  );
  const turbo = /\brequire\(["']([^"']*\/\[turbopack\]_runtime\.js)["']\)/.exec(
    source,
  );
  assert(
    Boolean(webpack) !== Boolean(turbo),
    "Unrecognized or ambiguous installed Next runtime fingerprint",
  );
  const runtime = resolve(dirname(page), (webpack ?? turbo)![1]);
  assert(runtime.startsWith(resolve(build, "server") + "/"));
  const sha = (value: Uint8Array) =>
    createHash("sha256").update(value).digest("hex");
  return {
    id,
    engine: webpack ? "webpack" : "turbopack",
    appPathsManifestSha256: sha(manifestBytes),
    readerPage: { path: relative(build, page), sha256: sha(pageBytes) },
    runtime: {
      path: relative(build, runtime),
      sha256: sha(readFileSync(runtime)),
    },
  };
}

/** Pinned App Router root metadata in real Flight, without evaluating any code. */
export function nativeFlightBuildId(flight: string): string {
  const root = flight.split("\n").find((line) => line.startsWith("0:"));
  assert(root, "Missing real Flight root model");
  const model = JSON.parse(root.slice(2));
  assert(
    typeof model.b === "string" && model.b.length > 0,
    "Missing served Next build ID",
  );
  return model.b;
}
