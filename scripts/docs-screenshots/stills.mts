/**
 * The `tablet-stills` shot (plan 104, design 7): the 3D view's stills,
 * captured from the real pyramids page, as `capture.mts` captures the
 * help pages' images. For each still `STILL_SHOTS` lists, it opens
 * `/enochian/tablets/pyramids?tablet=<id>` in a window whose one column
 * makes the view's box exactly the capture's width, chooses the dark
 * theme through the site's own setting where the still is dark, waits for
 * the view's first frame (`data-drawn`), clips the box (the renderer is
 * transparent, so the box's colour is behind the tablet), encodes it with
 * sharp at the recorded settings, and records each file's pixels, bytes,
 * hash, Chromium and fingerprint in `stills.json`. No sign-in, and the
 * page shows no data but the tablets'.
 *
 * Headless Chromium draws WebGL with SwiftShader, so no GPU is needed
 * (`STILL_FLAGS`). The fingerprint is computed here with the test's own
 * module (`fingerprint.ts`, loaded through tsx), so a still and its
 * fingerprint are made together.
 */
import { createHash } from "node:crypto";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { tsImport } from "tsx/esm/api";
import type { Browser } from "./browser.mts";

/** Chromium's software WebGL, for a machine or a CI without a GPU. */
export const STILL_FLAGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
] as const;

const here = dirname(fileURLToPath(import.meta.url));
const stillsDir = join(here, "../../src/app/enochian/tablets/stills");

/** The page's container's gutters either side, at the capture's width. */
const GUTTERS = 2 * 24;

type Registry =
  typeof import("../../src/app/enochian/tablets/stills/stills.ts");
type Fingerprints =
  typeof import("../../src/app/enochian/tablets/stills/fingerprint.ts");
type Still = import("../../src/app/enochian/tablets/stills/stills.ts").Still;

/** Chooses the site's Dark theme in its drawer, as a reader would. */
async function chooseDark(b: Browser, url: string) {
  await b.keepChosenScheme();
  await b.goto(url);
  await b.click('button[aria-label="menu"]');
  await b.waitFor(`!!document.querySelector('.MuiDrawer-paper')`);
  await b.click(".MuiDrawer-paper button", "Dark");
  await b.waitFor(`localStorage.getItem("mui-mode") === "dark"`);
}

/** Captures every still, writes the files and `stills.json`; returns the log. */
export async function captureStills(b: Browser, base: string) {
  const registry = (await tsImport(
    join(stillsDir, "stills.ts"),
    import.meta.url,
  )) as Registry;
  const fingerprints = (await tsImport(
    join(stillsDir, "fingerprint.ts"),
    import.meta.url,
  )) as Fingerprints;
  const { STILL_CAPTURE, STILL_SHOTS, stillName } = registry;
  const chromium = await b.version();
  const stills: Still[] = [];
  const log: string[] = [];
  for (const { tablet, theme } of STILL_SHOTS) {
    const box = fingerprints.stillBox(tablet);
    await b.viewport(box.width + GUTTERS, 900, false, STILL_CAPTURE.density);
    const url = `${base}/enochian/tablets/pyramids?tablet=${tablet}`;
    if (theme === "dark") await chooseDark(b, url);
    await b.goto(url);
    // The first frame drawn and the poster gone, then two more frames, so
    // that a frame the theme's ground asked for after it is on screen too.
    await b.waitFor(
      `!!document.querySelector('[data-drawn]') && !document.querySelector('[data-drawn] picture')`,
      120_000,
    );
    await b.evaluate(
      "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))",
    );
    const rect = await b.evaluate<{
      x: number;
      y: number;
      width: number;
      height: number;
      dark: boolean;
    }>(`(() => {
      document.querySelectorAll('nextjs-portal').forEach((e) => e.remove());
      window.scrollTo(0, 0);
      const r = document.querySelector('[data-drawn] [aria-roledescription]').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, dark: document.documentElement.classList.contains('dark') };
    })()`);
    if (Math.abs(rect.width - box.width) > 0.01)
      throw new Error(
        `${tablet}: the box is ${rect.width} px wide, not ${box.width}`,
      );
    if (rect.dark !== (theme === "dark"))
      throw new Error(`${tablet}: the page is not in the ${theme} theme`);
    const { data } = await b.send<{ data: string }>("Page.captureScreenshot", {
      format: "png",
      clip: {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        scale: 1,
      },
    });
    const webp = await sharp(Buffer.from(data, "base64"))
      .webp(STILL_CAPTURE.webp)
      .toBuffer();
    const { width = 0, height = 0 } = await sharp(webp).metadata();
    const file = stillName(tablet, theme);
    writeFileSync(join(stillsDir, file), webp);
    stills.push({
      tablet,
      theme,
      file,
      width,
      height,
      bytes: webp.length,
      sha256: createHash("sha256").update(webp).digest("hex"),
      fingerprint: fingerprints.stillFingerprint(tablet, theme),
      chromium,
    });
    log.push(`${file}: ${width} × ${height}, ${webp.length} bytes`);
    if (theme === "dark") await b.forceLightScheme();
  }
  // Only the stills just captured stay.
  for (const old of readdirSync(stillsDir))
    if (old.endsWith(".webp") && !stills.some((still) => still.file === old))
      rmSync(join(stillsDir, old));
  writeFileSync(
    join(stillsDir, "stills.json"),
    `${JSON.stringify({ capture: STILL_CAPTURE, stills }, null, 2)}\n`,
  );
  const total = stills.reduce((sum, still) => sum + still.bytes, 0);
  log.push(`total: ${total} bytes, ${chromium}`);
  return log;
}
