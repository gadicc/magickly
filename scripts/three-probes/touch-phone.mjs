// Plan 103's browser checks: phone emulation, real touch events over CDP.
// usage: PROBE_URL=… node scripts/three-probes/touch-phone.mjs [width=375] [light|dark] [rtl]

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import { FIBER, launch, report, setup, sleep, TOOL_3D } from "./lib.mjs";

const { base, out: OUT } = setup("touch-phone");
const [width, scheme, rtl] = [
  Number(process.argv[2] ?? 375),
  process.argv[3] ?? "light",
  process.argv[4] === "rtl",
];
const tag = `${width}-${scheme}${rtl ? "-rtl" : ""}`;
const c = await launch();
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
};
try {
  await c.send("Page.enable");
  await c.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 800,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await c.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 5,
  });
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  await c.send("Page.navigate", { url: `${base}${TOOL_3D}` });
  await c.waitFor(
    `!!document.querySelector('[aria-roledescription="3D view"] canvas') && !document.body.innerText.includes('Loading the 3D view')`,
  );
  await sleep(1500);
  if (rtl) await c.evaluate(`document.documentElement.dir = "rtl"; true`);
  // Bring the view to the top of the screen, below the app bar.
  await c.evaluate(
    `(() => { const v = document.querySelector('[aria-roledescription="3D view"]'); window.scrollTo(0, v.getBoundingClientRect().top + scrollY - 70); })()`,
  );
  await sleep(800);
  const rect = async () =>
    c.evaluate(
      `(() => { const r = document.querySelector('[aria-roledescription="3D view"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`,
    );
  const shot = async (name) => {
    const r = await rect();
    const { data } = await c.send("Page.captureScreenshot", {
      clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 },
    });
    writeFileSync(`${OUT}/${tag}-${name}.png`, Buffer.from(data, "base64"));
    return createHash("sha256").update(data).digest("hex");
  };
  const orbitView = () =>
    c.evaluate(
      `(() => { const f = ${FIBER}; const v = f.live.orbit.view; return { a: +v.azimuth.toFixed(4), e: +v.elevation.toFixed(4), z: +v.zoom.toFixed(4) }; })()`,
    );
  const same = (p, q) => p.a === q.a && p.e === q.e && p.z === q.z;
  const state = () =>
    c.evaluate(
      `({ y: Math.round(scrollY), scale: visualViewport.scale, cover: !!document.querySelector('[class*="view3dCover"]'), coverText: document.querySelector('[class*="view3dCover"]')?.innerText ?? null })`,
    );
  const touch = (type, points) =>
    c.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const gesture = async (from, to, steps = 12) => {
    await touch("touchStart", from);
    for (let s = 1; s <= steps; s++) {
      await touch(
        "touchMove",
        from.map(([x, y], i) => [
          x + ((to[i][0] - x) * s) / steps,
          y + ((to[i][1] - y) * s) / steps,
        ]),
      );
      await sleep(16);
    }
    await touch("touchEnd", []);
    await sleep(300);
  };
  // Count cancelable touchmoves and pointercancels from here on.
  await c.evaluate(
    `(() => { window.__ev = { moves: 0, cancelable: 0, pcancel: 0 }; const v = document.querySelector('[aria-roledescription="3D view"]'); v.addEventListener('touchmove', e => { __ev.moves++; if (e.cancelable) __ev.cancelable++; }, { passive: true }); v.addEventListener('pointercancel', () => __ev.pcancel++); return true; })()`,
  );

  const home = await orbitView();
  await shot("0-home");
  let r = await rect();
  const mid = [r.x + r.w / 2, r.y + r.h / 2];
  // 1. One finger up the view: the page scrolls, the cover shows, the tablet is still.
  let before = await state();
  await gesture([mid], [[mid[0], mid[1] - 180]], 10);
  let after = await state();
  check(
    "one finger scrolls the page",
    after.y > before.y + 50,
    `scrollY ${before.y} -> ${after.y}`,
  );
  check(
    "one finger shows the touch cover",
    after.cover && /two fingers/i.test(after.coverText ?? ""),
    String(after.coverText),
  );
  await c
    .send("Page.captureScreenshot", {})
    .then(({ data }) =>
      writeFileSync(
        `${OUT}/${tag}-1-cover-page.png`,
        Buffer.from(data, "base64"),
      ),
    );
  await sleep(2300);
  check("the cover goes by itself", !(await state()).cover);
  await c.evaluate(`window.scrollTo(0, ${before.y}); true`);
  await sleep(500);
  check(
    "one finger did not turn the tablet",
    same(await orbitView(), home),
    JSON.stringify(await orbitView()),
  );

  // 2. Two fingers pinched apart, symmetric: zooms, the page stays.
  r = await rect();
  await c.evaluate(
    `__ev.moves = 0; __ev.cancelable = 0; __ev.pcancel = 0; true`,
  );
  before = await state();
  await gesture(
    [
      [mid[0] - 30, mid[1]],
      [mid[0] + 30, mid[1]],
    ],
    [
      [mid[0] - 110, mid[1]],
      [mid[0] + 110, mid[1]],
    ],
  );
  after = await state();
  let ev = await c.evaluate(`__ev`);
  await shot("2-pinched");
  const zoomed = await orbitView();
  check(
    "a pinch zooms the tablet, without turning it",
    zoomed.z < home.z && zoomed.a === home.a && zoomed.e === home.e,
    JSON.stringify(zoomed),
  );
  check(
    "a pinch leaves the page's zoom and scroll",
    after.scale === 1 && after.y === before.y,
    `scale ${after.scale}, y ${before.y}->${after.y}`,
  );
  check(
    "a pinch's touchmoves are cancelable, no pointercancel",
    ev.moves > 0 && ev.cancelable === ev.moves && ev.pcancel === 0,
    JSON.stringify(ev),
  );
  check("no cover for two fingers", !after.cover);

  // 2b. A one-sided pinch, one finger still: zooms, never turns.
  const p0 = await orbitView();
  await gesture(
    [
      [mid[0] - 50, mid[1]],
      [mid[0] + 10, mid[1]],
    ],
    [
      [mid[0] - 50, mid[1]],
      [mid[0] - 30, mid[1]],
    ],
  );
  const p1 = await orbitView();
  check(
    "a one-sided pinch zooms without turning",
    p1.z !== p0.z && p1.a === p0.a && p1.e === p0.e,
    `${JSON.stringify(p0)} -> ${JSON.stringify(p1)}`,
  );

  // 3. Two fingers dragged sideways and up: turns, the page stays.
  await c.evaluate(
    `__ev.moves = 0; __ev.cancelable = 0; __ev.pcancel = 0; true`,
  );
  before = await state();
  await gesture(
    [
      [mid[0] - 40, mid[1]],
      [mid[0] + 40, mid[1]],
    ],
    [
      [mid[0] + 60, mid[1] - 90],
      [mid[0] + 140, mid[1] - 90],
    ],
  );
  after = await state();
  ev = await c.evaluate(`__ev`);
  await shot("3-turned");
  const turned = await orbitView();
  check(
    "a two-finger drag turns and tilts the tablet",
    turned.a !== p1.a && turned.e !== p1.e,
    JSON.stringify(turned),
  );
  check(
    "a two-finger drag leaves the page",
    after.scale === 1 && after.y === before.y,
    `scale ${after.scale}, y ${before.y}->${after.y}`,
  );
  check(
    "its touchmoves are cancelable, no pointercancel",
    ev.cancelable === ev.moves && ev.pcancel === 0,
    JSON.stringify(ev),
  );

  // 4. Two down, one lifts, the other moves on: no scroll, no turn.
  before = await state();
  const pre = await orbitView();
  await touch("touchStart", [
    [mid[0] - 40, mid[1]],
    [mid[0] + 40, mid[1]],
  ]);
  await c.evaluate(
    `(() => { window.__pl = []; const cv = document.querySelector('[aria-roledescription="3D view"] canvas'); for (const t of ['pointerdown','pointerup','pointercancel','touchstart','touchend']) cv.addEventListener(t, e => __pl.push(t + ':' + (e.pointerId ?? e.targetTouches?.length)), { passive: true }); return true; })()`,
  );
  await touch("touchMove", [
    [mid[0] - 40, mid[1] + 1],
    [mid[0] + 40, mid[1] + 1],
  ]);
  console.log(
    "after the pair's move",
    JSON.stringify(await orbitView()),
    "was",
    JSON.stringify(pre),
  );
  // Lifting finger 1 (a touchEnd lists the points it releases).
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [{ x: mid[0] + 40, y: mid[1] + 1, id: 1 }],
  });
  console.log("after lifting one", (await c.evaluate(`__pl`)).join(" "));
  for (let s = 1; s <= 10; s++) {
    await c.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: mid[0] - 40, y: mid[1] - 15 * s, id: 0 }],
    });
    await sleep(16);
  }
  console.log(
    "after the lone finger's moves",
    JSON.stringify(await orbitView()),
  );
  await touch("touchEnd", []);
  await sleep(300);
  console.log("events", (await c.evaluate(`__pl`)).join(" "));
  after = await state();
  check(
    "the finger left does not scroll",
    after.y === before.y,
    `y ${before.y}->${after.y}`,
  );
  check(
    "the finger left does not turn",
    same(await orbitView(), pre),
    JSON.stringify(await orbitView()),
  );
  check("the finger left shows no cover", !after.cover);

  // 5. A tap chooses a square (the Names tab's live region speaks).
  await c.evaluate(
    `document.querySelector('[role="tabpanel"] [aria-live="polite"]').textContent = ""; true`,
  );
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: mid[0], y: mid[1], id: 0 }],
  });
  await sleep(60);
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await sleep(600);
  const live = await c.evaluate(
    `document.querySelector('[role="tabpanel"] [aria-live="polite"]').textContent`,
  );
  check("a tap chooses a square", live.length > 0, live.slice(0, 80));
  check("a tap shows no cover", !(await state()).cover);

  // 6. A pinch off the view zooms the page; then the view leaves pinches to the page.
  await c.evaluate(`window.scrollTo(0, 0); true`);
  await sleep(400);
  const head = await c.evaluate(
    `(() => { const r = document.querySelector('h1, header + * h1, main h1')?.getBoundingClientRect() ?? { x: 20, y: 120, width: 200, height: 30 }; return [r.x + Math.min(r.width, 300) / 2, r.y + r.height / 2 + 60]; })()`,
  );
  await gesture(
    [
      [head[0] - 20, head[1]],
      [head[0] + 20, head[1]],
    ],
    [
      [head[0] - 120, head[1]],
      [head[0] + 120, head[1]],
    ],
  );
  await sleep(500);
  const zoomedPage = await state();
  check(
    "a pinch off the view zooms the page",
    zoomedPage.scale > 1.05,
    `scale ${zoomedPage.scale}`,
  );
  const ta = await c.evaluate(
    `getComputedStyle(document.querySelector('[aria-roledescription="3D view"] canvas') ?? document.querySelector('[aria-roledescription="3D view"]')).touchAction + " / " + getComputedStyle(document.querySelector('[aria-roledescription="3D view"]')).touchAction`,
  );
  check(
    "while zoomed, the view lets the page pinch",
    /pinch-zoom|manipulation/.test(ta),
    ta,
  );
  // And a pinch on the view then zooms the page, not the tablet.
  const zv = await orbitView();
  const vr = await rect();
  const vm = [vr.x + vr.w / 2, vr.y + Math.min(vr.h, 300) / 2];
  await gesture(
    [
      [vm[0] - 120, vm[1]],
      [vm[0] + 120, vm[1]],
    ],
    [
      [vm[0] - 20, vm[1]],
      [vm[0] + 20, vm[1]],
    ],
  );
  await sleep(400);
  const after2 = await state();
  check(
    "while zoomed, a pinch on the view is the page's",
    same(await orbitView(), zv) && after2.scale !== zoomedPage.scale,
    `scale ${zoomedPage.scale}->${after2.scale}`,
  );
} catch (error) {
  check("script", false, String(error).slice(0, 300));
} finally {
  c.close();
  c.proc.kill();
}
report(results, tag);
