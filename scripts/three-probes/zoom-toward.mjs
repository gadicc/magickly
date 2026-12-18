// Plan 105's browser checks: zoom toward a corner by wheel and by pinch,
// back out to home, the buttons, and the full window at four shapes.
// usage: PROBE_URL=http://127.0.0.1:3500 node scripts/three-probes/zoom-toward.mjs
import { writeFileSync } from "node:fs";
import { FIBER, launch, report, setup, sleep, TOOL_3D } from "./lib.mjs";

const { base, out: OUT } = setup("zoom-toward");

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const page = `${base}${TOOL_3D}`;
const open = async (w, h, mobile, dpr = 1) => {
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: dpr,
    mobile,
  });
  await c.send("Emulation.setTouchEmulationEnabled", {
    enabled: mobile,
    maxTouchPoints: mobile ? 5 : 1,
  });
  await c.send("Page.navigate", { url: page });
  await c.waitFor(
    `!!document.querySelector('[aria-roledescription="3D view"] canvas') && !document.body.innerText.includes('Loading the 3D view')`,
    120000,
  );
  await sleep(1500);
};
// Check real hit areas and wrapping, including the full window's Close.
const toolbar = async (action) => {
  const buttons = await c.evaluate(`(() => {
    const scope = ${action === "Close" ? "document.querySelector('[role=dialog]:has(canvas)')" : "document"};
    const row = scope.querySelector('button[aria-label="${action}"]').parentElement;
    return [...row.querySelectorAll("button")].map(b => {
      const { top, width, height } = b.getBoundingClientRect();
      return {top, width, height};
    });
  })()`);
  check(
    `${action} and the five other camera controls fit one touch row`,
    buttons.length === 6 &&
      buttons.every(
        (b) => b.top === buttons[0].top && b.width >= 44 && b.height >= 44,
      ),
    JSON.stringify(buttons),
  );
};
const state = () =>
  c.evaluate(
    `(() => { const f = ${FIBER}; const o = f.live.orbit, v = o.view, t = o.target; return { a: +v.azimuth.toFixed(4), e: +v.elevation.toFixed(4), z: +v.zoom.toFixed(4), tx: +t.x.toFixed(3), tz: +t.z.toFixed(3) }; })()`,
  );
const box = () =>
  c.evaluate(
    `(() => { const r = document.querySelector('[aria-roledescription="3D view"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`,
  );
const shot = async (name, clip) => {
  const area = clip && {
    x: clip.x,
    y: clip.y,
    width: clip.width ?? clip.w,
    height: clip.height ?? clip.h,
    scale: 1,
  };
  const { data } = await c.send(
    "Page.captureScreenshot",
    area ? { clip: area } : {},
  );
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, "base64"));
};
// The screen point of a world point, through the live camera.
const project = (x, y, z) =>
  c.evaluate(
    `(() => { const f = ${FIBER}; const cam = f.camera; const v = cam.position.clone().set(${x}, ${y}, ${z}).project(cam); const r = f.live.viewer.renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; })()`,
  );
