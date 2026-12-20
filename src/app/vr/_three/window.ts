import {
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { furnish } from "@/app/gd/halls/_three/model";
import { room } from "@/app/gd/halls/_three/room";
import type { ScenePlan } from "@/app/gd/halls/scenePlan";

/** Only Neophyte gets a live preview. Draw through a fixed opening, shifting
 * the frustum with each eye so leaning reveals a different part of the hall. */
export function windowInto(
  plan: ScenePlan,
  stereo: boolean,
  invalidate: () => void,
) {
  const scene = new Scene();
  const hall = room(plan, 0.5);
  // The preview lens sits in the Hiereus's station. A head turn could
  // otherwise cut through his body and sword. Only omit him in this pane.
  hall.parts = hall.parts.filter(
    (p) => p.type !== "officer" || p.kind !== "hiereus",
  );
  const altar = hall.parts.find((p) => p.type === "altar")!;
  let dirty = true;
  const model = furnish(hall, () => {
    dirty = true;
    invalidate();
  });
  model.lighting(false);
  scene.add(model.root);
  const lens = new PerspectiveCamera(59, 0.8, 0.03, 30);
  const geometry = new PlaneGeometry(1.61, 2.01);
  const eyes = Array.from({ length: stereo ? 2 : 1 }, (_, i) => {
    const target = new WebGLRenderTarget(512, 640);
    const pane = new Mesh(
      geometry,
      new MeshBasicMaterial({ map: target.texture }),
    );
    if (stereo) pane.layers.set(i + 1);
    return { target, pane, last: new Vector3(Infinity, 0, 0) };
  });
  return {
    panes: eyes.map((e) => e.pane),
    refresh() {
      dirty = true;
    },
    draw(renderer: WebGLRenderer, positions: Vector3[]) {
      const dest = renderer.getRenderTarget(),
        enabled = renderer.xr.enabled;
      try {
        renderer.xr.enabled = false;
        for (const [i, eye] of eyes.entries()) {
          const offset = positions[i] ?? positions[0];
          if (!dirty && offset.distanceToSquared(eye.last) < 0.000025) continue;
          eye.last.copy(offset);
          const { x, y, z } = offset;
          lens.position.set(altar.x + x, 1.62 + y, 3.46 + z);
          lens.rotation.x = -0.115;
          // Aim through the same rectangle as the visitor moves.
          lens.setViewOffset(3.12, 3.9, -x, y, 3.12, 3.9);
          lens.zoom = Math.max(0.2, 1 + z / 3.46);
          lens.updateProjectionMatrix();
          renderer.setRenderTarget(eye.target);
          renderer.render(scene, lens);
        }
        dirty = false;
      } finally {
        renderer.setRenderTarget(dest);
        renderer.xr.enabled = enabled;
      }
    },
    dispose() {
      model.dispose();
      geometry.dispose();
      for (const { target, pane } of eyes) {
        pane.material.dispose();
        target.dispose();
      }
    },
  };
}
