// Offline capture only. The live gallery and hall supply all figure and scene geometry.
import * as T from "three";
import { furnish } from "../../src/app/gd/halls/_three/model";
import { room } from "../../src/app/gd/halls/_three/room";
import { scenePlan } from "../../src/app/gd/halls/scenePlan";
import { actor } from "../../src/app/gd/officers/_three/actor";
import { portraitLights } from "../../src/app/gd/officers/_three/lights";
import { offices } from "../../src/app/gd/officers/offices";
import { amber, portalCamera } from "./amber.mjs";

export async function capture({ art, hall, keys, previews }) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = T.NeutralToneMapping;
  const manager = T.DefaultLoadingManager;
  manager.setURLModifier((url) => art[url] ?? url);
  const frames = {};
  for (const key of keys) {
    const scene = new T.Scene();
    const preview = previews[key];
    const wide = key === "west" || key === "east" || key === "altar";
    const group = key === "chief-officers";
    const w = preview ? 512 : wide ? 1600 : 1056,
      h = preview ? 640 : wide ? 1000 : 1224;
    renderer.setSize(w, h);
    const ready = new Promise((resolve, reject) => {
      manager.onError = () => reject(Error("Missing artwork for " + key));
      manager.onLoad = () => resolve();
    });
    let camera;
    if (preview) {
      scene.background = new T.Color("#100915");
      const model = furnish(room(scenePlan(preview), 0.5), () => {});
      scene.add(model.root);
      model.lighting(true);
      renderer.toneMappingExposure = 1;
      await ready;
      renderer.render(scene, portalCamera(key));
      if (key !== "neophyte") frames[key] = amber(renderer.domElement);
      // Only deliberately shared 3D visits get a clear ceremonial still.
      model.lighting(false);
      renderer.toneMappingExposure = 2.25;
      renderer.render(scene, portalCamera(key, true));
      frames["tour-" + key] = renderer.domElement
        .toDataURL("image/webp", 0.91)
        .split(",")[1];
      model.dispose();
      continue;
    }
    if (wide) {
      const model = furnish(room(scenePlan(hall), 0.5), () => {});
      scene.add(model.root);
      const east = key === "east";
      model.lighting(east || key === "altar");
      renderer.toneMappingExposure = key === "west" ? 2.1 : 1;
      camera = new T.PerspectiveCamera(east ? 61 : 63, w / h, 0.02, 40);
      camera.position.set(...(east ? [-1.05, 2.03, 2.26] : [2.9, 2.64, -4.1]));
      camera.lookAt(...(east ? [0, 1.22, -2.4] : [-0.6, 1.05, 1.2]));
      if (key === "altar") {
        camera.fov = 43;
        camera.position.set(-0.05, 1.68, 0.34);
        camera.lookAt(0, 1.035, 0.02);
        camera.updateProjectionMatrix();
      }
    } else {
      scene.add(...portraitLights());
      const pose = (role, x, y, z, yaw) => {
        const office = offices.find((o) => o.role === role);
        const model = actor(
          group ? { ...office, seated: false } : office,
          () => {},
        );
        model.root.position.set(x, y, z);
        model.root.rotation.y = yaw;
        scene.add(model.root);
      };
      let half, centre;
      if (group) {
        pose("hiereus", -0.445, -0.1, -0.45, 0.33);
        pose("hegemon", 0.461, -0.1, -0.45, -0.33);
        pose("hierophant", 0, 0.096, 0.1, 0);
        half = 0.858;
        centre = 1.08;
      } else {
        pose(key, 0, 0, 0, 0.14);
        centre = offices.find((o) => o.role === key).seated ? 0.71 : 0.855;
        half = centre + 0.085;
      }
      camera = new T.OrthographicCamera(
        (-half * w) / h,
        (half * w) / h,
        half,
        -half,
        0.01,
        10,
      );
      camera.position.set(0, centre, 5);
      camera.lookAt(0, centre, 0);
    }
    await ready;
    renderer.render(scene, camera);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    const bg = ctx.createRadialGradient(
      w * 0.44,
      h * 0.46,
      0,
      w * 0.44,
      h * 0.46,
      h * 0.69,
    );
    bg.addColorStop(0, "#fff5d8");
    bg.addColorStop(0.61, "#d2b384");
    bg.addColorStop(1, "#a16d43");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(renderer.domElement, 0, 0);
    frames[key] = canvas.toDataURL("image/webp", 0.92).split(",")[1];
  }
  renderer.dispose();
  return frames;
}