const wheel = async (x, y, dy, modifiers = 2, n = 1) => {
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  for (let i = 0; i < n; i++) {
    await c.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x,
      y,
      deltaX: 0,
      deltaY: dy,
      modifiers,
    });
    await sleep(30);
  }
  await sleep(200);
};
try {
  // 1. Desktop: Ctrl and the wheel toward a corner pyramid until it fills the view.
  await open(1440, 900, false);
  await c.evaluate(
    `(() => { const v = document.querySelector('[aria-roledescription="3D view"]'); window.scrollTo(0, v.getBoundingClientRect().top + scrollY - 70); return true; })()`,
  );
  await sleep(500);
  const home = await state();
  let b = await box();
  await shot("1440-home", b);
  // The near-left corner square's top, about (−5.5, 0.25, 6).
  const corner = [-4.5, 0.25, 5];
  let [px, py] = await project(...corner);
  await wheel(px, py, -100);
  const first = await state();
  check(
    "a mouse notch magnifies by about ten percent",
    home.z / first.z > 1.09 && home.z / first.z < 1.11,
    JSON.stringify(first),
  );
  await wheel(px, py, -100, 2, 29);
  const zoomed = await state();
  const [qx, qy] = await project(...corner);
  check(
    "Ctrl+wheel zooms deep toward the corner",
    zoomed.z < 0.2 && zoomed.tx < -2.5,
    JSON.stringify(zoomed),
  );
  check(
    "the corner stays under the cursor",
    Math.hypot(qx - px, qy - py) < 3,
    `moved ${Math.hypot(qx - px, qy - py).toFixed(2)} px`,
  );
  await shot("1440-corner-zoomed", b);
  // Turn about it with the buttons, by mouse.
  const turnClockwise = await c.evaluate(
    `(() => { const btn = document.querySelector('button[aria-label="Turn clockwise"]'); const r = btn.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, Math.round(r.width), Math.round(r.height)]; })()`,
  );
  for (const type of ["mousePressed", "mouseReleased"])
    await c.send("Input.dispatchMouseEvent", {
      type,
      x: turnClockwise[0],
      y: turnClockwise[1],
      button: "left",
      clickCount: 1,
    });
  await sleep(300);
  const turned = await state();
  check(
    "the Turn clockwise button turns about the zoomed point",
    turned.a !== zoomed.a &&
      Math.abs(turned.tx - zoomed.tx) < 0.05 &&
      Math.abs(turned.tz - zoomed.tz) < 0.05,
    JSON.stringify(turned),
  );
  check(
    "buttons are at least 24 px with a mouse",
    turnClockwise[2] >= 24 && turnClockwise[3] >= 24,
    `${turnClockwise[2]}x${turnClockwise[3]}`,
  );
  await shot("1440-corner-turned", b);
  // Back out with the wheel elsewhere, past zoom 1: centred again.
  b = await box();
  await wheel(b.x + b.w * 0.8, b.y + b.h * 0.2, 100, 2, 40);
  const out = await state();
  await c.evaluate(`(${FIBER}).live.orbit.reset(); true`);
  await sleep(200);
  const reset = await state();
  check(
    "zooming back out ends centred",
    out.z >= 1 &&
      Math.abs(
        out.tx -
          (await (async () => {
            await c.evaluate(
              `(() => { const o = (${FIBER}).live.orbit; o.set({ azimuth: ${out.a}, elevation: ${out.e}, zoom: ${out.z} }); return true; })()`,
            );
            return (await state()).tx;
          })()),
      ) < 0.01,
    JSON.stringify(out),
  );
  check(
    "Reset returns home",
    reset.a === home.a &&
      reset.e === home.e &&
      reset.z === home.z &&
      reset.tx === home.tx &&
      reset.tz === home.tz,
    JSON.stringify(reset),
  );
  // The + and − buttons, by mouse, from a fresh page at home.
  await open(1440, 900, false);
  await c.evaluate(
    `(() => { const v = document.querySelector('[aria-roledescription="3D view"]'); window.scrollTo(0, v.getBoundingClientRect().top + scrollY - 70); return true; })()`,
  );
  await sleep(500);
  b = await box();
  const click = async (label) => {
    const p = await c.evaluate(
      `(() => { const r = document.querySelector('button[aria-label="${label}"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
    for (const type of ["mousePressed", "mouseReleased"])
      await c.send("Input.dispatchMouseEvent", {
        type,
        x: p[0],
        y: p[1],
        button: "left",
        clickCount: 1,
      });
    await sleep(250);
  };
  await click("Zoom in");
  const zin = await state();
  await click("Zoom out");
  const zout = await state();
  check(
    "Zoom in and Zoom out buttons",
    zin.z < home.z && Math.abs(zout.z - home.z) < 0.001,
    `${home.z} -> ${zin.z} -> ${zout.z}`,
  );
  await shot("1440-row", {
    x: b.x - 8,
    y: b.y + b.h - 40,
    width: b.w + 16,
    height: 120,
  });

  // 2. Phone: a pinch toward a corner, and the row's targets.
  await open(375, 800, true, 2);
  await c.evaluate(
    `(() => { const v = document.querySelector('[aria-roledescription="3D view"]'); window.scrollTo(0, v.getBoundingClientRect().top + scrollY - 70); return true; })()`,
  );
  await sleep(500);
  b = await box();
  await shot("375-home-row", {
    x: 0,
    y: b.y - 8,
    width: 375,
    height: b.h + 150,
  });
  [px, py] = await project(5.5, 0.25, 6);
  const tp = (pts) => pts.map(([x, y], id) => ({ x, y, id }));
  for (let round = 0; round < 3; round++) {
    await c.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: tp([
        [px - 15, py],
        [px + 15, py],
      ]),
    });
    for (let s = 1; s <= 10; s++) {
      await c.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: tp([
          [px - 15 - 6 * s, py],
          [px + 15 + 6 * s, py],
        ]),
      });
      await sleep(16);
    }
    await c.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await sleep(200);
    [px, py] = await project(5.5, 0.25, 6);
  }
  const pinched = await state();
  check(
    "a pinch zooms toward the fingers",
    pinched.z < 0.5 && pinched.tx > 1,
    JSON.stringify(pinched),
  );
  await shot("375-pinched", { x: b.x, y: b.y, width: b.w, height: b.h });
  const target = await c.evaluate(
    `(() => { const r = document.querySelector('button[aria-label="Zoom in"]').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()`,
  );
  check(
    "buttons are 44 px on touch",
    target[0] >= 44 && target[1] >= 44,
    target.join("x"),
  );
  for (const scheme of ["dark"]) {
    await c.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    await open(320, 700, true, 2);
    await c.evaluate(
      `(() => { const v = document.querySelector('[aria-roledescription="3D view"]'); window.scrollTo(0, v.getBoundingClientRect().top + scrollY - 70); return true; })()`,
    );
    await sleep(400);
    b = await box();
    await shot(`320-${scheme}-row`, {
      x: 0,
      y: b.y - 8,
      width: 320,
      height: b.h + 160,
    });
    const sideways = await c.evaluate(
      `document.documentElement.scrollWidth > innerWidth`,
    );
    check(`no sideways scroll at 320 (${scheme})`, !sideways);
    await toolbar("Full screen");
    await c.evaluate(
      `document.querySelector('button[aria-label="Full screen"]').click(); true`,
    );
    await c.waitFor(`!!document.querySelector('[role="dialog"] canvas')`);
    await sleep(500);
    await toolbar("Close");
  }
  await c.send("Emulation.setEmulatedMedia", { features: [] });

  // 3. The full window at four shapes: the tablet whole, nothing over it.
  for (const [w, h, mobile] of [
    [1200, 640, false],
    [1440, 900, false],
    [800, 1000, false],
    [812, 375, true],
  ]) {
    await open(w, h, mobile, mobile ? 2 : 1);
    await c.evaluate(
      `[...document.querySelectorAll('button')].find(x => /full screen/i.test(x.textContent)).click(); true`,
    );
    await sleep(1500);
    await shot(`full-${w}x${h}`);
    const layout = await c.evaluate(
      `(() => { const d = [...document.querySelectorAll('[role="dialog"]')].find(x => x.querySelector('canvas')); const cv = d.querySelector('canvas').getBoundingClientRect(); const over = [...d.querySelectorAll('button, p')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.bottom > cv.top + 1 && r.top < cv.bottom - 1 && r.right > cv.left && r.left < cv.right; }).map(e => e.textContent || e.getAttribute('aria-label')); return { canvas: [Math.round(cv.width), Math.round(cv.height)], over }; })()`,
    );
    check(
      `full window ${w}x${h}: nothing over the tablet`,
      layout.over.length === 0,
      JSON.stringify(layout),
    );
  }
} catch (error) {
  check("script", false, String(error).slice(0, 400));
} finally {
  c.close();
  c.proc.kill();
}
report(results);
