// Plan 112's browser checks on a production build of the tablets tool:
// the Names tab of Fire, each name's row with its book and chevron, and
// the King's dictionary entry opened in place, a popover from 900 px and
// the dictionary's sheet below. At 1,440, 768, 375 and 320 px and at 844
// by 390, light and dark: the books and chevrons in one column each, the
// servient archangels' books absent, no sideways scroll, the role wrapping
// before the icons on a phone, the book's target; the popup inside the
// window, "How?" opened without leaving it; Esc, Close, outside and Back
// closing it, the focus back on the book; the code and entries.json
// fetched once, on a press, never on loading or pointing; "Open in the
// dictionary" replacing the popup's history entry. Screenshots of each
// width with the King open, and with the popup.
// usage: PROBE_URL=… PROBE_NEXT=.next node scripts/names-probes/names-popup.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { launch, report, setup, sleep } from "../three-probes/lib.mjs";

const { base, out: OUT } = setup("names-popup");
const dist = process.env.PROBE_NEXT ?? ".next";
const gz = (file) =>
  gzipSync(readFileSync(path.join(dist, file.replace(/^\/_next\//, ""))), {
    level: 9,
  }).length;
const kb = (n) => (n / 1024).toFixed(1);
const results = [];
const check = (name, ok, detail = "") =>
  results.push({ name, ok, detail: JSON.stringify(detail) });
const c = await launch();
const PAGE = "/enochian/tablets?tablet=fire";
const BOOK = `document.querySelector('a[aria-label="EDLPRNAA in the dictionary"][aria-haspopup]')`;
/** The entry's dialog: named by its own heading. */
const DIALOG = `[...document.querySelectorAll('[role=dialog]')].find((d) => d.querySelector('h2')?.id && d.getAttribute('aria-labelledby') === d.querySelector('h2').id && d.checkVisibility({ visibilityProperty: true }))`;

const mouse = (type, x, y, extra = {}) =>
  c.send("Input.dispatchMouseEvent", { type, x, y, ...extra });
const click = async ([x, y]) => {
  await mouse("mouseMoved", x, y);
  for (const type of ["mousePressed", "mouseReleased"])
    await mouse(type, x, y, {
      button: "left",
      buttons: type === "mousePressed" ? 1 : 0,
      clickCount: 1,
    });
};
const key = async (code, key, windowsVirtualKeyCode) => {
  for (const type of ["rawKeyDown", "keyUp"])
    await c.send("Input.dispatchKeyEvent", {
      type,
      code,
      key,
      windowsVirtualKeyCode,
    });
};
const centre = (expression) =>
  c.evaluate(
    `(() => { const e = ${expression}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
  );
/** The resources fetched whose path ends so (".js", "entries.json"). */
const resources = (end) =>
  c.evaluate(
    `performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p.endsWith('${end}'))`,
  );
const shot = async (name) => {
  const { data } = await c.send("Page.captureScreenshot", {});
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, "base64"));
};
const load = async (w, h, scheme, touch) => {
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: 1,
    mobile: touch,
  });
  await c.send("Emulation.setTouchEmulationEnabled", {
    enabled: touch,
    maxTouchPoints: touch ? 5 : 1,
  });
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  await c.send("Page.navigate", { url: `${base}${PAGE}` });
  await c.waitFor(`document.readyState === "complete"`, 60000);
  await c.waitFor(`!!${BOOK}`, 30000);
  await sleep(800);
};
/** The rows of the open groups: their book's and chevron's boxes. */
const rowLayout = () =>
  c.evaluate(`(() => {
    const rows = [...document.querySelectorAll('li[data-chosen]')].filter((li) => li.querySelector('[data-name-id]'));
    const box = (e) => e && (({ x, y, width, height, right }) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height), right: Math.round(right) }))(e.getBoundingClientRect());
    return {
      sideways: document.documentElement.scrollWidth > innerWidth,
      rows: rows.map((li) => {
        const toggle = li.querySelector('[data-name-id]');
        const spans = toggle.firstElementChild.children;
        return { id: toggle.dataset.nameId, toggle: box(toggle), book: box(li.querySelector(':scope > a[aria-haspopup]')), chevron: box(toggle.querySelector('[data-open]')), name: box(spans[0]), role: box(spans[1]) };
      }),
    };
  })()`);
const popupBox = (book = BOOK) =>
  c.evaluate(
    `(() => { const d = ${DIALOG}; if (!d) return null; const r = d.getBoundingClientRect(); const b = ${book}.getBoundingClientRect(); const f = d.querySelector('.entry-actions').getBoundingClientRect(); return { below: r.y >= b.bottom - 1, above: r.bottom <= b.top + 1, endAligned: Math.abs(r.right - b.right) <= 1, footer: f.top >= 0 && f.bottom <= innerHeight, scrolls: d.scrollHeight > d.clientHeight, x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), popover: d.classList.contains('MuiPopover-paper'), sheet: d.classList.contains('MuiDrawer-paper'), heading: document.activeElement?.tagName === 'H2' && d.contains(document.activeElement), name: d.querySelector('h2')?.textContent }; })()`,
  );
const openPopup = async () => {
  await click(await centre(BOOK));
  await c.waitFor(`!!(${DIALOG})`, 15000);
  await sleep(600);
};
const focusOnBook = () => c.evaluate(`document.activeElement === ${BOOK}`);
const waitClosed = () => c.waitFor(`!(${DIALOG})`, 5000);

try {
  await c.send("Storage.clearDataForOrigin", {
    origin: base,
    storageTypes: "all",
  });
  await c.send("Network.enable");
  await c.send("Network.setCacheDisabled", { cacheDisabled: true });

  // Nothing of the entry on loading or pointing; once on the first press.
  await load(1440, 900, "light", false);
  const firstJs = await resources(".js");
  const [bx, by] = await centre(BOOK);
  await mouse("mouseMoved", bx, by);
  await sleep(800);
  check(
    "1440: loading and pointing at a book fetch no entries",
    (await resources("entries.json")).length === 0,
  );
  const preview = await c.evaluate(
    `!!document.querySelector('[data-highlight="preview"]')`,
  );
  check("1440: pointing at the book previews its name", preview);
  await openPopup();
  const lazy = (await resources(".js")).filter((p) => !firstJs.includes(p));
  check(
    "1440: the first press fetches entries.json once",
    (await resources("entries.json")).length === 1,
  );
  console.log(
    `popup's code: ${lazy.length} files, ${kb(lazy.reduce((s, p) => s + gz(p), 0))} KB gzip (${lazy.map((p) => `${path.basename(p)} ${kb(gz(p))}`).join(", ")})`,
  );
  let box = await popupBox();
  // Centred in a 900 px window, the entry fits on neither side of the
  // book: it fills the window's height and MUI moves it over the book.
  check(
    "1440: a popover at the book's end, inside the window, its footer in view, the heading focused",
    box.popover &&
      box.footer &&
      box.y >= 16 &&
      box.bottom <= 900 - 16 &&
      box.endAligned &&
      box.heading &&
      box.name === "EDLPRNAA" &&
      box.x >= 16 &&
      box.right <= 1440 - 16 &&
      box.w <= 448,
    box,
  );
  await shot("1440-light-popup");
  // "How?" grows it; it stays inside the window.
  await click(
    await centre(
      `[...(${DIALOG}).querySelectorAll('button')].find((b) => b.textContent === 'How?')`,
    ),
  );
  await sleep(600);
  box = await popupBox();
  check(
    "1440: How? opened, the popover still inside the window, its footer in view",
    box.y >= 0 && box.bottom <= 900 && box.footer,
    box,
  );
  // Esc, Close, outside and Back, each going back once, the focus back.
  const length = await c.evaluate(`history.length`);
  await key("Escape", "Escape", 27);
  await waitClosed();
  check("1440: Esc closes it, the focus on the book", await focusOnBook());
  // Near the window's top, it hangs below the book; near its foot, above
  // (the Great Cross's last book, which the page can scroll that far).
  const LAST = `[...document.querySelectorAll('a[aria-haspopup]')].at(-1)`;
  for (const [at, side, book] of [
    [80, "below", BOOK],
    [820, "above", LAST],
  ]) {
    const [x, y] = await c.evaluate(
      `(() => { const b = ${book}; window.scrollBy(0, b.getBoundingClientRect().top - ${at}); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
    await click([x, y]);
    await c.waitFor(`!!(${DIALOG})`, 15000);
    await sleep(600);
    box = await popupBox(book);
    check(
      `1440: with the book at ${at} px, the popover ${side} it, its footer in view`,
      box[side] && box.footer && box.y >= 0 && box.bottom <= 900,
      box,
    );
    await key("Escape", "Escape", 27);
    await waitClosed();
  }
  await openPopup();
  check(
    "1440: the second open fetches no more",
    (await resources("entries.json")).length === 1 &&
      (await resources(".js")).length === firstJs.length + lazy.length,
  );
  await click(
    await centre(`(${DIALOG}).querySelector('button[aria-label="Close"]')`),
  );
  await waitClosed();
  check("1440: Close closes it, the focus on the book", await focusOnBook());
  await openPopup();
  await click([20, 880]);
  await waitClosed();
  check("1440: a click outside closes it", await focusOnBook());
  await openPopup();
  await c.evaluate(`history.back()`);
  await waitClosed();
  check(
    "1440: Back closes it, the URL and history as before",
    (await focusOnBook()) &&
      (await c.evaluate(`location.search`)) === "?tablet=fire" &&
      (await c.evaluate(`history.length`)) === length,
    await c.evaluate(`[location.search, history.length]`),
  );
  // Open in the dictionary replaces the popup's entry.
  await openPopup();
  await click(
    await centre(
      `[...(${DIALOG}).querySelectorAll('a')].find((a) => a.textContent === 'Open in the dictionary')`,
    ),
  );
  await c.waitFor(`location.pathname === '/enochian/dictionary'`, 20000);
  const there = await c.evaluate(`location.search`);
  await c.evaluate(`history.back()`);
  await c.waitFor(`location.pathname === '/enochian/tablets'`, 20000);
  await sleep(800);
  check(
    "1440: Open in the dictionary goes to the entry, and Back returns to the tool without the popup",
    there === "?w=EDLPRNAA" && !(await c.evaluate(`!!(${DIALOG})`)),
    there,
  );

  // Each width, light and dark: the rows, the King open, the popup.
  const sizes = [
    [1440, 900, false],
    [768, 1024, false],
    [375, 812, true],
    [320, 640, true],
    [844, 390, true],
  ];
  for (const [w, h, touch] of sizes)
    for (const scheme of ["light", "dark"]) {
      const tag = `${w}x${h}-${scheme}`;
      await load(w, h, scheme, touch);
      await c.evaluate(
        `[...document.querySelectorAll('[id^="names-"][aria-expanded="false"]')].forEach((b) => b.click())`,
      );
      await sleep(300);
      // The King opened, its row brought under the tablet as a choice
      // in the list brings it (the rows' scroll margin).
      await c.evaluate(
        `(() => { const t = document.querySelector('[data-name-id="king"]'); t.click(); t.closest('li').scrollIntoView({ block: 'start' }); })()`,
      );
      await sleep(800);
      const { sideways, rows } = await rowLayout();
      const books = rows.filter((row) => row.book);
      const xs = (key) =>
        new Set(rows.flatMap((row) => (row[key] ? [row[key].x] : [])));
      const role = rows.filter((row) => row.book && row.role);
      check(
        `${tag}: no sideways scroll; books and chevrons in one column each; ${books.length} books of ${rows.length} rows`,
        !sideways &&
          xs("book").size === 1 &&
          xs("chevron").size === 1 &&
          books.length === rows.length - 16,
        { books: [...xs("book")], chevrons: [...xs("chevron")] },
      );
      const target = touch ? 44 : 24;
      check(
        `${tag}: the book at least ${target} px square`,
        books.every((row) => row.book.w >= target && row.book.h >= target),
        books[0]?.book,
      );
      check(
        `${tag}: the roles end before the books`,
        role.every((row) => row.role.right <= row.book.x),
      );
      if (w <= 375)
        check(
          `${tag}: the role wraps under the name`,
          role.some((row) => row.role.y > row.name.y + 4),
        );
      await shot(`${tag}-king`);
      await openPopup();
      box = await popupBox();
      const wide = w >= 900;
      if (w === 1440 || w === 844)
        check(`${tag}: the footer in view`, box.footer, box);
      check(
        `${tag}: a ${wide ? "popover" : "sheet"}, inside the window, the heading focused`,
        (wide ? box.popover : box.sheet) &&
          box.heading &&
          box.x >= 0 &&
          box.right <= w &&
          !(await c.evaluate(
            `document.documentElement.scrollWidth > innerWidth`,
          )),
        box,
      );
      await shot(`${tag}-popup`);
      await key("Escape", "Escape", 27);
      await waitClosed();
      check(
        `${tag}: Esc closes it, the focus on the book`,
        await focusOnBook(),
      );
    }
} catch (error) {
  check("no error", false, String(error?.stack ?? error));
} finally {
  c.close();
}
report(results, "names-popup");
process.exit();
