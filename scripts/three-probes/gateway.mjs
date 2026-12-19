// The spatial picker must visit a second hall in the same viewer.
import { writeFileSync } from "node:fs";
import { launch, report, setup, sleep } from "./lib.mjs";

const { base, out } = setup("gateway");
const results = [];
const check = (name, ok) => results.push({ name, ok });
const c = await launch();
const canvas = 'document.querySelector("canvas[role=group]")';
const button = (name) =>
  `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
async function click(name) {
  await c.waitFor("!!" + button(name), 15000);
  await c.evaluate(button(name) + ".click();true");
}
async function key(key) {
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key });
}
async function arrive(label) {
  await c.waitFor(
    canvas + '?.getAttribute("aria-label")===' + JSON.stringify(label),
    15000,
  );
  await sleep(1250);
  check(label, await c.evaluate(canvas + "===window.firstCanvas"));
}
try {
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1060,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await c.send("Page.navigate", { url: base + "/vr" });
  await c.waitFor("!!" + button("Explore on screen"), 30000);
  await sleep(1000);
  const panels =
    "performance.getEntriesByType('resource').filter(r=>r.name.includes('/hall-panels/')).length";
  check(
    "no viewer or hall panels before launch",
    await c.evaluate("!" + canvas + " && !" + panels),
  );
  await click("Explore on screen");
  await c.waitFor("!!" + canvas, 30000);
  await c.evaluate("window.firstCanvas=" + canvas + ";true");
  await arrive("Neophyte · Enter hall");
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(out + "/carousel.png", Buffer.from(data, "base64"));
  const before = await c.evaluate(panels);
  await key("ArrowLeft");
  await arrive("Portal · 2 · Enter hall");
  await key("ArrowRight");
  await key("ArrowRight");
  await arrive("Zelator · 1 · Enter hall");
  check("no new panels while browsing", before === (await c.evaluate(panels)));
  await key("Enter");
  await arrive("Zelator · 1");
  await click("Menu");
  await click("Halls");
  await arrive("Zelator · 1 · Enter hall");
  await click("Previous grade");
  await click("Enter hall · Neophyte");
  await arrive("Neophyte");
  await key("Escape");
  await arrive("Neophyte · Enter hall");
  await key("Escape");
  await c.waitFor("!" + canvas, 5000);
  check(
    "focus returned",
    await c.evaluate("document.activeElement===" + button("Explore on screen")),
  );
  for (const lang of ["en", "he"]) {
    if (lang === "he") {
      await c.send("Page.navigate", { url: base + "/he/vr" });
      await c.waitFor("!!" + button("סיור על המסך"), 30000);
    }
    const title =
      lang === "he" ? "שליטה במשקפי מציאות מדומה" : "Headset controls";
    const summary = `[...document.querySelectorAll('summary')].find(s=>s.textContent===${JSON.stringify(title)})`;
    await c.waitFor("!!" + summary, 5000);
    await c.evaluate(summary + ".parentElement.open=true");
    for (const width of [320, 375, 768, 1440]) {
      await c.send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 800,
      });
      for (const theme of ["light", "dark"]) {
        await c.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-color-scheme", value: theme }],
        });
        await c.evaluate(
          summary + '.scrollIntoView({block:"center",behavior:"instant"});true',
        );
        await sleep(180);
        const name = lang + "-" + width + "-" + theme;
        check(
          name,
          await c.evaluate(
            'document.documentElement.scrollWidth<=innerWidth && document.body.innerText.includes("Quest")',
          ),
        );
        const { data } = await c.send("Page.captureScreenshot", {
          format: "png",
        });
        writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
      }
    }
  }
} catch (error) {
  results.push({
    name: "journey",
    ok: false,
    detail: String(error).slice(0, 450),
  });
} finally {
  c.close();
  c.proc.kill();
}
report(results);
