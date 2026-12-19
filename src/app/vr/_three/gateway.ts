import {
  Group,
  PerspectiveCamera,
  type Ray,
  Raycaster,
  Scene,
  Vector2,
} from "three";
import { furnish } from "@/app/gd/halls/_three/model";
import { controls, type Hit } from "@/app/gd/halls/_three/plaques";
import { type Room, room, scales } from "@/app/gd/halls/_three/room";
import { destination, walk } from "@/app/gd/halls/_three/visit";
import { GD_HALLS } from "@/render/contracts/gdHall";
import { type Orbit, orbit } from "@/three/orbit";
import { createViewer } from "@/three/viewer";
import type { GatewayOptions, ScreenAction } from "../options";
import { carousel } from "./carousel";
import { veil } from "./controls";
import { hasGrip, headset } from "./headset";
import { jump, slot } from "./navigation";

/** A session belongs to the gateway. Entering a hall replaces the contents
 * of the scene without navigating, acquiring a second session or moving the head. */
export function launch(
  box: HTMLElement,
  session: XRSession | null,
  onEnd: (failed: boolean) => void,
  options: GatewayOptions,
) {
  const scene = new Scene(),
    camera = new PerspectiveCamera(60, 1, 0.03, 60);
  scene.add(camera);
  const ui = controls(options.locale === "he"),
    curtain = veil();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const menuAnchor = new Group();
  scene.add(menuAnchor);
  camera.add(curtain.root);
  let index = GD_HALLS.findIndex((h) => h.slug === "neophyte"),
    size = 1,
    study = true,
    menu = false;
  let model: ReturnType<typeof furnish> | undefined, hall: Room | undefined;
  let walker: ReturnType<typeof walk> | undefined, orbiting: Orbit | undefined;
  let disposed = false,
    ended = false,
    center = true,
    anchor = true;
  let swap: (() => void) | undefined,
    progress = 0;
  const viewer = createViewer(box, { scene, camera, tick, resized: resize });
  const { renderer, invalidate } = viewer;
  const canvas = renderer.domElement;
  const status = document.createElement("span");
  status.setAttribute("role", "status");

  box.append(status);
  let gallery: ReturnType<typeof carousel>;
  let rig: ReturnType<typeof headset> | undefined;
  function resize() {
    camera.fov = hall
      ? 65
      : Math.max(56, (Math.atan(0.92 / camera.aspect) * 360) / Math.PI);
    camera.updateProjectionMatrix();
    orbiting?.fit();
  }
  function announce() {
    const text = options.labels[index] + (hall ? "" : ` · ${options.enter}`);
    canvas.setAttribute("aria-label", text);
    status.textContent = text;
  }
  function choose(next: number) {
    const d = next === slot(index + 1) ? 1 : next === slot(index - 1) ? -1 : 0;
    index = next;
    gallery.show(index, reduced ? 0 : d);
    status.removeAttribute("data-failure");
    if (!session) {
      const go = (next: number) => {
        if (hall) return;
        canvas.focus({ preventScroll: true });
        select(next);
      };
      options.display([
        { label: options.previous, run: () => go(jump(index, -1)) },
        {
          label: options.enter + " · " + options.labels[index],
          run: () => go(index),
        },
        { label: options.next, run: () => go(jump(index, 1)) },
      ]);
    }
    announce();
  }
  function select(next: number) {
    if (disposed || swap || gallery.busy) return;
    if (index !== next) {
      choose(next);
      return;
    }
    transition(enter);
  }
  function transition(change: () => void) {
    if (swap) return;
    orbiting?.letGo();
    swap = change;
    progress = 0;
    invalidate();
  }
  function release() {
    orbiting?.dispose();
    orbiting = undefined;
    walker = undefined;
    model?.dispose();
    model = undefined;
    hall = undefined;
    ui.clear();
    menu = false;
  }
  function home() {
    release();
    rig?.start({ x: 0, z: 0 });
    center = true;
    camera.position.set(0, session ? 0 : 1.65, 0);
    camera.rotation.set(0, 0, 0);
    camera.zoom = 1;
    camera.updateMatrixWorld();
    resize();
    choose(index);
  }
  function enter() {
    try {
      loadHall();
    } catch {
      // A bad preset must not end a working session.
      home();
      status.textContent = options.unavailable;
      status.setAttribute("data-failure", "");
      if (session)
        ui.button(
          gallery.root,
          options.unavailable,
          () => choose(index),
          0,
          2.64,
          2.35,
          0.24,
          -3,
        );
    }
  }
  function loadHall() {
    const next = room(options.plans[index], scales[size]);
    if (!next.walkable) throw new Error("Unsupported VR preset");
    const loaded = furnish(next, invalidate, options.tablets);
    release();
    gallery.hide();
    hall = next;
    model = loaded;
    model.lighting(study);
    scene.add(model.root);
    anchor = true;
    if (rig) rig.start(next.start);
    else {
      walker = walk(next, camera);
      orbiting = orbit(canvas, camera, {
        home: {
          azimuth: Math.atan2(next.start.x, next.start.z),
          elevation: 0.17,
          zoom: 1,
        },
        bounds: [
          [-next.edge, 0, next.east],
          [next.edge, 3.2, next.west],
        ],
        walk: walker,
        changed: invalidate,
        animate: viewer.animate,
        smooth: () => !reduced,
        clicked: (x, y) => {
          screenHit(x, y)?.select();
          invalidate();
        },
      });
    }
    resize();
    buttons();
    announce();
  }
  function buttons() {
    ui.clear();
    const actions: ScreenAction[] = [];
    const button = (
      label: string,
      action: () => void,
      x: number,
      y: number,
      w: number,
    ) => {
      if (session)
        ui.button(menuAnchor, label, action, x, y, w, 0.138, 0, true);
      else
        actions.push({
          label,
          run() {
            if (disposed || swap || !hall) return;
            canvas.focus({ preventScroll: true });
            action();
          },
        });
    };
    if (menu) {
      button(options.halls, () => transition(home), -0.37, 0.08, 0.55);
      button(options.resume, toggleMenu, 0.37, 0.08, 0.55);

      button(
        study ? options.ceremony : options.study,
        () => {
          study = !study;
          model?.lighting(study);
          buttons();
        },
        -0.37,
        -0.1,
        0.71,
      );
      button(
        options.size + " · " + (size + 1),
        () => {
          transition(() => {
            size = (size + 1) % scales.length;
            enter();
          });
        },
        0.37,
        -0.1,
        0.71,
      );
      button(options.exit, () => finish(false), 0, -0.4, 0.43);
    } else if (!session || !hasGrip(session.inputSources))
      button(options.menu, toggleMenu, 0, 0, 0.38);
    if (!session) options.display(actions);
    invalidate();
  }
  function toggleMenu() {
    if (swap || disposed) return;
    if (!hall) {
      rig?.start({ x: 0, z: 0 });
      return;
    }
    anchor = true;
    orbiting?.letGo();
    menu = !menu;
    buttons();
  }
  function hit(ray: Ray): Hit | undefined {
    if (swap || gallery.busy) return;
    const button = ui.pick(ray);
    if (button || menu || !hall) return button;
    const plaque = model?.boards?.pick(ray);
    if (plaque) return plaque;
    const point = destination(hall, ray);
    if (!point) return;
    return {
      point,
      floor: true,
      select() {
        if (rig) rig.teleport(point);
        else {
          walker?.go(point);
          orbiting?.fit();
        }
      },
    };
  }
  function screenHit(x: number, y: number) {
    const rect = canvas.getBoundingClientRect();
    const cast = new Raycaster();
    cast.setFromCamera(
      new Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        1 - ((y - rect.top) / rect.height) * 2,
      ),
      camera,
    );
    return hit(cast.ray);
  }
  function tick(dt: number) {
    if (disposed) return false;
    try {
      if (swap) {
        const before = progress;
        progress = Math.min(1, progress + dt / (reduced ? 0.24 : 0.85));
        if (before < 0.5 && progress >= 0.5) {
          swap();
          progress = 0.5;
        }
        curtain.show(1 - Math.abs(2 * progress - 1), reduced);
        if (progress === 1) swap = undefined;
        invalidate();
      }
      const pose = rig?.pose(
        dt,
        swap || menu || gallery.busy ? null : (hall ?? "gallery"),
        !!hall && !swap,
      );
      if (session && !pose) return true;
      const going = orbiting?.tick(dt) ?? false;
      if (!hall) {
        if (center || pose?.aligned) {
          gallery.center(pose?.head.y ?? 1.65);
          center = false;
        }
        gallery.tick(dt, renderer, pose?.eyes ?? [camera.position]);
      } else if (pose && (!menu || anchor || pose.aligned)) {
        // Anchor once when opened. Looking towards a button must not move it.
        anchor = false;
        menuAnchor.position.copy(pose.head);
        menuAnchor.rotation.set(0, pose.yaw, 0);
        menuAnchor.translateZ(-1.4);
        menuAnchor.translateY(menu ? -0.2 : -1.04);
        menuAnchor.updateMatrixWorld();
      }
      rig?.aim();
      return !!session || going || !!swap || gallery.busy;
    } catch {
      queueMicrotask(() => finish(true));
      return false;
    }
  }
  function key(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || swap) return;
    if (e.key === "Escape") {
      if (e.repeat) return;
      if (menu) toggleMenu();
      else if (hall) transition(home);
      else finish(false);
    } else if (hall) {
      if (e.code === "KeyM" && !e.repeat) toggleMenu();
      else if (menu || !orbiting?.key(e)) return;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      select(slot(index + (e.key === "ArrowRight" ? 1 : -1)));
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      select(jump(index, e.key === "PageDown" ? 1 : -1));
    } else if (e.key === "Enter" && !e.repeat) select(index);
    else return;
    e.preventDefault();
  }
  const events = new AbortController();
  const listen = { signal: events.signal };
  function stopped() {
    ended = true;
    queueMicrotask(() => finish(false));
  }
  function finish(failed: boolean) {
    if (disposed) return;
    dispose();
    onEnd(failed);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    events.abort();
    session?.removeEventListener("end", stopped);
    // Three restores the XR framebuffer in its own end listener.
    // Stop drawing now and release the context after that listener runs.
    renderer.setAnimationLoop(null);
    release();
    rig?.dispose();
    gallery?.dispose();
    curtain.dispose();
    status.remove();
    if (session && !ended)
      void session.end().then(viewer.dispose, viewer.dispose);
    else viewer.dispose();
  }
  try {
    gallery = carousel(
      ui,
      options,
      !!session,
      session?.environmentBlendMode === "alpha-blend",
      invalidate,
      select,
      () => finish(false),
    );
    scene.add(gallery.root);
    rig = session
      ? headset(viewer, scene, camera, session, {
          hit,
          menu: toggleMenu,
          browse(direction) {
            select(slot(index + direction));
          },
          highlight(hits) {
            const active = hits.flatMap((h) => (h.button ? [h.button] : []));
            ui.highlight(active);
            model?.boards?.highlight(active);
          },
        })
      : undefined;
    home();
    canvas.addEventListener("webglcontextrestored", gallery.refresh, listen);
    if (session) {
      session.addEventListener("end", stopped);
      session.addEventListener(
        "inputsourceschange",
        () => {
          if (hall && !menu) buttons();
        },
        listen,
      );
      renderer.xr.enabled = true;
      viewer.animate();
      void renderer.xr.setSession(session).catch(() => finish(true));
    } else {
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "group");
      canvas.addEventListener("keydown", key, listen);
      canvas.addEventListener("blur", () => orbiting?.letGo(), listen);
      let start: Vector2 | undefined;
      canvas.addEventListener(
        "pointerdown",
        (e) => {
          if (!hall && e.isPrimary && e.button === 0)
            start = new Vector2(e.clientX, e.clientY);
        },
        listen,
      );
      canvas.addEventListener(
        "pointercancel",
        () => {
          start = undefined;
        },
        listen,
      );
      canvas.addEventListener(
        "pointerup",
        (e) => {
          if (!start || !e.isPrimary) return;
          const dx = e.clientX - start.x,
            dy = e.clientY - start.y;
          start = undefined;
          if (hall || swap) return;
          if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy))
            select(slot(index - Math.sign(dx)));
          else if (Math.hypot(dx, dy) < 12)
            screenHit(e.clientX, e.clientY)?.select();
        },
        listen,
      );
      canvas.addEventListener(
        "pointermove",
        (e) => {
          if (e.buttons) return;
          const aimed = screenHit(e.clientX, e.clientY);
          const active = aimed?.button ? [aimed.button] : [];
          ui.highlight(active);
          model?.boards?.highlight(active);
          canvas.style.cursor = aimed ? "pointer" : hall ? "grab" : "auto";
          invalidate();
        },
        listen,
      );
      canvas.focus({ preventScroll: true });
    }
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
