// Plan 110's browser checks on a production build of the pyramids page:
// the keys' dialog opened and closed by "?", Esc, Close and the hint's
// "?" button, inline and in the full window (which must stay open after
// Esc in the dialog), the focus going back each time; a held "?" not
// toggling; the mention left out on a touch screen; the JS the dialog
// fetches; and screenshots of the open dialog at 1,440 and 768 px, light
// and dark, and at 320 and 375 px light with touch.
// usage: PROBE_URL=… PROBE_NEXT=.next node scripts/three-probes/keys-dialog.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { launch, report, setup, sleep } from "./lib.mjs";

const { base, out: OUT } = setup("keys-dialog");
/** The build being served, for the gzipped size of the JS fetched. */
const dist = process.env.PROBE_NEXT ?? ".next";
const gz = (file) =>
  gzipSync(
    readFileSync(
      path.join(
        dist,
        decodeURIComponent(file)
          .replace(/^\/_next\//, "")
          .replace(/\?.*$/, ""),
      ),
    ),
    { level: 9 },
  ).length;
const kb = (n) => (n / 1024).toFixed(1);
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const LABEL = "The Fire tablet as pyramids, in 3D";
const keyEvent = (type, code, key, extra = {}) =>
  c.send("Input.dispatchKeyEvent", {
    type,
    code,
    key,
    windowsVirtualKeyCode: { Slash: 191, Escape: 27 }[code],
    ...extra,
  });
const question = async (extra = {}) => {
  await keyEvent("rawKeyDown", "Slash", "?", { modifiers: 8, ...extra });
  await keyEvent("keyUp", "Slash", "?", { modifiers: 8 });
};
const esc = async () => {
  await keyEvent("rawKeyDown", "Escape", "Escape");
  await keyEvent("keyUp", "Escape", "Escape");
};
const mouse = (type, x, y, extra = {}) =>
  c.send("Input.dispatchMouseEvent", { type, x, y, ...extra });
const click = async ([x, y]) => {
  await mouse("mouseMoved", x, y);
  await mouse("mousePressed", x, y, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await mouse("mouseReleased", x, y, {
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
};
/** The centre of the nth visible element matching a test, and its size. */
const where = (test, n = 0) =>
  c.evaluate(
    `(() => { const all = [...document.querySelectorAll('button')].filter((b) => ${test} && b.getBoundingClientRect().width > 0); const b = all[${n}]; if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; })()`,
  );
const keysDialog = `[...document.querySelectorAll('[role=dialog]')].find((d) => d.querySelector('h2')?.textContent === 'Keys')`;
const isOpen = () => c.evaluate(`!!(${keysDialog})`);
const windowOpen = () =>
  c.evaluate(
    `!!document.querySelector('[role=dialog][aria-label="${LABEL}"]')`,
  );
const focusInfo = () =>
  c.evaluate(
    `(() => { const a = document.activeElement; return { role: a?.getAttribute('aria-roledescription') ?? a?.getAttribute('aria-label') ?? a?.tagName, inKeys: !!(${keysDialog})?.contains(a), inWindow: !!document.querySelector('[role=dialog][aria-label="${LABEL}"]')?.contains(a) }; })()`,
  );
const waitOpen = () => c.waitFor(`!!(${keysDialog})`, 15000);
const waitClosed = () => c.waitFor(`!(${keysDialog})`, 5000);
const focusView = async (inWindow = false) => {
  await c.evaluate(
    `(() => { const views = [...document.querySelectorAll('[aria-roledescription="3D view"]')]; const v = ${inWindow ? "views.find((x) => x.closest('[role=dialog]'))" : "views.find((x) => !x.closest('[role=dialog]'))"}; v.focus(); return true; })()`,
  );
  await sleep(100);
};
const js = () =>
  c.evaluate(
    `[...new Set(performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p.endsWith('.js') && p.startsWith('/_next/')))]`,
  );
const screenshot = async (name) => {
  const { data } = await c.send("Page.captureScreenshot", {});
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, "base64"));
};
const load = async (w, h, scheme, mobile = false) => {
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
  await c.send("Page.navigate", { url: `${base}/enochian/tablets/pyramids` });
  await c.waitFor(`document.readyState === "complete"`, 60000);
  await c.waitFor(
    `!!document.querySelector('[data-drawn]') && !!document.querySelector('[aria-roledescription="3D view"] canvas')`,
    120000,
  );
  await sleep(1200);
};
const dialogLayout = () =>
  c.evaluate(
    `(() => { const d = ${keysDialog}; const paper = d.closest('.MuiPaper-root') ?? d; const svg = d.querySelector('svg[aria-hidden="true"]'); const r = paper.getBoundingClientRect(); const s = svg.getBoundingClientRect(); return { paper: [Math.round(r.width), Math.round(r.height)], svg: Math.round(s.width), rows: d.querySelectorAll('tr').length, sideways: document.documentElement.scrollWidth > innerWidth, bg: getComputedStyle(paper).backgroundColor, halo: getComputedStyle(svg).getPropertyValue('--keys-halo').trim(), move: getComputedStyle(svg).getPropertyValue('--keys-move').trim(), content: (() => { const c = d.querySelector('.MuiDialogContent-root'); return [c.scrollWidth, c.clientWidth]; })(), close: Math.round([...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Close').getBoundingClientRect().height) }; })()`,
  );

try {
  await c.send("Storage.clearDataForOrigin", {
    origin: base,
    storageTypes: "all",
  });
  await c.send("Network.enable");
  await c.send("Network.setCacheDisabled", { cacheDisabled: true });

  // 1. Inline at 1,440 light.
  await load(1440, 900, "light");
  const mention = await c.evaluate(
    `(() => { const b = [...document.querySelectorAll('button[aria-label="Show the keys (?)"]')][0]; const s = b.closest('span[class*=view3dKeysHint]'); const r = b.getBoundingClientRect(); return { text: b.closest('p').textContent, shown: getComputedStyle(s).display !== 'none', size: [r.width, r.height] }; })()`,
  );
  check(
    "1440: the hint ends 'Keys: press ?', shown with a mouse",
    mention.shown && /Keys: press \?$/.test(mention.text),
    mention.text,
  );
  check(
    "1440: its ? button is at least 24 px",
    mention.size[0] >= 24 && mention.size[1] >= 24,
    mention.size.join("×"),
  );
  const before = await js();
  await focusView();
  await question();
  await waitOpen();
  const fetched = (await js()).filter((p) => !before.includes(p));
  check(
    "the dialog's code is fetched only when asked",
    fetched.length > 0,
    `${fetched.length} files, ${kb(fetched.reduce((s, p) => s + gz(p), 0))} KB gzip: ${fetched.map((p) => `${path.basename(p)} ${kb(gz(p))}`).join(", ")}`,
  );
  let f = await focusInfo();
  check(
    "? on the view opens it, the focus inside",
    f.inKeys,
    JSON.stringify(f),
  );
  const layout = await dialogLayout();
  check(
    "1440 light: drawing at 600 px at most, six rows, no sideways scroll",
    layout.svg <= 600 && layout.rows === 6 && !layout.sideways,
    JSON.stringify(layout),
  );
  await sleep(300);
  await screenshot("dialog-1440-light");
  // Its repeats while held do not close it.
  for (let i = 0; i < 5; i++) {
    await keyEvent("rawKeyDown", "Slash", "?", {
      modifiers: 8,
      autoRepeat: true,
    });
    await sleep(33);
  }
  await keyEvent("keyUp", "Slash", "?", { modifiers: 8 });
  await sleep(200);
  check("a held ?'s repeats leave it open", await isOpen());
  await question();
  await waitClosed();
  f = await focusInfo();
  check(
    "? again closes it, the focus back on the view",
    f.role === "3D view" && !f.inWindow,
    JSON.stringify(f),
  );
  await question();
  await waitOpen();
  await esc();
  await waitClosed();
  f = await focusInfo();
  check(
    "Esc closes it, the focus back on the view",
    f.role === "3D view",
    JSON.stringify(f),
  );
  await question();
  await waitOpen();
  await click(
    await where(
      `b.textContent.trim() === 'Close' && (${keysDialog})?.contains(b)`,
    ),
  );
  await waitClosed();
  f = await focusInfo();
  check(
    "Close closes it, the focus back on the view",
    f.role === "3D view",
    JSON.stringify(f),
  );
  await click(
    await where(`b.getAttribute('aria-label') === 'Show the keys (?)'`),
  );
  await waitOpen();
  f = await focusInfo();
  check(
    "the hint's ? button opens it, the focus inside",
    f.inKeys,
    JSON.stringify(f),
  );
  await esc();
  await waitClosed();
  f = await focusInfo();
  check(
    "closed, the focus back on the ? button",
    f.role === "Show the keys (?)",
    JSON.stringify(f),
  );

  // 2. In the full window.
  await click(await where(`b.textContent.trim() === 'Full screen'`));
  await c.waitFor(
    `!!document.querySelector('[role=dialog] [aria-roledescription="3D view"] canvas')`,
    20000,
  );
  await sleep(800);
  const browserFull = await c.evaluate("!!document.fullscreenElement");
  check(
    "the full window opens",
    await windowOpen(),
    `browser full screen: ${browserFull}`,
  );
  await focusView(true);
  await question();
  await waitOpen();
  const inside = await c.evaluate(
    `document.querySelector('[role=dialog][aria-label="${LABEL}"]').contains(${keysDialog})`,
  );
  check("? in the window opens it inside the window's paper", inside);
  await sleep(300);
  await screenshot("dialog-1440-light-full");
  await esc();
  await waitClosed();
  await sleep(400);
  f = await focusInfo();
  check(
    "Esc closes the dialog alone: the window stays, the focus on its view",
    (await windowOpen()) && f.role === "3D view" && f.inWindow,
    JSON.stringify({
      ...f,
      browserFull: await c.evaluate("!!document.fullscreenElement"),
    }),
  );
  await question();
  await waitOpen();
  await question();
  await waitClosed();
  f = await focusInfo();
  check(
    "? opens and closes it in the window",
    (await windowOpen()) && f.inWindow && f.role === "3D view",
    JSON.stringify(f),
  );
  await click(
    await where(
      `b.getAttribute('aria-label') === 'Show the keys (?)' && !!b.closest('[role=dialog]')`,
    ),
  );
  await waitOpen();
  await click(
    await where(
      `b.textContent.trim() === 'Close' && (${keysDialog})?.contains(b)`,
    ),
  );
  await waitClosed();
  await sleep(200);
  f = await focusInfo();
  check(
    "the window's ? button opens it; Close closes it alone, the focus back on the button",
    (await windowOpen()) && f.role === "Show the keys (?)" && f.inWindow,
    JSON.stringify(f),
  );
  await click(
    await where(
      `b.textContent.trim() === 'Close' && !!b.closest('[role=dialog][aria-label="${LABEL}"]')`,
    ),
  );
  await c.waitFor(
    `!document.querySelector('[role=dialog][aria-label="${LABEL}"]')`,
    10000,
  );
  check("the window then closes by its own Close", !(await windowOpen()));

  // 3. Screenshots: 1,440 dark, 768 light and dark.
  for (const [w, h, scheme, mobile] of [
    [1440, 900, "dark", false],
    [768, 1024, "light", false],
    [768, 1024, "dark", false],
    [320, 700, "light", true],
    [375, 812, "light", true],
  ]) {
    await load(w, h, scheme, mobile);
    await focusView();
    await question();
    await waitOpen();
    await sleep(300);
    const l = await dialogLayout();
    check(
      `${w} ${scheme}${mobile ? " touch" : ""}: drawing within the dialog, six rows, no sideways scroll in the page or the dialog's content${mobile ? ", Close 44 px tall" : ""}`,
      l.svg <= 600 &&
        l.rows === 6 &&
        !l.sideways &&
        l.content[0] <= l.content[1] &&
        (!mobile || l.close >= 44),
      JSON.stringify(l),
    );
    await screenshot(`dialog-${w}-${scheme}`);
    await esc();
    await waitClosed();
  }

  // 4. A touch screen: the mention left out.
  await load(375, 812, "light", true);
  const touch = await c.evaluate(
    `(() => { const s = [...document.querySelectorAll('span[class*=view3dKeysHint]')][0]; return { shown: getComputedStyle(s).display !== 'none', coarse: matchMedia('(pointer: coarse)').matches, fine: matchMedia('(any-pointer: fine)').matches, sideways: document.documentElement.scrollWidth > innerWidth }; })()`,
  );
  check(
    "375 touch: the keys' mention is left out",
    !touch.shown && !touch.sideways,
    JSON.stringify(touch),
  );
} catch (error) {
  check("the probe ran to the end", false, String(error).slice(0, 400));
} finally {
  c.close();
  c.proc.kill();
}
report(results);
