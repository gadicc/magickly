import { writeFileSync } from "node:fs";
import { FIBER, launch, report, setup, sleep } from "./lib.mjs";

const { base, out } = setup("officers");
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const shot = async (name) => {
  await sleep(350);
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
};
const click = async (name) => {
  await c.evaluate(
    '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===' +
      JSON.stringify(name) +
      ").click();true",
  );
  await sleep(150);
};
const size = async (width, theme) => {
  await c.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 900,
    deviceScaleFactor: 1,
    mobile: width < 800,
  });
  await c.send("Emulation.setTouchEmulationEnabled", { enabled: width < 800 });
  await c.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: theme }],
  });
};
const frame = () => c.evaluate(FIBER + ".live.viewer.frames");
try {
  for (const locale of ["", "/he"]) {
    await size(1440, "light");
    await c.send("Page.navigate", {
      url: base + locale + "/gd/officers" + (locale ? "#hegemon" : ""),
    });
    await c.waitFor(
      "!!document.querySelector('main canvas') && document.querySelector('h2#office')!==null",
      30000,
    );
    await sleep(600);
    check(
      "one live view " + locale,
      await c.evaluate("document.querySelectorAll('main canvas').length===1"),
    );
    const selected = () =>
      c.evaluate(
        'document.querySelector("main [role=group] button[aria-pressed=true]")?.textContent ?? ""',
      );
    if (locale) {
      check("Hebrew deep link", (await selected()) === "הגמון");
    } else {
      check("Imperator opens the study", (await selected()) === "Imperator");
      for (const [direction, role] of [
        ["Previous", "sentinel"],
        ["Next", "imperator"],
        ["Next", "praemonstrator"],
      ]) {
        await c.evaluate(
          `document.querySelector('button[aria-label="${direction} officer"]').click();true`,
        );
        await c.waitFor(`location.hash==="#${role}"`, 3000);
        check(
          direction + " " + role,
          (await selected())?.toLowerCase() === role,
        );
      }
      await click("Imperator");
    }
    for (const width of [1440, 768, 375, 320])
      for (const theme of ["light", "dark"]) {
        await size(width, theme);
        await shot((locale ? "he" : "en") + "-" + width + "-" + theme);
        check(
          [locale || "en", width, theme].join(" "),
          await c.evaluate(
            `(() => {
              const choice = document.querySelector("main [role=group] button[aria-pressed=true]");
              const rect = choice.getBoundingClientRect();
              const strip = choice.parentElement.getBoundingClientRect();
              return document.documentElement.scrollWidth <= innerWidth + 1 &&
                document.querySelector("main canvas").clientWidth > 200 &&
                rect.left >= strip.left - 1 && rect.right <= strip.right + 1;
            })()`,
          ),
        );
      }
    if (locale) {
      await click("סנטינל / פיילאקס");
      await shot("he-sentinel");
      check(
        "both Hebrew names fit at 320 px",
        await c.evaluate(
          'location.hash==="#sentinel" && document.querySelector("#office").textContent==="סנטינל / פיילאקס" && document.documentElement.scrollWidth<=innerWidth+1',
        ),
      );
      continue;
    }
    await size(1440, "dark");
    await sleep(450);
    for (const name of [
      "Hegemon",
      "Hiereus",
      "Hierophant",
      "Past Hierophant",
      "Praemonstrator",
      "Imperator",
      "Cancellarius",
      "Dadouchos",
      "Stolistes",
      "Sentinel",
      "Keryx",
    ]) {
      await click(name);
      await c.waitFor(
        FIBER + ".live.model.root.children[0].children[1].visible",
        6000,
      );
      if (name === "Past Hierophant") {
        await shot("past");
        check(
          "smaller jewel and no implement shortcut",
          await c.evaluate(
            FIBER +
              '.live.model.root.children[0].children[1].geometry.parameters.width===0.075 && ![...document.querySelectorAll("dt button")].some(b=>b.textContent==="Implements")',
          ),
        );
        await click("Lamen");
        await shot("jewel");
      }
      if (name === "Hierophant") {
        await shot("current");
        await click("Sashes");
        await shot("crossed");
        check(
          "sashes in seated pose",
          await c.evaluate(FIBER + ".live.orbit.target.z.toFixed(2)==='0.05'"),
        );
      }
      if (["Hiereus", "Imperator", "Sentinel"].includes(name)) {
        await click("Implements");
        await shot("stage-" + name);
        check(
          name + " costume prop",
          await c.evaluate(
            FIBER +
              ".live.orbit.target.z.toFixed(2)==='" +
              (name === "Sentinel" ? "0.22" : "0.13") +
              "' && document.activeElement.hasAttribute('aria-roledescription')",
          ),
        );
      }
      check(
        name,
        await c.evaluate(
          'document.querySelector("#office").textContent===' +
            JSON.stringify(name) +
            ' && document.querySelectorAll("dl dt").length===8',
        ),
      );
    }
    for (const part of [
      "Robe",
      "Sashes",
      "Nemyss",
      "Collar",
      "Lamen",
      "Implements",
    ]) {
      await click(part);
      await shot("inspect-" + part);
      check(
        "inspect " + part,
        await c.evaluate(
          FIBER +
            ".live.orbit.target.y>0 && document.activeElement.hasAttribute('aria-roledescription')",
        ),
      );
    }
    await click("Detail");
    await shot("detail");
    await click("Back view");
    await shot("back");
    await click("Front");
    await shot("keryx");
    const idle = await frame();
    await sleep(350);
    check("stationary when idle", idle === (await frame()));
    for (const [action, name] of [
      ["Walk and turn", "walk"],
      ["Sit and rise", "sit"],
    ]) {
      await click(action);
      await c.waitFor(FIBER + ".live.clip.time>1.97", 12000);
      await click("Pause");
      const stopped = await frame();
      await shot(name);
      check(name + " pauses", stopped === (await frame()) && stopped > idle);
      await click("Resume");
      await c.waitFor(FIBER + ".live.clip.time>2.15", 6000);
    }
    await click("Front");
    check("returns to standing", await c.evaluate("!" + FIBER + ".live.clip"));
    await click("Full screen");
    await c.waitFor('!!document.querySelector("[role=dialog] canvas")', 10000);
    await click("Close");
    await sleep(400);
    check(
      "one context after full screen",
      await c.evaluate("document.querySelectorAll('canvas').length===1"),
    );
  }
} catch (e) {
  check("script", false, String(e).slice(0, 380));
  await shot("error");
} finally {
  c.close();
  c.proc.kill();
}
report(results);
