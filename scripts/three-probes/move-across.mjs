// Plan 106's browser checks on a production build: grabbing the ground by
// a right-drag and a Shift-drag at 1,440 px (the grabbed point's drift),
// W, A, S and D, a 15° turn after a move, a zoom out to the home framing,
// the menu, and a Shift-press with the page's text selected.
// usage: PROBE_URL=http://127.0.0.1:3500 node scripts/three-probes/move-across.mjs
import { writeFileSync } from "node:fs";
import { FIBER, launch, report, setup, sleep, TOOL_3D } from "./lib.mjs";

const { base, out: OUT } = setup("move-across");

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const page = `${base}${TOOL_3D}`;
const state = () =>
  c.evaluate(
    `(() => { const f = ${FIBER}; const o = f.live.orbit, v = o.view, t = o.target; return { a: v.azimuth, e: v.elevation, z: v.zoom, tx: t.x, tz: t.z, cx: f.camera.position.x, cy: f.camera.position.y, cz: f.camera.position.z }; })()`,
  );
// The ground (y = 0) under a client point, through the live camera.
const groundAt = (x, y) =>
  c.evaluate(
    `(() => { const f = ${FIBER}; const cam = f.camera; const r = f.live.viewer.renderer.domElement.getBoundingClientRect(); const v = cam.position.clone().set((${x} - r.left) / r.width * 2 - 1, (r.top - ${y}) / r.height * 2 + 1, 0.5).unproject(cam).sub(cam.position); const t = -cam.position.y / v.y; return [cam.position.x + v.x * t, 0, cam.position.z + v.z * t]; })()`,
  );
const project = ([x, y, z]) =>
  c.evaluate(
    `(() => { const f = ${FIBER}; const cam = f.camera; const v = cam.position.clone().set(${x}, ${y}, ${z}).project(cam); const r = f.live.viewer.renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; })()`,
  );
const box = () =>
  c.evaluate(
    `(() => { const r = document.querySelector('[aria-roledescription="3D view"] canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`,
  );
const mouse = (type, x, y, extra = {}) =>
  c.send("Input.dispatchMouseEvent", { type, x, y, ...extra });
const shot = async (name) => {
  const b = await box();
  const { data } = await c.send("Page.captureScreenshot", {
    clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 1 },
  });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, "base64"));
};
const open = async () => {
  await c.send("Page.navigate", { url: page });
  await c.waitFor(
    `!!document.querySelector('[aria-roledescription="3D view"] canvas') && !document.body.innerText.includes('Loading the 3D view')`,
    120000,
  );
  await sleep(1200);
  await c.evaluate(
    `(() => { const v = document.querySelector('[aria-roledescription="3D view"]'); window.scrollTo(0, v.getBoundingClientRect().top + scrollY - 70); return true; })()`,
  );
  await sleep(500);
};
/**
 * A grab from one point through steps to another, the mouse moved there
 * first; the grabbed ground's drift from the cursor after each move.
 */
const grab = async (
  { button, buttons, modifiers = 0 },
  from,
  to,
  steps = 20,
) => {
  await mouse("mouseMoved", ...from, { modifiers });
  await sleep(50);
  const held = await groundAt(...from);
  await mouse("mousePressed", ...from, {
    button,
    buttons,
    clickCount: 1,
    modifiers,
  });
  let worst = 0;
  for (let s = 1; s <= steps; s++) {
    const at = [
      from[0] + ((to[0] - from[0]) * s) / steps,
      from[1] + ((to[1] - from[1]) * s) / steps,
    ];
    await mouse("mouseMoved", ...at, { button, buttons, modifiers });
    await sleep(20);
    const [px, py] = await project(held);
    if (s > 1) worst = Math.max(worst, Math.hypot(px - at[0], py - at[1]));
  }
  await mouse("mouseReleased", ...to, {
    button,
    buttons: 0,
    clickCount: 1,
    modifiers,
  });
  await sleep(100);
  return worst;
};
const near = (p, q, within = 1e-6) =>
  Math.abs(p.tx - q.tx) < within && Math.abs(p.tz - q.tz) < within;
