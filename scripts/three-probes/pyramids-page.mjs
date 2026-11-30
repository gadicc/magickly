// Plan 104's browser checks: the pyramids page at its sizes.
// usage: PROBE_URL=http://127.0.0.1:3500 node scripts/three-probes/pyramids-page.mjs
import { writeFileSync } from "node:fs";
import { launch, report, setup, sleep } from "./lib.mjs";

const { base: origin, out: OUT } = setup("pyramids-page");

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const base = `${origin}/enochian/tablets/pyramids`;
const shotViewport = async (name) => {
  const { data } = await c.send("Page.captureScreenshot", {});
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, "base64"));
};
try {
  for (const [w, h, scheme, mobile] of [
    [320, 700, "light", true],
    [375, 812, "light", true],
    [375, 812, "dark", true],
    [768, 1024, "light", true],
    [1280, 720, "light", false],
    [1366, 768, "light", false],
    [1440, 900, "light", false],
    [1440, 900, "dark", false],
  ]) {
    const tag = `${w}x${h}-${scheme}`;
    await c.send("Emulation.setDeviceMetricsOverride", {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile,
    });
    await c.send("Emulation.setTouchEmulationEnabled", {
      enabled: mobile,
      maxTouchPoints: mobile ? 5 : 1,
    });
    await c.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    await c.send("Page.navigate", { url: base });
    await c.waitFor(`document.readyState === "complete"`, 60000);
    const early = await c.evaluate(
      `(() => { const img = document.querySelector('img[src*="pyramids-3d"]'); return { poster: !!img, alt: img?.alt ?? null }; })()`,
    );
    await c.waitFor(`!!document.querySelector('[data-drawn]')`, 120000);
    await sleep(1200);
    const lay = await c.evaluate(`(() => {
      const stage = document.querySelector('[data-drawn]');
      const box = stage.querySelector('[aria-roledescription="3D view"]') ?? stage;
      const r = box.getBoundingClientRect();
      const posterVisible = [...stage.querySelectorAll('img')].some(i => getComputedStyle(i).display !== 'none' && getComputedStyle(i).visibility !== 'hidden' && +getComputedStyle(i).opacity > 0.01);
      return { sideways: document.documentElement.scrollWidth > innerWidth, box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], posterVisible, h1: document.querySelector('main h1, h1')?.textContent };
    })()`);
    check(`${tag}: no sideways scroll`, !lay.sideways);
    check(
      `${tag}: poster in the server HTML, gone after the first frame`,
      early.poster && !lay.posterVisible,
      JSON.stringify({ early, posterVisible: lay.posterVisible }),
    );
    await shotViewport(`${tag}-top`);
    if (w >= 1200) {
      // The view sticks while the text scrolls, its row and hint on screen.
      await c.evaluate(`window.scrollBy(0, 1200); true`);
      await sleep(500);
      const stuck = await c.evaluate(
        `(() => { const stage = document.querySelector('[data-drawn]'); const r = stage.getBoundingClientRect(); const ctr = [...stage.querySelectorAll('button')].map(b => b.getBoundingClientRect().bottom); return { top: Math.round(r.top), bottom: Math.round(Math.max(r.bottom, ...ctr)), innerHeight }; })()`,
      );
      check(
        `${tag}: the view sticks, its controls on screen`,
        stuck.top >= 0 && stuck.top < 140 && stuck.bottom <= stuck.innerHeight,
        JSON.stringify(stuck),
      );
      await shotViewport(`${tag}-scrolled`);
    }
  }
  // The picker: Union writes ?tablet=union, Fire writes none.
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await c.send("Page.navigate", { url: base });
  await c.waitFor(`!!document.querySelector('[data-drawn]')`, 120000);
  await sleep(800);
  const pick = async (name) => {
    await c.evaluate(
      `[...document.querySelectorAll('[aria-label="Tablet"] button, [aria-label="Tablet"] a, [aria-label="Tablet"] [role=radio]')].find(b => b.textContent.trim() === ${JSON.stringify(name)}).click(); true`,
    );
    await sleep(1500);
    return c.evaluate(`location.search`);
  };
  const union = await pick("Union");
  check("the picker writes ?tablet=union", union === "?tablet=union", union);
  await shotViewport("1440-union");
  const fire = await pick("Fire");
  check("Fire writes no query", fire === "", JSON.stringify(fire));
  // A click on the tablet names a square with a link into the tool.
  const r = await c.evaluate(
    `(() => { const b = document.querySelector('[aria-roledescription="3D view"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height * 0.6]; })()`,
  );
  for (const type of ["mousePressed", "mouseReleased"])
    await c.send("Input.dispatchMouseEvent", {
      type,
      x: r[0],
      y: r[1],
      button: "left",
      clickCount: 1,
    });
  // The square's words come with the first tap: wait for them, up to 5 s.
  await c
    .waitFor(
      `!!document.querySelector('[data-drawn] [aria-live="polite"] a')`,
      5000,
    )
    .catch(() => {});
  const line = await c.evaluate(
    `(() => { const s = document.querySelector('[data-drawn] [aria-live="polite"]'); return { text: s?.textContent ?? null, link: s?.querySelector('a')?.getAttribute('href') ?? null }; })()`,
  );
  check(
    "a click names the square, linking into the tool",
    !!line.text &&
      /row/i.test(line.text) &&
      /tab=squares/.test(line.link ?? ""),
    JSON.stringify(line),
  );
  // An unknown tablet falls back to Fire.
  await c.send("Page.navigate", { url: `${base}?tablet=moon` });
  await c.waitFor(`!!document.querySelector('[data-drawn]')`, 120000);
  const pressed = await c.evaluate(
    `[...document.querySelectorAll('[aria-label="Tablet"] [aria-pressed="true"], [aria-label="Tablet"] [aria-checked="true"], [aria-label="Tablet"] .Mui-selected')].map(b => b.textContent.trim()).join(",")`,
  );
  check("an unknown tablet falls back to Fire", pressed === "Fire", pressed);
} catch (error) {
  check("script", false, String(error).slice(0, 400));
} finally {
  c.close();
  c.proc.kill();
}
report(results);
