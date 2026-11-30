/**
 * What the 3D view's browser probes share: where the site is, where a
 * probe's screenshots go, a way into the live view, and the report.
 *
 * - `PROBE_URL`: the site's origin, default `http://127.0.0.1:3500`
 *   (127.0.0.1 rather than localhost, whose cookies other checkouts'
 *   servers share).
 * - `PROBE_OUT`: the folder for screenshots, default
 *   `output/three-probes` (ignored by git), each probe in its own.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

export { launch, sleep } from "./cdp.mjs";

/** The site's origin and this probe's screenshot folder. */
export function setup(name) {
  const base = (process.env.PROBE_URL ?? "http://127.0.0.1:3500").replace(
    /\/$/,
    "",
  );
  const out = path.resolve(
    process.env.PROBE_OUT ?? "output/three-probes",
    name,
  );
  mkdirSync(out, { recursive: true });
  return { base, out };
}

/** The tool's 3D view of Fire, as plans 105 to 109 probed it. */
export const TOOL_3D = "/enochian/tablets?tablet=fire&pyramids=1&3d=1";

/**
 * An expression for the page: the live view's `{ live, scene, camera }`
 * (`live` holding `viewer`, `orbit` and `tablet`), found through React's
 * fiber on the view's box, so nothing ships for the probes. It reads
 * `Tablet3D`'s hooks by their shapes: a ref whose `current` has a
 * `viewer`, and the state holding `scene` and `camera`. The view is
 * found by its `aria-roledescription`, "3D view" in the English
 * interface the probes use. Null until drawn.
 */
export const FIBER = `(() => {
  const el = document.querySelector('[aria-roledescription="3D view"]');
  if (!el) return null;
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  let fiber = el[key];
  const found = {};
  while (fiber && !(found.live && found.scene)) {
    for (let hook = fiber.memoizedState; hook && typeof hook === 'object' && 'next' in hook; hook = hook.next) {
      const v = hook.memoizedState;
      if (v && v.current && v.current.viewer) found.live = v.current;
      if (Array.isArray(v) && v[0] && v[0].scene && v[0].camera) found.scene = v[0];
      if (v && v.scene && v.camera) found.scene = v;
    }
    fiber = fiber.return;
  }
  return found.live && found.live.orbit && found.scene ? { live: found.live, ...found.scene } : null;
})()`;

/**
 * Prints "n/m passed" and each check, `ok` or `FAIL`, and sets the exit
 * code: 1 if any failed or none ran.
 */
export function report(results, tag = "") {
  const failed = results.filter((result) => !result.ok);
  console.log(
    `${tag ? `${tag}: ` : ""}${results.length - failed.length}/${results.length} passed`,
  );
  for (const result of results)
    console.log(
      `  ${result.ok ? "ok  " : "FAIL"} ${result.name}${result.detail ? ` — ${result.detail}` : ""}`,
    );
  process.exitCode = failed.length > 0 || results.length === 0 ? 1 : 0;
}