try {
  // Any service worker an earlier build left on this port goes first.
  await c.send("Storage.clearDataForOrigin", {
    origin: `${base}`,
    storageTypes: "all",
  });
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await open();
  const home = await state();
  let b = await box();
  await shot("1440-home");
  // Menu events, as the page sees them.
  await c.evaluate(
    `window.__menus = []; window.addEventListener("contextmenu", (e) => window.__menus.push({ on: e.target.tagName, prevented: e.defaultPrevented })); true`,
  );

  // 1. A right-drag across the tablet, then a Shift-drag back.
  const right = { button: "right", buttons: 2 };
  const shift = { button: "left", buttons: 1, modifiers: 8 };
  const p1 = [b.x + b.w * 0.62 + 0.37, b.y + b.h * 0.55 + 0.61];
  const p2 = [b.x + b.w * 0.38 + 0.13, b.y + b.h * 0.42 + 0.29];
  const driftRight = await grab(right, p1, p2);
  const afterRight = await state();
  check(
    "a right-drag keeps the grabbed ground under the cursor",
    driftRight < 1,
    `worst ${driftRight.toFixed(4)} px`,
  );
  check(
    "a right-drag moves the point looked at, not the turn or zoom",
    Math.hypot(afterRight.tx - home.tx, afterRight.tz - home.tz) > 1 &&
      afterRight.a === home.a &&
      afterRight.e === home.e &&
      afterRight.z === home.z,
    JSON.stringify(afterRight),
  );
  await shot("1440-right-dragged");
  const menus = await c.evaluate(`window.__menus.splice(0)`);
  check(
    "the right button's menu on the canvas is not shown",
    menus.length > 0 && menus.every((m) => m.prevented),
    JSON.stringify(menus),
  );
  const driftShift = await grab(
    shift,
    [b.x + b.w * 0.3 + 0.5, b.y + b.h * 0.6 + 0.25],
    [b.x + b.w * 0.55 + 0.75, b.y + b.h * 0.5 + 0.5],
  );
  check(
    "a Shift-drag keeps the grabbed ground under the cursor",
    driftShift < 1,
    `worst ${driftShift.toFixed(4)} px`,
  );
  // A page's menu elsewhere, after the drags: still the page's.
  const para = await c.evaluate(
    `(() => { const p = [...document.querySelectorAll('p, h1, h2, li')].find((e) => e.innerText.length > 20 && e.getBoundingClientRect().top > 0 && e.getBoundingClientRect().bottom < innerHeight && !e.closest('[aria-roledescription]')); if (!p) return null; const r = p.getBoundingClientRect(); return [r.x + 20, r.y + 8]; })()`,
  );
  if (para) {
    await mouse("mouseMoved", ...para);
    await mouse("mousePressed", ...para, {
      button: "right",
      buttons: 2,
      clickCount: 1,
    });
    await mouse("mouseReleased", ...para, {
      button: "right",
      buttons: 0,
      clickCount: 1,
    });
    await sleep(100);
    const page = await c.evaluate(`window.__menus.splice(0)`);
    check(
      "a right-click on the page's text after a right-drag keeps its menu",
      page.length === 1 && !page[0].prevented,
      JSON.stringify(page),
    );
  } else check("a paragraph in view for the page's menu", false);

  // 2. W, A, S and D with the view focused, along the way it faces.
  await c.evaluate(
    `document.querySelector('[aria-roledescription="3D view"]').focus(); true`,
  );
  const key = async (code, key, modifiers = 0) => {
    const base = {
      code,
      key,
      modifiers,
      windowsVirtualKeyCode: {
        KeyW: 87,
        KeyA: 65,
        KeyS: 83,
        KeyD: 68,
        ArrowUp: 38,
        ArrowLeft: 37,
        ArrowRight: 39,
        ArrowDown: 40,
        KeyQ: 81,
        KeyE: 69,
        KeyR: 82,
        KeyF: 70,
        PageUp: 33,
        PageDown: 34,
      }[code],
    };
    await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    await sleep(400);
  };
  const before = await state();
  await key("KeyW", "w");
  const afterW = await state();
  const [fx, fz] = [-Math.sin(before.a), -Math.cos(before.a)];
  const along = (afterW.tx - before.tx) * fx + (afterW.tz - before.tz) * fz;
  const sideways = Math.abs(
    (afterW.tx - before.tx) * fz - (afterW.tz - before.tz) * fx,
  );
  check(
    "W moves ahead along the way it faces",
    along > 0.3 && sideways < 1e-9 && afterW.a === before.a,
    `ahead ${along.toFixed(3)}, across ${sideways.toExponential(1)}`,
  );
  await key("KeyD", "d");
  const afterD = await state();
  const across =
    (afterD.tx - afterW.tx) * Math.cos(before.a) -
    (afterD.tz - afterW.tz) * Math.sin(before.a);
  check("D moves right", across > 0.3, `right ${across.toFixed(3)}`);
  await key("KeyS", "s");
  await key("KeyA", "a");
  const back = await state();
  check(
    "S and A undo W and D",
    near(back, before, 1e-6),
    JSON.stringify([back.tx - before.tx, back.tz - before.tz]),
  );
  await key("ArrowUp", "ArrowUp", 8);
  const shiftUp = await state();
  check(
    "Shift with ↑ moves as W does",
    Math.abs(shiftUp.tx - afterW.tx) < 1e-6 &&
      Math.abs(shiftUp.tz - afterW.tz) < 1e-6 &&
      shiftUp.e === before.e,
  );
  await key("ArrowDown", "ArrowDown", 8);
  // Plan 109: the plain arrows move too, and R and F tilt.
  await key("ArrowUp", "ArrowUp");
  const plainUp = await state();
  check(
    "↑ moves as W does",
    Math.abs(plainUp.tx - afterW.tx) < 1e-6 &&
      Math.abs(plainUp.tz - afterW.tz) < 1e-6 &&
      plainUp.e === before.e &&
      plainUp.a === before.a,
  );
  await key("ArrowDown", "ArrowDown");
  const r0 = await state();
  await key("KeyR", "r");
  const r1 = await state();
  await key("KeyF", "f");
  const r2 = await state();
  check(
    "R raises the view a step, F lowers it back, the point kept",
    Math.abs(r1.e - r0.e - Math.PI / 12) < 1e-9 &&
      Math.abs(r2.e - r0.e) < 1e-9 &&
      near(r1, r0, 1e-9),
    `Δe ${(((r1.e - r0.e) * 180) / Math.PI).toFixed(3)}°`,
  );

  // 3. A 15° turn after the move leaves the point looked at.
  const moved = await state();
  const turn = await c.evaluate(
    `(() => { const r = document.querySelector('button[aria-label="Turn clockwise"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
  );
  await mouse("mouseMoved", ...turn);
  await mouse("mousePressed", ...turn, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await mouse("mouseReleased", ...turn, {
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await sleep(250);
  const turned = await state();
  check(
    "a 15° turn after a move leaves the point looked at",
    Math.abs(turned.a - moved.a - Math.PI / 12) < 1e-9 &&
      near(turned, moved, 1e-9),
    `Δa ${(((turned.a - moved.a) * 180) / Math.PI).toFixed(3)}°, Δt ${Math.hypot(turned.tx - moved.tx, turned.tz - moved.tz).toExponential(1)}`,
  );
  await shot("1440-moved-turned");
  // Back round, then out with Ctrl and the wheel to the farthest: the
  // centre again, and at the fitted zoom the home framing.
  await c.evaluate(
    `document.querySelector('[aria-roledescription="3D view"]').focus(); true`,
  );
  // E turns the viewer right, the tablet anticlockwise: undoing the button's.
  await key("KeyE", "e");
  b = await box();
  const corner = [b.x + b.w * 0.5, b.y + b.h * 0.5];
  await mouse("mouseMoved", ...corner);
  const ways = [];
  for (let i = 0; i < 40; i++) {
    await c.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: corner[0],
      y: corner[1],
      deltaX: 0,
      deltaY: 40,
      modifiers: 2,
    });
    await sleep(25);
    const s = await state();
    ways.push(Math.hypot(s.tx - home.tx, s.tz - home.tz));
    if (s.z >= 2.5) break;
  }
  const far = await state();
  const eased = ways.filter((w) => w > 1e-6).length;
  check(
    "zooming out eases the point back to the centre at the farthest zoom",
    far.z === 2.5 &&
      ways.at(-1) < 1e-6 &&
      eased >= 2 &&
      ways.every((w, i) => i === 0 || w <= ways[i - 1] + 1e-3),
    `zoom ${far.z}, distances ${ways.map((w) => w.toFixed(2)).join(" ")}`,
  );
  await c.evaluate(`(${FIBER}).live.orbit.set({ zoom: 1 }); true`);
  await sleep(200);
  const fitted = await state();
  check(
    "and comes back to the home framing at the fitted zoom",
    Math.hypot(fitted.cx - home.cx, fitted.cy - home.cy, fitted.cz - home.cz) <
      1e-6,
    JSON.stringify({ fitted, home }),
  );
  await shot("1440-back-home");

  // 4. A Shift-press on the view with the page's text selected.
  await open();
  b = await box();
  const selected = await c.evaluate(
    `(() => { const p = [...document.querySelectorAll('p')].find((e) => e.innerText.length > 80 && !e.closest('[aria-roledescription]') && e.firstChild && e.firstChild.nodeType === 3); const range = document.createRange(); range.selectNodeContents(p.firstChild.nodeType === 3 ? p.firstChild : p); range.setEnd(range.startContainer, Math.min(20, range.startContainer.length ?? 1)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); return sel.toString(); })()`,
  );
  const at = [b.x + b.w * 0.5 + 0.5, b.y + b.h * 0.5 + 0.5];
  await mouse("mouseMoved", ...at, { modifiers: 8 });
  await mouse("mousePressed", ...at, {
    button: "left",
    buttons: 1,
    clickCount: 1,
    modifiers: 8,
  });
  await mouse("mouseReleased", ...at, {
    button: "left",
    buttons: 0,
    clickCount: 1,
    modifiers: 8,
  });
  await sleep(150);
  const after = await c.evaluate(
    `({ text: getSelection().toString(), focused: document.activeElement?.getAttribute('aria-roledescription') })`,
  );
  check(
    "a Shift-press on the view does not extend the page's selection",
    after.text === selected && selected.length > 0,
    JSON.stringify({ selected, after: after.text.slice(0, 60) }),
  );
  check(
    "and still focuses the view",
    after.focused === "3D view",
    String(after.focused),
  );
  const wide = await c.evaluate(
    `document.documentElement.scrollWidth > innerWidth`,
  );
  check("no sideways scroll at 1,440", !wide);
} catch (error) {
  check("script", false, String(error).slice(0, 400));
} finally {
  c.close();
  c.proc.kill();
}
report(results);
