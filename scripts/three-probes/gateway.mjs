// The spatial picker must visit a second hall in the same viewer.
import { writeFileSync } from "node:fs";
import sharp from "sharp";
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
  // Resource Timing can fill before the viewer opens. Count actual network
  // requests, including failed panel fetches and the two initial neighbours.
  const amber = new Set();
  async function waitForAmber(...names) {
    for (let i = 0; i < 80; i++) {
      if (names.every((name) => amber.has(name))) return true;
      await sleep(100);
    }
    return false;
  }
  let panels = 0;
  let shaderError = false;
  await c.send("Runtime.enable");
  await c.send("Network.enable");
  c.on(({ method, params }) => {
    if (
      method === "Runtime.consoleAPICalled" &&
      params.type === "error" &&
      params.args.some((a) => /shader|webgl/i.test(a.value))
    )
      shaderError = true;
    if (
      method === "Network.requestWillBeSent" &&
      params.request.url.includes("/hall-panels/")
    )
      panels++;
    if (method === "Network.responseReceived") {
      const { url, status } = params.response;
      if (url.includes("/hall-art/amber/") && status === 200)
        amber.add(url.split("/").pop());
    }
  });
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1060,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await c.send("Page.navigate", { url: base + "/vr/temples" });
  await c.waitFor("!!" + button("Explore on screen"), 30000);
  await sleep(1000);
  check("no amber images before launch", amber.size === 0);
  check(
    "no viewer or hall panels before launch",
    !panels && (await c.evaluate("!" + canvas)),
  );
  await click("Explore on screen");
  await c.waitFor("!!" + canvas, 30000);
  await c.evaluate("window.firstCanvas=" + canvas + ";true");
  await arrive("Neophyte · Enter hall");
  check(
    "only the two neighbouring stills load at launch",
    (await waitForAmber("portal-2.webp", "zelator-1.webp")) && amber.size === 2,
  );
  // Sample inside each pane, away from the trim. An unloaded pane is a
  // solid dark rectangle. Allow time for image decode and a new frame.
  const rect = await c.evaluate(canvas + ".getBoundingClientRect().toJSON()");
  let painted = false;
  for (let i = 0; i < 15 && !painted; i++) {
    const { data } = await c.send("Page.captureScreenshot", { format: "png" });
    const bytes = Buffer.from(data, "base64");
    writeFileSync(out + "/carousel.png", bytes);
    const patches = await Promise.all(
      [0.16, 0.84].map((x) =>
        sharp(bytes)
          .extract({
            left: Math.round(rect.left + x * rect.width) - 36,
            top: Math.round(rect.top + rect.height / 2) - 42,
            width: 72,
            height: 84,
          })
          .removeAlpha()
          .raw()
          .toBuffer(),
      ),
    );
    painted = patches.every((rgb) =>
      rgb.some((red, j) => j % 3 === 0 && red > 38 && red > rgb[j + 2] * 1.4),
    );
    if (!painted) await sleep(150);
  }
  check("amber light reaches both visible panes", painted);
  const before = panels;
  await key("ArrowLeft");
  await arrive("Portal · 2 · Enter hall");
  await key("ArrowRight");
  await key("ArrowRight");
  await arrive("Zelator · 1 · Enter hall");
  check(
    "new neighbours load as they come into view",
    await waitForAmber("portal-1.webp", "zelator-2.webp"),
  );
  check("no new panels while browsing", before === panels);
  await key("Enter");
  await arrive("Zelator · 1");
  await click("Menu");
  check(
    "ceremonial by default",
    await c.evaluate("!!" + button("Study light")),
  );
  check(
    "resume and exit finish the menu",
    await c.evaluate(
      button("Resume") +
        '.nextElementSibling?.textContent==="Exit" && !' +
        button("Exit") +
        ".nextElementSibling",
    ),
  );
  await click("Resume");
  await click("Menu");
  await click("Halls");
  await arrive("Zelator · 1 · Enter hall");
  await click("Previous grade");
  await click("Enter hall · Neophyte");
  await arrive("Neophyte");
  await key("Escape");
  await arrive("Neophyte · Enter hall");
  await click("Choose a tablet");
  await c.evaluate(button("Fire tablet") + ".focus();true");
  await click("Fire tablet");
  await arrive("Fire tablet · Walk among pyramids");
  check(
    "keyboard returns to the tablet walk",
    await c.evaluate("document.activeElement===" + canvas),
  );
  await key("KeyM");
  check(
    "tablet menu ends with resume and exit",
    await c.evaluate(
      button("Resume") + '.nextElementSibling?.textContent==="Exit"',
    ),
  );
  await click("Resume");
  await click("Scry x · Water of Fire");
  await arrive("Fire tablet · Inside the pyramid");
  async function view(name) {
    const { data } = await c.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
  }
  await view("chamber");
  await click("Rise through the apex");
  await arrive("Fire tablet · Above the water");
  await view("water");
  check("chamber and water shaders compile", !shaderError);
  await click("Return inside");
  await arrive("Fire tablet · Inside the pyramid");
  await key("Escape");
  await arrive("Fire tablet · Walk among pyramids");
  await click("Scry x · Water of Fire");
  await arrive("Fire tablet · Inside the pyramid");
  await click("Return to tablet");
  await arrive("Fire tablet · Walk among pyramids");
  for (const name of [
    "Earth tablet",
    "Air tablet",
    "Water tablet",
    "Tablet of Union",
  ]) {
    await click("Halls");
    await arrive("Neophyte · Enter hall");
    await click("Choose a tablet");
    await click(name);
    await arrive(name + " · Walk among pyramids");
    if (name === "Earth tablet") {
      await click("Scry a · Earth of Earth");
      await arrive("Earth tablet · Inside the pyramid");
      await click("Latin letters");
      await view("earth-chamber");
      await click("Enable sound");
      await c.waitFor("!!" + button("Mute sound"), 3000);
      await click("Rise through the apex");
      await arrive("Earth tablet · In the crystal cavern");
      await click("Enochian letters");
      await view("earth-cavern");
      await click("Return inside");
      await arrive("Earth tablet · Inside the pyramid");
      await click("Return to tablet");
      await arrive("Earth tablet · Walk among pyramids");
    }
    if (name === "Air tablet") {
      await click("Scry C · Water of Air");
      await arrive("Air tablet · Inside the pyramid");
      await view("cloud-chamber");
      await click("Enable sound");
      await c.waitFor("!!" + button("Mute sound"), 3000);
      await click("Rise through the apex");
      await arrive("Air tablet · Above the clouds");
      await view("clouds");
      await click("Mute sound");
      await click("Return to tablet");
      await arrive("Air tablet · Walk among pyramids");
    }
    check(
      name + " has no Fire study",
      await c.evaluate("!" + button("Scry x · Water of Fire")),
    );
  }
  await click("Halls");
  await arrive("Neophyte · Enter hall");
  await key("Escape");
  await c.waitFor("!" + canvas, 5000);
  check(
    "focus returned",
    await c.evaluate("document.activeElement===" + button("Explore on screen")),
  );
  await c.send("Page.navigate", { url: base + "/vr/enochian" });
  await c.waitFor("!!" + button("Explore on screen"), 30000);
  await sleep(950);
  check(
    "five direct tablet options",
    await c.evaluate("document.querySelectorAll('select option').length===5"),
  );
  await click("Explore on screen");
  await c.waitFor("!!" + canvas, 30000);
  await c.evaluate("window.firstCanvas=" + canvas + ";true");
  await arrive("Water tablet · Walk among pyramids");
  await click("Choose a tablet");
  await click("Back");
  await arrive("Water tablet · Walk among pyramids");
  await view("field");
  // Aim at the light above A from the far edge, then down at the glyph.
  const bounds = await c.evaluate(canvas + ".getBoundingClientRect().toJSON()");
  const f = bounds.height / 2 / Math.tan((65 * Math.PI) / 360);
  const mouse = async (type, x, y) =>
    c.send("Input.dispatchMouseEvent", {
      type,
      x: bounds.x + bounds.width / 2 + x,
      y: bounds.y + bounds.height / 2 + y,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
  async function tap(x, y) {
    await mouse("mousePressed", x, y);
    await mouse("mouseReleased", x, y);
    await sleep(420);
  }
  const depth = 58.95 * Math.cos(0.17) - 1.52 * Math.sin(0.17);
  await tap((-17 * f) / depth, f * Math.tan(Math.atan2(-1.52, 58.95) - 0.17));
  check(
    "distant letter teleports",
    await c.evaluate("!!" + button("Scry A · Air of Water")),
  );
  await mouse("mousePressed", 0, -bounds.height * 0.44);
  await mouse("mouseMoved", 0, bounds.height * 0.42);
  await mouse("mouseReleased", 0, bounds.height * 0.42);
  await sleep(380);
  await view("summit");
  await tap(0, 0);
  await arrive("Water tablet · Inside the pyramid");
  await view("air");
  await click("Latin letters");
  await c.waitFor("!!" + button("Enochian letters"), 3000);
  await click("Rise through the apex");
  await arrive("Water tablet · Above the falls");
  await view("falls");
  await click("Enochian letters");
  await click("Return inside");
  await arrive("Water tablet · Inside the pyramid");
  await key("Escape");
  await arrive("Water tablet · Walk among pyramids");
  await tap(0, 0);
  await arrive("Water tablet · Inside the pyramid");
  check("shared marks and falls shaders compile", !shaderError);
  await click("Close 3D view");
  for (const lang of ["en", "he"]) {
    for (const path of ["", "/temples", "/enochian"]) {
      await c.send("Page.navigate", {
        url: base + (lang === "he" ? "/he" : "") + "/vr" + path,
      });
      await c.waitFor(
        path
          ? "!!" + button(lang === "he" ? "סיור על המסך" : "Explore on screen")
          : `!!document.querySelector('a[href="${lang === "he" ? "/he" : ""}/vr/enochian"] img')`,
        30000,
      );
      const posters =
        '[...document.querySelectorAll("img[data-nimg][loading=eager]")]';
      await c.waitFor(posters + ".length===" + (path ? 1 : 2), 5000);
      await sleep(650);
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
          await sleep(180);
          const name =
            (path.slice(1) || "hub") + "-" + lang + "-" + width + "-" + theme;
          check(
            name,
            await c.evaluate(
              "document.documentElement.scrollWidth<=innerWidth && " +
                posters +
                ".every(i=>i.naturalWidth>0)",
            ),
          );
          const { data } = await c.send("Page.captureScreenshot", {
            format: "png",
          });
          writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
        }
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
