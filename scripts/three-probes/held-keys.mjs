// Plan 107's browser checks on a production build, with plan 109's keys
// (W, A, S, D and the arrows move, Q and E turn, R and F or Page Up and
// Page Down tilt): a tap of each key is its step; W and Q held about a second go as far as their rates say; a
// step button held by mouse and by touch glides and its click steps
// nothing; the full window closed with W held stops it; frames are drawn
// only while something moves, none against a limit; reduced motion steps
// at once.
// usage: PROBE_URL=http://127.0.0.1:3500 node scripts/three-probes/held-keys.mjs
import { writeFileSync } from "node:fs";
import { FIBER, launch, report, setup, sleep, TOOL_3D } from "./lib.mjs";

const { base, out: OUT } = setup("held-keys");

// Frames drawn, counted by the renderer's clear (three clears once a
// frame), and the orbit's ticks, by wrapping its tick.
const COUNTERS = `(() => {
  window.__clears = 0;
  for (const proto of [WebGL2RenderingContext.prototype]) {
    const clear = proto.clear;
    proto.clear = function (...args) { window.__clears += 1; return clear.apply(this, args); };
  }
  window.__keys = [];
  for (const type of ["keydown", "keyup"])
    document.addEventListener(type, (e) => window.__keys.push({ type, code: e.code, repeat: e.repeat, at: performance.now() }), true);
  window.__menus = [];
  window.addEventListener("contextmenu", (e) => window.__menus.push({ on: e.target.tagName, prevented: e.defaultPrevented }));
})()`;
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const page = `${base}${TOOL_3D}`;
const state = () =>
  c.evaluate(`(() => { const f = ${FIBER}; const o = f.live.orbit, v = o.view, t = o.target, cam = f.camera;
    const width = 2 * cam.position.distanceTo(t) * Math.tan(cam.fov * Math.PI / 360) * cam.aspect;
    return { a: v.azimuth, e: v.elevation, z: v.zoom, tx: t.x, tz: t.z, width, clears: window.__clears }; })()`);
const box = () =>
  c.evaluate(
    `(() => { const r = document.querySelector('[aria-roledescription="3D view"] canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`,
  );
const center = (selector) =>
  c.evaluate(
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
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
const VK = {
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
  Equal: 187,
  Minus: 189,
  Digit0: 48,
  Escape: 27,
};
const keyEvent = (type, code, key, extra = {}) =>
  c.send("Input.dispatchKeyEvent", {
    type,
    code,
    key,
    windowsVirtualKeyCode: VK[code],
    ...extra,
  });
const tap = async (code, key, modifiers = 0) => {
  await keyEvent("rawKeyDown", code, key, { modifiers });
  await keyEvent("keyUp", code, key, { modifiers });
};
/**
 * A key held as a system holds it: down, then repeats every 33 ms from
 * 500 ms on, then up after `ms` (or never, with `up` false). The time it
 * was down, as the page saw it, in seconds.
 */
const hold = async (code, key, ms, { up = true, during } = {}) => {
  await c.evaluate("window.__keys = []; true");
  await keyEvent("rawKeyDown", code, key);
  const start = Date.now();
  let repeated = false;
  while (Date.now() - start < ms) {
    await sleep(33);
    if (Date.now() - start >= 500) {
      await keyEvent("rawKeyDown", code, key, { autoRepeat: true });
      repeated = true;
    }
    if (during) await during(Date.now() - start);
  }
  if (up) await keyEvent("keyUp", code, key);
  const keys = await c.evaluate(
    `window.__keys.filter((k) => k.code === ${JSON.stringify(code)})`,
  );
  const down = keys.find((k) => k.type === "keydown" && !k.repeat);
  const lifted = keys.find((k) => k.type === "keyup");
  return {
    from: down?.at,
    to: lifted?.at,
    seconds:
      lifted && down
        ? (lifted.at - down.at) / 1000
        : (Date.now() - start) / 1000,
    repeats: keys.filter((k) => k.repeat).length,
    repeated,
  };
};
/**
 * The way a glide at `rate` a second goes for a hold of `seconds`, after
 * the input delay and a frame's wait, easing in (τ 0.1 s), and its ease
 * out on release (τ 0.035 s, stopped under 1%).
 */
const glideWay = (rate, seconds, delay = 0.3) => {
  const t = Math.max(0, seconds - delay - 0.008);
  const speed = 1 - Math.exp(-t / 0.1);
  return rate * (t - 0.1 * speed + speed * 0.035);
};
const focusView = () =>
  c.evaluate(
    `document.querySelector('[aria-roledescription="3D view"]').focus(); true`,
  );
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
  await focusView();
  // The orbit's ticks (the page's own clock for held motion) and its steps.
  await c.evaluate(`(() => { const o = (${FIBER}).live.orbit; window.__ticks = []; window.__steps = 0;
    const tick = o.tick; o.tick = (dt) => { const going = tick(dt); window.__ticks.push({ at: performance.now(), dt, going, z: o.target.z, a: o.view.azimuth }); return going; };
    const step = o.step; o.step = (kind) => { window.__steps += 1; return step(kind); }; return true; })()`);
};
/** The orbit's own seconds of ticks between two page times. */
const tickedBetween = (from, to) =>
  c.evaluate(
    `window.__ticks.filter((t) => t.at > ${from} && t.at <= ${to}).reduce((s, t) => s + t.dt, 0)`,
  );
