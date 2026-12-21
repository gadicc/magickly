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
import { diagnostic, drawGuide, guideCanvas } from "./guide";
import { hasGrip, headset } from "./headset";
import { jump, slot } from "./navigation";
import type { Study } from "./squares";
import { nearLetter } from "./studies";
import { tabletSpace } from "./tabletSpace";
import { vision } from "./vision";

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
    size = options.start.size ?? 1,
    study = options.start.study ?? false,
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
  const { start } = options;
  options.tablets.raised = !!start.raised;
  options.tablets.latin = !!start.latin;
  let space: ReturnType<typeof tabletSpace | typeof vision> | undefined;
  let saved:
    | { x: number; y: number; z: number; yaw: number; view?: Orbit["view"] }
    | undefined;
  let lastPose: ReturnType<ReturnType<typeof headset>["pose"]>;
  let picking = false;
  const isolated = !!start.tablet && !options.plans.length;
  const closeSpace = () => transition(saved ? enter : home);
  let rig: ReturnType<typeof headset> | undefined;
  function resize() {
    camera.fov = hall
      ? 65
      : Math.max(56, (Math.atan(0.92 / camera.aspect) * 360) / Math.PI);
    camera.updateProjectionMatrix();
    orbiting?.fit();
  }
  function announce() {
    const text = space
      ? options.names[space.name] +
        " · " +
        ("outside" in space
          ? space.outside
            ? options.above[space.study.letter]
            : options.chamber
          : options.walk)
      : start.custom
        ? options.custom
        : options.labels[index] + (hall ? "" : ` · ${options.enter}`);
    canvas.setAttribute("aria-label", text);
    status.textContent = text;
  }
  function choose(next: number) {
    const d = next === slot(index + 1) ? 1 : next === slot(index - 1) ? -1 : 0;
    index = next;
    gallery.show(index, reduced ? 0 : d);
    picking = false;
    status.removeAttribute("data-failure");
    if (!session) {
      canvas.focus({ preventScroll: true });
      const go = (next: number) => {
        if (hall) return;
        select(next);
      };
      options.display([
        { label: options.previous, run: () => go(jump(index, -1)) },
        {
          label: options.enter + " · " + options.labels[index],
          run: () => go(index),
        },
        { label: options.next, run: () => go(jump(index, 1)) },
        { label: options.selectTablet, run: pickTablet },
      ]);
    }
    announce();
  }
  function cancelPicker() {
    picking = false;
    if (space) buttons();
    else choose(index);
  }
  function pickTablet() {
    if (disposed || swap || gallery?.busy || (hall && !space)) return;
    picking = true;
    if (space) ui.clear();
    else gallery.hide();
    const actions = Object.keys(options.names).map((name) => ({
      label: options.names[name],
      run: () => transition(() => visit(name)),
    }));
    actions.push({ label: options.back, run: cancelPicker });
    if (!session) {
      canvas.focus({ preventScroll: true });
      options.display(actions);
    } else {
      menuAnchor.position.copy(lastPose!.head);
      menuAnchor.rotation.set(0, lastPose!.yaw, 0);
      menuAnchor.translateZ(-1.5);
      actions.forEach(({ label, run }, i) =>
        ui.button(
          menuAnchor,
          label,
          run,
          0,
          0.41 - i * 0.185,
          1,
          0.15,
          0,
          true,
        ),
      );
    }
  }
  function select(next: number) {
    if (disposed || swap || picking || gallery?.busy) return;
    if (index !== next) {
      choose(next);
      return;
    }
    transition(enter);
  }
  let flight = 0,
    crossing = false;
  const departure = new Vector2();
  function transition(change: () => void, direction = 0) {
    if (swap) return;
    if (!session) canvas.focus({ preventScroll: true });
    orbiting?.letGo();
    crossing = direction !== 0;
    flight = reduced ? 0 : direction;
    if (flight) {
      const head = lastPose?.head ?? camera.position;
      departure.set(head.x, head.z);
      ui.clear();
    }
    swap = change;
    progress = 0;
    invalidate();
  }
  let page: "inside" | "portals" | "debug" | undefined;
  let sample: (() => void) | undefined,
    debug: ReturnType<typeof diagnostic> | undefined;
  function closeGuide() {
    page = sample = undefined;
    debug?.dispose();
    debug = undefined;
  }
  function release() {
    directoryRequest?.abort();
    directoryRequest = undefined;
    closeGuide();
    highlighted = [];
    orbiting?.dispose();
    orbiting = undefined;
    walker = undefined;
    space?.dispose();
    space = undefined;
    picking = false;
    model?.dispose();
    model = undefined;
    hall = undefined;
    ui.clear();
    menu = false;
  }
  let directoryRequest: AbortController | undefined;
  let retry = false;
  async function halls() {
    if (options.plans.length) {
      transition(home);
      return;
    }
    if (directoryRequest) return;
    const request = new AbortController();
    directoryRequest = request;
    buttons();
    try {
      const response = await fetch("/vr/halls.json", {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw Error();
      const plans = await response.json();
      if (!Array.isArray(plans) || plans.length !== GD_HALLS.length)
        throw Error();
      if (request.signal.aborted) return;
      options.plans = plans;
      transition(home);
    } catch {
      if (!request.signal.aborted) {
        retry = true;
        directoryRequest = undefined;
        buttons();
      }
    }
  }
  function home() {
    release();
    saved = undefined;
    if (!gallery) {
      gallery = carousel(
        ui,
        options,
        !!session,
        session?.environmentBlendMode === "alpha-blend",
        invalidate,
        select,
        () => finish(false),
        pickTablet,
      );
      scene.add(gallery.root);
    }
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
      if (!options.plans.length) return finish(true);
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
    const next = room(
      start.custom ?? options.plans[index] ?? start.plan!,
      scales[size],
    );
    if (!next.walkable) throw new Error("Unsupported VR preset");
    const loaded = furnish(next, invalidate, options.tablets, (name) => {
      transition(() => visit(name));
    });
    release();
    gallery?.hide();
    model = loaded;
    model.lighting(study);
    scene.add(model.root);
    navigate(next, saved);
    saved = undefined;
  }
  let tabletPose: typeof saved;
  function remember() {
    const point = lastPose?.head ?? camera.position;
    return {
      x: point.x,
      y: hall!.height(point),
      z: point.z,
      yaw: lastPose?.yaw ?? camera.rotation.y,
      view: orbiting?.view,
    };
  }
  function visit(name: string, scry?: Study) {
    if (model && hall) saved = remember();
    if (scry) tabletPose = remember();
    release();
    gallery?.hide();
    status.removeAttribute("data-failure");
    const failed = () => {
      status.textContent = options.tabletError;
      status.setAttribute("data-failure", "");
      if (session)
        ui.button(
          menuAnchor,
          options.tabletError,
          null,
          0,
          0.56,
          1,
          0.14,
          0,
          true,
        );
    };
    space = scry
      ? vision(scry, options.tablets.latin, invalidate, failed, session)
      : tabletSpace(name, options.tablets.latin, invalidate, failed);
    scene.add(space.root);
    navigate(space.hall, scry ? undefined : tabletPose);
    if (!scry) tabletPose = undefined;
  }
  function navigate(next: Room, restore?: typeof saved) {
    camera.zoom = 1;
    camera.near = 0.03;
    hall = next;
    anchor = true;
    const origin = next.start;
    camera.far = space ? 210 : 60;
    if (rig) rig.start(restore ?? origin);
    else {
      walker = walk(next, camera);
      orbiting = orbit(canvas, camera, {
        home: {
          azimuth: Math.atan2(origin.x, origin.z),
          elevation: space && "outside" in space ? -0.15 : 0.17,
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
      if (restore?.view) {
        walker?.go(restore);
        orbiting.set(restore.view);
      }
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
    if (session && page) {
      const surface = guideCanvas();
      const panel = ui.button(
        menuAnchor,
        surface,
        null,
        0,
        0.14,
        1.76,
        0.66,
        0,
        true,
      );
      let reading: string | undefined;
      const draw = () => {
        drawGuide(
          surface,
          options.guide,
          options.locale === "he",
          page === "portals",
          reading,
        );
        panel.material.map!.needsUpdate = true;
      };
      if (page === "debug") {
        debug = diagnostic(session);
        sample = () => {
          const text = debug!.read();
          if (text !== reading) {
            reading = text;
            draw();
          }
        };
        sample();
        button(
          options.reportIssue,
          () => {
            options.report?.(options.debug + "\n" + reading);
            finish(false);
          },
          0.38,
          -0.32,
          0.7,
        );
      } else {
        draw();
        button(
          page === "inside" ? options.portals : options.inside,
          () => {
            page = page === "inside" ? "portals" : "inside";
            buttons();
          },
          0.38,
          -0.32,
          0.7,
        );
      }
      button(
        options.back,
        () => {
          closeGuide();
          buttons();
        },
        -0.38,
        -0.32,
        0.7,
      );
    } else if (space && "outside" in space) {
      const current = space;
      const label = current.outside ? options.descend : options.rise;
      if (session && !menu) {
        if (!hasGrip(session.inputSources))
          button(options.menu, toggleMenu, 0, 0, 0.38);
      } else {
        button(label, through, 0, 0.08, 1.22);
        const sound = current.sound;
        button(
          sound.failed
            ? options.noSound
            : sound.muted
              ? options.enableSound
              : options.mute,
          () =>
            sound.toggle(() => {
              if (!disposed && current === space) buttons();
            }),
          0,
          0.245,
          1.15,
        );
        button(
          options.tablets.latin
            ? options.tablets.enochian
            : options.tablets.letters,
          () => {
            options.tablets.latin = !options.tablets.latin;
            current.script(options.tablets.latin);
            buttons();
          },
          0,
          -0.25,
          1.15,
        );
        button(
          options.returnTablet,
          () => transition(() => visit(current.name), 1),
          0,
          -0.085,
          1.15,
        );
      }
    } else if (space && (menu || !session)) {
      for (const [i, { study }] of space.markers.entries())
        button(
          options.scry[study.letter],
          () => scry(study),
          0,
          0.08 + i * 0.165,
          1.22,
        );
      const field = space;
      button(
        options.tablets.latin
          ? options.tablets.enochian
          : options.tablets.letters,
        () =>
          transition(() => {
            tabletPose = remember();
            options.tablets.latin = !options.tablets.latin;
            visit(field.name);
          }),
        0,
        0.245,
        1.15,
      );
      if (!isolated && !saved)
        button(options.selectTablet, pickTablet, 0, -0.25, 1.15);
      if (!isolated)
        button(
          saved ? options.returnHall : options.halls,
          closeSpace,
          0,
          -0.085,
          0.95,
        );
    } else if (menu) {
      if (!start.custom)
        button(
          directoryRequest
            ? options.loading
            : retry
              ? options.retry
              : options.halls,
          halls,
          0,
          0.08,
          0.71,
        );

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
      if (session) {
        button(
          options.controls,
          () => {
            page = "inside";
            buttons();
          },
          -0.37,
          -0.28,
          0.71,
        );
        button(
          options.debug,
          () => {
            page = "debug";
            buttons();
          },
          0.37,
          -0.28,
          0.71,
        );
      }
    } else if (!session || !hasGrip(session.inputSources))
      button(options.menu, toggleMenu, 0, 0, 0.38);
    if (space && !session && !menu)
      button(options.menu, toggleMenu, 0, 0, 0.38);
    if (menu && !page) {
      const y = space ? -0.46 : -0.51;
      button(options.resume, toggleMenu, -0.37, y, 0.71);
      button(options.exit, () => finish(false), 0.37, y, 0.71);
    }
    if (!session) options.display(actions);
    invalidate();
  }
  function toggleMenu() {
    if (swap || disposed) return;
    if (picking) {
      cancelPicker();
      return;
    }
    if (!hall) {
      rig?.start({ x: 0, z: 0 });
      return;
    }
    directoryRequest?.abort();
    directoryRequest = undefined;
    anchor = true;
    orbiting?.letGo();
    closeGuide();
    menu = !menu;
    buttons();
  }
  function scry(study: Study) {
    transition(() => visit(study.tablet, study), -1);
  }
  function through() {
    if (!space || !("outside" in space)) return;
    const current = space;
    transition(
      () => {
        current.cross();
        menu = false;
        orbiting?.dispose();
        navigate(current.hall);
      },
      current.outside ? -1 : 1,
    );
  }
  let highlighted: string[] = [];
  function highlight(hits: Hit[]) {
    highlighted = hits.flatMap((h) => (h.target ? [h.target] : []));
    const active = hits.flatMap((h) => (h.button ? [h.button] : []));
    ui.highlight(active);
    model?.boards?.highlight(active);
  }
  function hit(ray: Ray): Hit | undefined {
    if (swap || gallery?.busy) return;
    const button = ui.pick(ray);
    if (button || menu || picking || !hall) return button;
    const plaque = model?.boards?.pick(ray);
    if (plaque) return plaque;
    const point =
      space && "aim" in space ? space.aim(ray) : destination(hall, ray);
    if (!point || !hall.free(point)) return;
    if (space && "markers" in space) {
      for (const { study, peak } of space.markers)
        if (nearLetter(peak, point, lastPose?.head ?? camera.position))
          return { point, target: study.letter, select: () => scry(study) };
    } else if (space && point.distanceTo(space.gate.position) < 0.4) {
      return { point, target: "gate", select: through };
    }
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
        progress = Math.min(
          1,
          progress + dt / (flight ? 2.6 : reduced ? 0.24 : 0.85),
        );
        if (before < 0.5 && progress >= 0.5) {
          swap();
          progress = 0.5;
        }
        const middle = 1 - Math.abs(2 * progress - 1);
        if (flight && space) {
          // Move the world, never the tracked camera. The chamber travels
          // the full height of its opening. On the field side sink only
          // slightly, so the floor never passes through a seated visitor.
          const amount = middle * middle * (3 - 2 * middle);
          const up = progress < 0.5 ? flight : -flight;
          if (up > 0 && "outside" in space && !space.outside) {
            const [x, z] =
              progress < 0.5
                ? [departure.x, departure.y]
                : [space.hall.start.x, space.hall.start.z];
            space.root.position.set(x * amount, -5.4 * amount, z * amount);
          } else
            space.root.position.set(0, -amount * (up > 0 ? 2.1 : -0.48), 0);
        }
        curtain.show(
          flight ? Math.max(0, (middle - 0.84) / 0.16) : middle,
          reduced,
          crossing,
        );
        if (progress === 1) swap = undefined;
        invalidate();
      }
      const pose = rig?.pose(
        dt,
        swap || picking || menu || gallery?.busy ? null : (hall ?? "gallery"),
        !!hall && !swap,
      );
      if (pose) lastPose = pose;
      sample?.();
      if (session && !pose) return true;
      const moving =
        space &&
        !menu &&
        !reduced &&
        ("outside" in space ||
          space.markers.some(
            ({ study, peak }) =>
              session ||
              highlighted.includes(study.letter) ||
              Math.hypot(
                camera.position.x - peak.x,
                camera.position.z - peak.z,
              ) < 6,
          ));
      if (space && "markers" in space) {
        for (const marker of space.markers)
          marker.tick(
            moving ? dt : 0,
            !menu && highlighted.includes(marker.study.letter),
            lastPose?.head ?? camera.position,
          );
      } else if (space) {
        if (moving) space.tick(dt);
        space.gate.scale.setScalar(
          !menu && highlighted.includes("gate") ? 1.1 : 1,
        );
      }
      if (moving) invalidate();
      const ambient = !menu && model?.tick(dt);
      const going = orbiting?.tick(dt) || ambient || !!moving;
      if (picking) {
        rig?.aim();
        return !!session || !!swap;
      }
      if (!hall) {
        if (center || pose?.aligned) {
          gallery.center(pose?.head.y ?? 1.65);
          center = false;
        }
        gallery.tick(dt, renderer, pose?.eyes ?? [camera.position]);
      } else if (pose && (anchor || pose.aligned || !menu)) {
        // Anchor once when opened. Looking towards a button must not move it.
        anchor = false;
        menuAnchor.position.copy(pose.head);
        menuAnchor.rotation.set(0, pose.yaw, 0);
        menuAnchor.translateZ(-1.4);
        menuAnchor.translateY(menu ? -0.2 : -1.04);
        menuAnchor.updateMatrixWorld();
      }
      rig?.aim();
      return !!session || going || !!swap || !!gallery?.busy;
    } catch {
      queueMicrotask(() => finish(true));
      return false;
    }
  }
  function key(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || swap) return;
    if (e.key === "Escape") {
      if (e.repeat) return;
      if (picking) cancelPicker();
      else if (menu) toggleMenu();
      else if (space) {
        if ("outside" in space) transition(() => visit(space!.name), 1);
        else if (isolated) finish(false);
        else closeSpace();
      } else if (hall) transition(home);
      else finish(false);
    } else if (picking) return;
    else if (hall) {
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
    rig = session
      ? headset(viewer, scene, camera, session, {
          hit,
          menu: () => {
            if (!debug) toggleMenu();
          },
          browse(direction) {
            select(slot(index + direction));
          },
          highlight,
        })
      : undefined;
    const direct = GD_HALLS.findIndex((h) => h.slug === options.slug);
    if (start.tablet) visit(start.tablet);
    else if (start.custom) enter();
    else if (session && direct >= 0) {
      index = direct;
      enter();
    } else home();
    canvas.addEventListener(
      "webglcontextrestored",
      () => gallery?.refresh(),
      listen,
    );
    if (session) {
      session.addEventListener("end", stopped);
      session.addEventListener(
        "inputsourceschange",
        () => {
          if (hall && !menu && !picking) buttons();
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
      canvas.addEventListener(
        "pointerleave",
        () => {
          highlight([]);
          invalidate();
        },
        listen,
      );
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
          highlight(aimed ? [aimed] : []);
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
