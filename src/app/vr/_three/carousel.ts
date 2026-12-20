import { Group, Vector3, type WebGLRenderer } from "three";
import type { controls } from "@/app/gd/halls/_three/plaques";
import { GD_HALLS } from "@/render/contracts/gdHall";
import type { GatewayOptions } from "../options";
import { portal, stage } from "./art";
import { jump, slot } from "./navigation";
import { windowInto } from "./window";

/** Three visible doors and at most one incoming door. Only the public
 * Neophyte scene is built before entry. Other doors load amber stills. */
export function carousel(
  ui: ReturnType<typeof controls>,
  options: GatewayOptions,
  stereo: boolean,
  passthrough: boolean,
  invalidate: () => void,
  select: (index: number) => void,
  exit: () => void,
  pickTablet: () => void,
) {
  const root = new Group(),
    doors = new Group();
  const backdrop = passthrough ? null : stage();
  if (backdrop) root.add(backdrop.root);
  root.add(doors);
  const neophyte = GD_HALLS.findIndex((h) => h.slug === "neophyte");
  const preview = windowInto(options.plans[neophyte], stereo, invalidate);
  const live = new Map<number, ReturnType<typeof portal>>();
  let index = neophyte,
    shift = 0;
  function arrange(offset: number) {
    const retained = new Set<number>();
    for (let step = -2; step <= 2; step++) {
      const at = step + offset,
        distance = Math.abs(at);
      if (distance >= 2) continue;
      const i = slot(index + step);
      retained.add(i);
      let door = live.get(i);
      if (!door) {
        door = portal(GD_HALLS[i].slug, invalidate);
        live.set(i, door);
        doors.add(door.root);
        if (i === neophyte) door.root.add(...preview.panes);
      }
      const { root: frame } = door;
      const size = distance <= 1 ? 1 - 0.2 * distance : 0.8 * (2 - distance);
      frame.scale.setScalar(size);
      frame.rotation.y = -at * 0.32;
      frame.position.set(2.1 * at, 0.05 * distance, -3.6);
      if (offset === 0) {
        const choose = () => select(i);
        ui.button(frame, "", choose, 0, 0.09, 2.06, 2.38, 0.12);
        ui.button(frame, options.labels[i], choose, 0, -1.23, 1.55, 0.29, 0.12);
      }
    }
    for (const [i, door] of live) {
      if (!retained.has(i)) {
        door.dispose();
        live.delete(i);
      }
    }
  }
  function settle() {
    ui.clear();
    arrange(0);
    if (!stereo) return;
    ui.button(doors, options.exit, exit, 0.96, 1.57, 0.65, 0.24, -3.55);
    ui.button(
      doors,
      options.selectTablet,
      pickTablet,
      -0.47,
      1.57,
      1.8,
      0.24,
      -3.55,
    );
    const actions = [options.previous, options.enter, options.next];
    actions.forEach((text, i) =>
      ui.button(
        doors,
        text,
        () => (i === 1 ? select(index) : select(jump(index, i - 1))),
        (i - 1) * 1.42,
        -1.63,
        1.25,
        0.22,
        -3.55,
      ),
    );
  }
  return {
    root,
    get busy() {
      return shift !== 0;
    },
    show(next: number, delta: number) {
      index = next;
      shift = delta;
      ui.clear();
      root.visible = true;
      if (!shift) settle();
      else arrange(shift);
      invalidate();
    },
    hide() {
      shift = 0;
      root.visible = false;
      ui.clear();
    },
    tick(dt: number, renderer: WebGLRenderer, eyes: Vector3[]) {
      if (shift) {
        const d = Math.sign(shift);
        shift = d * Math.max(0, Math.abs(shift) - dt / 0.32);
        const u = Math.abs(shift);
        if (shift) arrange(d * u * u * (3 - 2 * u));
        else settle();
        invalidate();
      }
      if (live.has(neophyte)) {
        const origin = new Vector3(0, doors.position.y + root.position.y, 0);
        preview.draw(
          renderer,
          eyes.map((p) => p.clone().sub(origin)),
        );
      }
    },
    center(height: number) {
      doors.position.y = 1.65;
      root.position.y = height - 1.65;
    },
    refresh: preview.refresh,
    dispose() {
      for (const door of live.values()) door.dispose();
      preview.dispose();
      backdrop?.dispose();
    },
  };
}