const set = (view) =>
  c.evaluate(`(${FIBER}).live.orbit.set(${JSON.stringify(view)}); true`);
const resetView = async () => {
  await focusView();
  await tap("Digit0", "0");
  await sleep(200);
};
const deg = (r) => (r * 180) / Math.PI;
try {
  await c.send("Storage.clearDataForOrigin", {
    origin: `${base}`,
    storageTypes: "all",
  });
  await c.send("Page.enable");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: COUNTERS });
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  await open();
  const smooth = await c.evaluate(
    `matchMedia("(prefers-reduced-motion: no-preference)").matches`,
  );
  check("motion is welcome here, so a step eases", smooth === true);
  const home = await state();

  // 1. A tap of each key is exactly its step, eased over a tenth of a second.
  const taps = [
    [
      "KeyW",
      "w",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    [
      "KeyD",
      "d",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    [
      "KeyS",
      "s",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    [
      "KeyA",
      "a",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    // Plan 109: the arrows move as W, A, S and D do.
    [
      "ArrowUp",
      "ArrowUp",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    [
      "ArrowRight",
      "ArrowRight",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    [
      "ArrowDown",
      "ArrowDown",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    [
      "ArrowLeft",
      "ArrowLeft",
      (b, a) => [Math.hypot(a.tx - b.tx, a.tz - b.tz) / b.width, 0.1],
    ],
    // E turns the viewer right, the tablet anticlockwise (azimuth down);
    // Q the other way, the "left" step (azimuth up).
    ["KeyE", "e", (b, a) => [b.a - a.a, Math.PI / 12]],
    ["KeyQ", "q", (b, a) => [a.a - b.a, Math.PI / 12]],
    // F lowers the view toward the horizon; R and Page Up raise it.
    ["KeyF", "f", (b, a) => [b.e - a.e, Math.PI / 12]],
    ["KeyR", "r", (b, a) => [a.e - b.e, Math.PI / 12]],
    ["PageDown", "PageDown", (b, a) => [b.e - a.e, Math.PI / 12]],
    ["PageUp", "PageUp", (b, a) => [a.e - b.e, Math.PI / 12]],
    ["Equal", "+", (b, a) => [b.z / a.z, 1.25]],
    ["Minus", "-", (b, a) => [a.z / b.z, 1.25]],
  ];
  const tapped = [];
  let midway = null;
  for (const [code, key, measure] of taps) {
    const before = await state();
    await c.evaluate("window.__ticks = []; true");
    await tap(code, key);
    await sleep(700);
    const after = await state();
    const [got, want] = measure(before, after);
    if (code === "KeyE") {
      const ticks = await c.evaluate("window.__ticks.map((t) => t.a)");
      const between = ticks.filter(
        (a) => a < before.a - 1e-6 && a > after.a + 1e-6,
      );
      midway = {
        frames: between.length,
        shares: between.map((a) => ((before.a - a) / want).toFixed(2)),
      };
    }
    tapped.push(`${key} ${got.toFixed(9)}/${want.toFixed(9)}`);
    check(
      `a tap of ${key} moves exactly its step`,
      Math.abs(got - want) < 1e-9,
      `${got} vs ${want}`,
    );
  }
  check(
    "and eases it in over frames, not at once",
    midway.frames >= 1,
    `${midway.frames} frames part of the way (${midway.shares.join(", ")} of E's step)`,
  );
  const back = await state();
  check(
    "the taps undo each other, back home",
    Math.hypot(back.tx - home.tx, back.tz - home.tz) < 1e-6 &&
      Math.abs(back.a - home.a) < 1e-9 &&
      Math.abs(back.z - home.z) < 1e-9,
    JSON.stringify({ back, home }),
  );

  // 2. W held about a second: half the view's width a second.
  await resetView();
  await set({ zoom: 0.3 });
  await sleep(200);
  await focusView();
  const w0 = await state();
  const heldW = await hold("KeyW", "w", 1000);
  await sleep(400);
  const w1 = await state();
  const wWay = Math.hypot(w1.tx - w0.tx, w1.tz - w0.tz) / w0.width;
  const wTicked = await tickedBetween(heldW.from, heldW.to);
  const wWant = glideWay(0.5, wTicked, 0.15);
  check(
    "W held about a second moves half the view's width a second after 0.15 s",
    Math.abs(wWay / wWant - 1) < 0.08,
    `${wWay.toFixed(3)} widths, held ${heldW.seconds.toFixed(3)} s by the clock and ${wTicked.toFixed(3)} s by the page's frames, each counted to 0.1 s at most (want about ${wWant.toFixed(3)}), ${heldW.repeats} repeats`,
  );
  check(
    "W straight ahead: no turn, tilt or zoom",
    w1.a === w0.a && w1.e === w0.e && w1.z === w0.z,
  );
  const w2 = await state();
  await sleep(500);
  const w3 = await state();
  check(
    "and nothing moves once it is let go",
    w3.tx === w2.tx && w3.tz === w2.tz && w3.clears === w2.clears,
    `frames drawn after: ${w3.clears - w2.clears}`,
  );

  // 3. E held about a second: 60° a second after 0.15 s.
  await resetView();
  const l0 = await state();
  const heldLeft = await hold("KeyE", "e", 1000);
  await sleep(400);
  const l1 = await state();
  const lTicked = await tickedBetween(heldLeft.from, heldLeft.to);
  const turnWant = glideWay(Math.PI / 3, lTicked, 0.15);
  check(
    "E held about a second turns 60° a second after 0.15 s",
    Math.abs((l0.a - l1.a) / turnWant - 1) < 0.08,
    `${deg(l0.a - l1.a).toFixed(2)}° held ${heldLeft.seconds.toFixed(3)} s by the clock, ${lTicked.toFixed(3)} s by the frames (want about ${deg(turnWant).toFixed(2)}°)`,
  );
  await shot("1440-turned-held");

  // 4. A step button held by the mouse: it glides, and its click steps
  // nothing; a tap of it is its step.
  await resetView();
  const zoomIn = await center('button[aria-label="Zoom in"]');
  await mouse("mouseMoved", ...zoomIn);
  const b0 = await state();
  await mouse("mousePressed", ...zoomIn, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await mouse("mouseReleased", ...zoomIn, {
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await sleep(300);
  const b1 = await state();
  check(
    "a mouse's tap of Zoom in is its step",
    Math.abs(b0.z / b1.z - 1.25) < 1e-9,
    `×${(b0.z / b1.z).toFixed(9)}`,
  );
  const pressedAt = Date.now();
  await c.evaluate("window.__steps = 0; true");
  const mouseFrom = await c.evaluate("performance.now()");
  await mouse("mousePressed", ...zoomIn, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await sleep(1000);
  const atRelease = await state();
  await mouse("mouseReleased", ...zoomIn, {
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  const mouseTo = await c.evaluate("performance.now()");
  const heldMs = Date.now() - pressedAt;
  await sleep(400);
  const b2 = await state();
  const zoomWay = Math.log(b1.z / b2.z) / Math.LN2;
  const mouseTicked = await tickedBetween(mouseFrom, mouseTo);
  const zoomWant = glideWay(1, mouseTicked);
  check(
    "Zoom in held by the mouse about a second glides ×2 a second after 0.3 s",
    Math.abs(zoomWay / zoomWant - 1) < 0.12,
    `×2^${zoomWay.toFixed(3)} held about ${(heldMs / 1000).toFixed(2)} s by the clock, ${mouseTicked.toFixed(3)} s by the frames (want about ×2^${zoomWant.toFixed(3)})`,
  );
  const mouseSteps = await c.evaluate("window.__steps");
  check(
    "and the click its release brings steps nothing",
    mouseSteps === 0 && atRelease.z / b2.z < 1.2,
    `${mouseSteps} steps; ×${(atRelease.z / b2.z).toFixed(4)} after the release read (a step is ×1.25)`,
  );

  // 5. The same button held by a touch: it glides, opens no menu and
  // selects nothing, and its click steps nothing.
  await c.evaluate(
    "window.__menus = []; getSelection().removeAllRanges(); true",
  );
  const t0 = await state();
  const touch = (type, points) =>
    c.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y]) => ({ x, y, id: 1 })),
    });
  const touchedAt = Date.now();
  await c.evaluate("window.__steps = 0; true");
  const touchFrom = await c.evaluate("performance.now()");
  await touch("touchStart", [zoomIn]);
  await sleep(1000);
  const tRelease = await state();
  await touch("touchEnd", []);
  const touchTo = await c.evaluate("performance.now()");
  const touchMs = Date.now() - touchedAt;
  await sleep(400);
  const t1 = await state();
  const touchWay = Math.log(t0.z / t1.z) / Math.LN2;
  const touchTicked = await tickedBetween(touchFrom, touchTo);
  const touchWant = glideWay(1, touchTicked);
  const touchMenus = await c.evaluate("window.__menus.splice(0)");
  const selection = await c.evaluate("getSelection().toString()");
  check(
    "Zoom in held by a touch about a second glides",
    Math.abs(touchWay / touchWant - 1) < 0.15,
    `×2^${touchWay.toFixed(3)} held about ${(touchMs / 1000).toFixed(2)} s by the clock, ${touchTicked.toFixed(3)} s by the frames (want about ×2^${touchWant.toFixed(3)})`,
  );
  const touchSteps = await c.evaluate("window.__steps");
  check(
    "and the click its release brings steps nothing",
    touchSteps === 0,
    `${touchSteps} steps; ×${(tRelease.z / t1.z).toFixed(4)} after the release read, its last frames and ease out`,
  );
  check(
    "a touch's long press shows no menu and selects nothing",
    touchMenus.every((m) => m.prevented) && selection === "",
    JSON.stringify({ touchMenus, selection }),
  );

  // 6. Against a limit: R held at the highest tilt ticks without drawing.
  await resetView();
  await set({ elevation: (89.5 * Math.PI) / 180 });
  await sleep(300);
  await focusView();
  const ticks = await c.evaluate(
    `(() => { const o = (${FIBER}).live.orbit; window.__limitTicks = 0; const tick = o.tick; o.tick = (dt) => { window.__limitTicks += 1; return tick(dt); }; return true; })()`,
  );
  const top0 = await state();
  await hold("KeyR", "r", 1000);
  await sleep(300);
  const top1 = await state();
  const ticked = await c.evaluate("window.__limitTicks");
  check(
    "R held at the highest tilt ticks on without drawing a frame",
    ticks && ticked > 30 && top1.clears === top0.clears && top1.e === top0.e,
    `${ticked} ticks, ${top1.clears - top0.clears} frames drawn`,
  );

  // 7. The full window closed with W held: nothing goes on moving, and
  // the key's release, never sent, is not waited for.
  await resetView();
  await set({ zoom: 0.3 });
  await sleep(200);
  const fullButton = await c.evaluate(
    `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Full screen'); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
  );
  await mouse("mouseMoved", ...fullButton);
  await mouse("mousePressed", ...fullButton, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await mouse("mouseReleased", ...fullButton, {
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await c.waitFor(
    `!!document.querySelector('[role=dialog] [aria-roledescription="3D view"] canvas')`,
    20000,
  );
  await sleep(600);
  const inWindow = await c.evaluate(
    `document.activeElement?.getAttribute('aria-roledescription')`,
  );
  check(
    "the full window takes the focus into its view",
    inWindow === "3D view",
    String(inWindow),
  );
  await c.evaluate("window.__ticks = []; true");
  const f0 = await state();
  await hold("KeyW", "w", 900, {
    up: false,
    during: async (ms) => {
      if (ms > 800 && !(await c.evaluate("!!window.__closed"))) {
        await c.evaluate("window.__closed = true; true");
        await keyEvent("rawKeyDown", "Escape", "Escape");
        await keyEvent("keyUp", "Escape", "Escape");
      }
    },
  });
  // W's repeats go on coming while it is down, now to the page.
  for (let i = 0; i < 10; i++) {
    await keyEvent("rawKeyDown", "KeyW", "w", { autoRepeat: true });
    await sleep(33);
  }
  await c.waitFor(
    `!document.querySelector('[role=dialog] [aria-roledescription="3D view"]')`,
    10000,
  );
  await sleep(400);
  const f1 = await state();
  await sleep(1000);
  const f2 = await state();
  const fTicks = await c.evaluate(
    "window.__ticks.map((t) => [Math.round(t.dt * 1000), +t.z.toFixed(2)])",
  );
  check(
    "W glided in the full window before it closed (more than its step)",
    Math.hypot(f1.tx - f0.tx, f1.tz - f0.tz) > 0.15 * f0.width,
    `${(Math.hypot(f1.tx - f0.tx, f1.tz - f0.tz) / f0.width).toFixed(3)} widths; ticks ${JSON.stringify(fTicks)}`,
  );
  check(
    "closed with W still down and never let go, nothing goes on moving",
    f2.tx === f1.tx && f2.tz === f1.tz && f2.clears === f1.clears,
    `moved ${Math.hypot(f2.tx - f1.tx, f2.tz - f1.tz)}, ${f2.clears - f1.clears} frames`,
  );
  await keyEvent("keyUp", "KeyW", "w");

  // 8. Still: no frames at all while nothing moves.
  await sleep(500);
  const s0 = await state();
  await sleep(1500);
  const s1 = await state();
  check(
    "no frame is drawn while nothing moves",
    s1.clears === s0.clears,
    `${s1.clears - s0.clears} frames in 1.5 s`,
  );

  // 9. Under reduced motion a tap lands at once.
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await resetView();
  const r0 = await state();
  await keyEvent("rawKeyDown", "KeyE", "e");
  check("keydown alone makes no step", (await state()).a === r0.a);
  await keyEvent("keyUp", "KeyE", "e");
  const r1 = await state();
  check(
    "under reduced motion a tap's step lands at once",
    Math.abs(r0.a - r1.a - Math.PI / 12) < 1e-9,
    `${deg(r1.a - r0.a).toFixed(6)}° at once`,
  );
  const wide = await c.evaluate(
    "document.documentElement.scrollWidth > innerWidth",
  );
  check("no sideways scroll at 1,440", !wide);
} catch (error) {
  check("script", false, String(error).slice(0, 500));
} finally {
  c.close();
  c.proc.kill();
}
report(results);
