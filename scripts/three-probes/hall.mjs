// A first visit and a return from full screen. Only the flat page until requested.
import { writeFileSync } from "node:fs";
import { FIBER, launch, report, setup, sleep } from "./lib.mjs";

const { base, out } = setup("hall");
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });
const c = await launch();
const button = (name) =>
  '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===' +
  JSON.stringify(name) +
  ")";
const click = async (name) => {
  await c.waitFor(button(name) + "!=null", 15000);
  await c.evaluate(button(name) + ".click(); true");
  await sleep(350);
};
const view =
  "document.querySelector('[aria-roledescription=\"3D view\"] canvas')";
const state = () =>
  c.evaluate(
    "(()=>{const f=" +
      FIBER +
      ";return [f.live.viewer.frames,...f.camera.position.toArray(),f.live.viewer.renderer.info.render.calls]})()",
  );
// Overview fits vary with aspect ratio. Compare the actual instance
// transforms, excluding transient object IDs and the screen camera.
const geometry = () =>
  c.evaluate(`(() => {
 const meshes=${FIBER}.live.model.root.children.filter(m=>m.isInstancedMesh);
 return JSON.stringify(meshes.map(m=>[m.geometry.type,...m.instanceMatrix.array]));
})()`);
const shot = async (name) => {
  await sleep(400);
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(out + "/" + name + ".png", Buffer.from(data, "base64"));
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
const align = async () => {
  await c.evaluate(
    view + '.scrollIntoView({block:"center",behavior:"instant"});true',
  );
  await sleep(350);
};
const open = async (path) => {
  await c.send("Page.navigate", { url: base + path });
  await c.waitFor(button("Explore in 3D") + "!=null", 30000);
  await sleep(1100);
  check(
    "flat until requested " + path,
    await c.evaluate(
      "!" +
        view +
        " && !performance.getEntriesByType('resource').some(r=>r.name.includes('/hall-panels/'))",
    ),
  );
  await click("Explore in 3D");
  await c.waitFor(
    "!!" +
      view +
      ' && !document.body.innerText.includes("Loading the 3D view")',
    30000,
  );
  await align();
};
// Position a study camera square to the Earth tablet, then use real
// pointer events for its controls. Both toggles are visible before activation.
async function tablet() {
  await c.evaluate(`(() => {
    const {camera,live}=${FIBER};
    const m=live.model.root.getObjectByName("tablet-earth");
    camera.fov = 65;
    camera.updateProjectionMatrix();
    camera.position.copy(m.position);
    camera.quaternion.copy(m.quaternion);
    camera.translateZ(m.scale.y*1.07);
    camera.translateY(-m.scale.y*.08);
    camera.updateMatrixWorld();
    live.viewer.invalidate();
    return true;
  })()`);
  await shot("tablet-flat");
  const press = async (part) => {
    const [x, y] = await c.evaluate(`(() => {
      const {camera,live}=${FIBER};
      const m=live.model.root.getObjectByName("tablet-${part}");
      const p=m.getWorldPosition(camera.position.clone()).project(camera);
      const r=live.viewer.renderer.domElement.getBoundingClientRect();
      return [r.left+(1+p.x)*r.width/2,r.top+(1-p.y)*r.height/2];
    })()`);
    for (const type of ["mousePressed", "mouseReleased"])
      await c.send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
    await sleep(350);
  };
  const face = `(${FIBER}).live.model.root.getObjectByName("tablet-earth")`;
  check(
    "no alternate textures until requested",
    await c.evaluate(
      "!performance.getEntriesByType('resource').some(r=>/tablet-earth-/.test(r.name))",
    ),
  );
  await press("shape");
  await c.waitFor(face + ".children[0]?.visible", 5000);
  await shot("tablet-raised");
  await press("script");
  await c.waitFor(
    face +
      ".material.map.image.src.endsWith('tablet-earth-pyramids-latin.webp')",
    5000,
  );
  await shot("tablet-latin");
  await press("shape");
  await c.waitFor(
    face + ".material.map.image.src.endsWith('tablet-earth-latin.webp')",
    5000,
  );
  check(
    "flat again, Latin retained",
    await c.evaluate("!" + face + ".children[0].visible"),
  );
  check(
    "controls stay visible",
    await c.evaluate(
      `!!(${FIBER}).live.model.root.getObjectByName("tablet-script")`,
    ),
  );
  await press("enter");
  await c.waitFor('!!document.querySelector("dialog[open] canvas")', 10000);
  await sleep(600);
  await shot("tablet-study");
  const square = async () => {
    const [x, y] = await c.evaluate(`(() => {
      const r=document.querySelector("dialog[open] canvas").getBoundingClientRect();
      return [r.left+r.width*.52,r.top+r.height*.5];
    })()`);
    for (const type of ["mousePressed", "mouseReleased"])
      await c.send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
  };
  await square();
  await c.waitFor(
    'document.querySelector("dialog[open]").textContent.includes("Row ")',
    5000,
  );
  await sleep(500);
  await shot("tablet-square");
  await square();
  await c.waitFor(
    'document.querySelector("dialog[open]").textContent.includes("Select a square")',
    5000,
  );
  await click("Walk among pyramids");
  await sleep(1200);
  await shot("tablet-field");
  await click("Return to hall");
  await c.waitFor('!document.querySelector("dialog[open] canvas")', 5000);
}
try {
  await size(1440, "light");
  await open("/gd/halls/neophyte");
  check("shareable view", await c.evaluate("location.search==='?3d=1'"));
  await c.evaluate("history.back();true");
  await c.waitFor("!" + view + " && !location.search", 8000);
  await c.evaluate("history.forward();true");
  await c.waitFor("!!" + view, 8000);
  await align();
  const coloured = await c.evaluate(`(() => {
    const cast = (${FIBER}).live.model.root.children.filter(m => m.isInstancedMesh && m.material.vertexColors);
    return cast.map(m => {
      m.geometry.computeBoundingBox();
      return [m.geometry.boundingBox.max.y, m.geometry.index.count / 3 * m.count, m.geometry.name];
    });
  })()`);
  const figures = coloured.filter(([height]) => height > 1);
  check(
    "five coloured altar meshes below 16 cm",
    coloured
      .filter(([height]) => height < 0.16)
      .map(([, , name]) => name)
      .sort()
      .join(",") === "bread,cup,lamp,rose,salt",
  );
  const seated = figures.filter(([height]) => height < 1.5);
  const triangles = figures.reduce((sum, [, n]) => sum + n, 0);
  check(
    "six seated stations and five standing figures",
    seated.length === 6 && figures.length === 11,
    triangles + " figure triangles",
  );
  const first = await state();
  const layout = await geometry();
  await shot("overview");
  check(
    "one frame on demand, then idle",
    (await state())[0] === first[0],
    first.join(", "),
  );
  for (const [name, y, z] of [
    ["altar", 0.5, 0],
    ["hegemon", 0.86, -2.5],
  ]) {
    const [x, top] = await c.evaluate(`(() => {
      const f=${FIBER}, r=f.live.viewer.renderer.domElement.getBoundingClientRect();
      const p=f.camera.position.clone().set(0,${y},${z}).project(f.camera);
      return [r.left+(1+p.x)*r.width/2,r.top+(1-p.y)*r.height/2];
    })()`);
    for (const type of ["mousePressed", "mouseReleased"])
      await c.send("Input.dispatchMouseEvent", {
        type,
        x,
        y: top,
        button: "left",
        clickCount: 1,
      });
    await shot("focus-" + name);
    const span = await c.evaluate(`(() => {
      const {camera,live}=${FIBER};
      const p = live.orbit.target;
      return [p.y,p.z,camera.position.distanceTo(p)*2*Math.tan(camera.fov*Math.PI/360)];
    })()`);
    check(
      "frames " + name,
      Math.abs(span[0] - y) < 0.01 &&
        Math.abs(span[1] - z) < 0.01 &&
        span[2] < y * 3,
      span.join(", "),
    );
    await click("Reset");
    check(
      "restores overview after " + name,
      (await state())
        .slice(1, 4)
        .every((v, i) => Math.abs(v - first[i + 1]) < 0.001),
    );
  }
  await click("Walk inside");
  const start = await state();
  check("at eye level", start[2] === 1.58, start.join(", "));
  await align();
  await shot("study");
  await c.evaluate(view + ".parentNode.focus();true");
  for (const type of ["rawKeyDown", "keyUp"])
    await c.send("Input.dispatchKeyEvent", {
      type,
      key: "w",
      code: "KeyW",
      windowsVirtualKeyCode: 87,
    });
  await sleep(600);
  const after = await state();
  check("walk toward altar", after[3] < start[3], after.join(", "));
  const art = await c.evaluate(
    "(" +
      FIBER +
      ").live.model.root.children.filter(m=>m.name && m.material?.map?.image?.naturalWidth).map(m=>m.name)",
  );
  check(
    "eleven officer lamens, both banners and two illustrated shafts",
    new Set(art).size === 15,
    art.join(", "),
  );
  await click("Ceremonial light");
  const flame = await state();
  await sleep(300);
  check("ceremonial light moves", (await state())[0] > flame[0]);
  await click("Full screen");
  await c.waitFor("!!document.querySelector('[role=\"dialog\"] canvas')");
  await shot("ceremonial");
  await c.evaluate(
    `document.querySelector('[role="dialog"] canvas').parentElement.focus();true`,
  );
  for (const type of ["rawKeyDown", "keyUp"])
    await c.send("Input.dispatchKeyEvent", {
      type,
      key: "w",
      code: "KeyW",
      windowsVirtualKeyCode: 87,
    });
  await sleep(500);
  check("walk in full screen", (await state())[3] < after[3]);
  check(
    "one canvas in full screen",
    await c.evaluate(
      "document.querySelectorAll('[aria-roledescription=\"3D view\"] canvas').length===1",
    ),
  );
  await c.evaluate("history.back();true");
  await c.waitFor("!document.querySelector('[role=\"dialog\"] canvas')");
  await click("Study light");
  for (const width of [1440, 768, 375, 320]) {
    for (const theme of ["light", "dark"]) {
      await size(width, theme);
      await align();
      await shot(width + "-" + theme);
      if (width <= 375) {
        check(
          width + " camera row, hall options " + theme,
          await c.evaluate(`(() => {
            const row = document.querySelector('button[aria-label="Full screen"]').parentElement;
            const oneLine = els => new Set([...els].map(b => b.getBoundingClientRect().top)).size === 1;
            return oneLine(row.querySelectorAll("button")) &&
              (innerWidth < 375 || oneLine(row.nextElementSibling.querySelectorAll("button,select")));
          })()`),
        );
      }
      check(
        width + " " + theme + " fits",
        await c.evaluate("document.documentElement.scrollWidth<=innerWidth"),
      );
    }
  }
  const [x, y] = await c.evaluate(
    "(()=>{const b=" +
      view +
      ".getBoundingClientRect();return [b.left+b.width*.25,b.top+b.height*.85]})()",
  );
  const before = await state();
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await sleep(500);
  check("tap a clear tile", (await state())[3] !== before[3]);
  await click("Floor plan");
  check(
    "back to the drawing",
    await c.evaluate("!" + view + ' && !!document.querySelector("figure img")'),
  );
  await size(1440, "light");
  await open("/gd/halls/editor#preset=neophyte");
  await shot("editor");
  check(
    "editor uses the same hall",
    layout.length > 100 && (await geometry()) === layout,
  );
  await click("Walk inside");
  const entry = await state();
  check(
    "same starting position at different aspect ratios",
    entry.slice(1, 4).every((v, i) => Math.abs(v - start[i + 1]) < 1e-6),
  );
  const groups = {
    zelator: 2,
    theoricus: 2,
    practicus: 3,
    philosophus: 4,
    portal: 2,
  };
  let zelator, editor;
  for (const [grade, count] of Object.entries(groups)) {
    for (let n = 1; n <= count; n++) {
      const slug = grade + "-" + n;
      await open("/gd/halls/" + slug);
      const ready = `(()=>{const meshes=(${FIBER}).live.model.root.children.filter(m=>m.name);return meshes.length && meshes.every(m=>m.material.map?.image?.naturalWidth>0)})()`;
      await c.waitFor(ready, 15000);
      check(
        slug + " loads local art and enables walking",
        await c.evaluate(
          "!" +
            button("Walk inside") +
            ".disabled && performance.getEntriesByType('resource').some(r=>r.name.includes('/hall-panels/'))",
        ),
      );
      const artwork = {
        "zelator-2": ["shewbread", 1280, 1280],
        "theoricus-2": ["board-serpent", 640, 960],
        "practicus-3": ["board-gardenOfEden", 640, 960],
        "philosophus-4": ["board-theFall", 640, 960],
      }[slug];
      if (artwork) {
        const [name, w, h] = artwork;
        check(
          slug + " shows " + name,
          await c.evaluate(`(() => {
          const m = (${FIBER}).live.model.root.getObjectByName("${name}");
          const image = m?.material.map?.image;
          return m?.visible && image?.naturalWidth===${w} && image.naturalHeight===${h}
            && Math.abs(m.scale.x/m.scale.y-${w / h})<1e-6
            && (m.name!=="shewbread" || Math.abs(m.position.y-0.902)<1e-6 && m.rotation.x===-Math.PI/2);
        })()`),
        );
      }
      if (grade === "portal") {
        check(
          slug + " shows all three Adept badges",
          await c.evaluate(`(() => {
          const root = (${FIBER}).live.model.root;
          return ["chief","second","third"].every(role=>root.getObjectByName("portal-"+role+"Adept")?.visible);
        })()`),
        );
      }
      if (slug === "zelator-1") await tablet();
      if (slug === "zelator-2") {
        zelator = await geometry();
        editor = await c.evaluate(
          "document.querySelector('a[href*=\"editor#preset=\"]').getAttribute('href')",
        );
        for (const width of [375, 768, 1440])
          for (const theme of ["dark", "light"]) {
            await size(width, theme);
            await align();
            await shot(slug + "-" + width + "-" + theme);
            check(
              slug + " fits " + width + " " + theme,
              await c.evaluate(
                "document.documentElement.scrollWidth<=innerWidth",
              ),
            );
          }
      }
      await click("Walk inside");
      await align();
      await shot(slug);
      check(slug + " at eye level", (await state())[2] === 1.58);
    }
  }
  await open(editor);
  check(
    "editor resolves the second Zelator layout",
    zelator === (await geometry()),
  );
} catch (error) {
  check("script", false, String(error).slice(0, 500));
  await shot("error");
} finally {
  c.close();
  c.proc.kill();
}
report(results);
