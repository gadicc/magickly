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
    '[...document.querySelectorAll("button,main [role=group] a")].find(b=>b.textContent.trim()===' +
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
      "!!document.querySelector('main canvas') && document.querySelector('#office')!==null",
      30000,
    );
    await sleep(600);
    check(
      "one live view " + locale,
      await c.evaluate("document.querySelectorAll('main canvas').length===1"),
    );
    await c.evaluate(
      "window.firstOfficerCanvas=document.querySelector('main canvas');true",
    );
    check(
      "profiles render before hydration " + locale,
      await c.evaluate(`(async()=>{
      const links = [...document.querySelectorAll('main [role=group] a')];
      if(links.length!==11) return false;
      for(const a of links){
        const res = await fetch(a.href);
        if(!res.ok) return false;
        const page = new DOMParser().parseFromString(await res.text(), "text/html");
        const path = a.pathname.replace(/^\\/he\\//, "/");
        if(page.querySelector("h1#office")?.textContent!==a.textContent ||
          page.querySelector("link[rel=canonical]")?.href!=="https://magick.ly"+a.pathname ||
          page.querySelector("meta[property='og:image']")?.content!=="https://magick.ly/og"+path+".png" ||
          !page.querySelector("main section img[src*='/pics/neophyte/']")?.alt) return false;
      }
      return true;
    })()`),
    );
    const selected = () =>
      c.evaluate(
        'document.querySelector("main [role=group] a[aria-current]")?.textContent ?? ""',
      );
    if (locale) {
      await c.waitFor(
        'location.pathname==="/he/gd/officers/hegemon" && document.querySelector("#office").textContent==="הגמון"',
        8000,
      );
      check("Hebrew deep link", (await selected()) === "הגמון");
    } else {
      check("Imperator opens the study", (await selected()) === "Imperator");
      check(
        "all stations and godforms on the index",
        await c.evaluate(
          "document.querySelectorAll('main tbody tr').length===11",
        ),
      );
      await c.evaluate(
        "window.scrollTo(0,document.body.scrollHeight);document.querySelector('main tbody a').click();true",
      );
      await c.waitFor("location.pathname==='/gd/officers/imperator'", 8000);
      check(
        "comparison returns to the viewer",
        await c.evaluate(
          "document.querySelector('main canvas').getBoundingClientRect().top>=0 && document.querySelector('main canvas').getBoundingClientRect().top<innerHeight",
        ),
      );
      for (const [direction, role] of [
        ["Previous", "sentinel"],
        ["Next", "imperator"],
        ["Next", "praemonstrator"],
      ]) {
        await c.evaluate(
          `document.querySelector('a[aria-label="${direction} officer"]').click();true`,
        );
        await c.waitFor(
          `location.pathname==="/gd/officers/${role}" && document.querySelector("h1#office")?.textContent.toLowerCase()==="${role}"`,
          8000,
        );
        check(
          direction + " " + role,
          (await selected())?.toLowerCase() === role,
        );
      }
      await click("Imperator");
      check(
        "viewer persists across routes",
        await c.evaluate(
          "window.firstOfficerCanvas===document.querySelector('main canvas')",
        ),
      );
    }
    for (const width of [1440, 768, 375, 320])
      for (const theme of ["light", "dark"]) {
        await size(width, theme);
        await shot((locale ? "he" : "en") + "-" + width + "-" + theme);
        check(
          [locale || "en", width, theme].join(" "),
          await c.evaluate(
            `(() => {
              const row = document.querySelector("main canvas").parentElement.nextElementSibling;
              const buttons = [...row.querySelectorAll("button")];
              if (buttons.length !== 6 || buttons.some(b => b.getBoundingClientRect().top !== buttons[0].getBoundingClientRect().top)) return false;
              const choice = document.querySelector("main [role=group] a[aria-current]");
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
      await c.waitFor('location.pathname==="/he/gd/officers/sentinel"', 8000);
      await shot("he-sentinel");
      check(
        "both Hebrew names fit at 320 px",
        await c.evaluate(
          'location.pathname==="/he/gd/officers/sentinel" && document.querySelector("#office").textContent==="סנטינל / פיילאקס" && document.documentElement.scrollWidth<=innerWidth+1',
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
        'document.querySelector("#office").textContent===' +
          JSON.stringify(name),
        8000,
      );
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
