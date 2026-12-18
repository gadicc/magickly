// @vitest-environment jsdom
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DRAG_THRESHOLD,
  FIT_REACH,
  type GroundArea,
  type OrbitView,
  orbit,
  TOUCH_SLOP,
  TWO_FINGER_DEAD_ZONE,
} from "./orbit";

const HOME: OrbitView = { azimuth: 0, elevation: Math.PI / 4, zoom: 1 };
/** A 12 by 13 tablet, a quarter high, on a plinth 0.3 deep. */
const BOUNDS = [-6, 6].flatMap((x) =>
  [-6.5, 6.5].flatMap((z) =>
    [-0.3, 1 / 4].map((y): [number, number, number] => [x, y, z]),
  ),
);

function setUp(aspect = 2, home = HOME) {
  const element = document.createElement("div");
  element.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
  document.body.append(element);
  const camera = new PerspectiveCamera(30, aspect);
  const changed = vi.fn();
  const clicked = vi.fn();
  const nudged = vi.fn();
  const settled = vi.fn();
  const controls = orbit(element, camera, {
    home,
    bounds: BOUNDS,
    changed,
    clicked,
    nudged,
    settled,
  });
  return { element, camera, changed, clicked, nudged, settled, controls };
}

/**
 * A pointer event; a release is followed by the click a browser fires
 * after it, unless `click` is false, as after a tap that stops a scroll.
 */
const pointer = (
  element: Element,
  type: string,
  x: number,
  y: number,
  {
    pointerType = "mouse",
    pointerId = 1,
    button = 0,
    click = true,
    // Held down while it moves, as a drag is.
    buttons = type === "pointerup" ? 0 : 1,
    shiftKey = false,
    ctrlKey = false,
  } = {},
) => {
  element.dispatchEvent(
    new PointerEvent(type, {
      clientX: x,
      clientY: y,
      pointerType,
      pointerId,
      button,
      buttons,
      shiftKey,
      ctrlKey,
      bubbles: true,
    }),
  );
  if (type === "pointerup" && click)
    element.dispatchEvent(
      new MouseEvent("click", { clientX: x, clientY: y, bubbles: true }),
    );
};

const wheel = (element: Element, init: WheelEventInit) => {
  const event = new WheelEvent("wheel", { cancelable: true, ...init });
  element.dispatchEvent(event);
  return event;
};

/**
 * A touch event on the view, its touches all on it. jsdom has
 * `TouchEvent` but no `Touch`, so the lists are given by hand.
 */
const touchEvent = (
  element: Element,
  type: string,
  points: readonly (readonly [number, number, string?])[],
  {
    cancelable = true,
    touchType = "direct",
    // Touches down elsewhere on the page, in `touches` only.
    elsewhere = [] as readonly (readonly [number, number])[],
  } = {},
) => {
  const event = new TouchEvent(type, { cancelable, bubbles: true });
  const list = points.map(([clientX, clientY, type = touchType]) => ({
    clientX,
    clientY,
    touchType: type,
  }));
  const others = elsewhere.map(([clientX, clientY]) => ({ clientX, clientY }));
  Object.defineProperty(event, "targetTouches", { value: list });
  Object.defineProperty(event, "touches", { value: [...list, ...others] });
  element.dispatchEvent(event);
  return event;
};

/**
 * Fingers on the view, each sending its pointer events and then the
 * touch event for all of them, as a browser does. Moves go in small
 * steps, every finger a step at a time, as real fingers move.
 */
function hand(element: Element) {
  const at = new Map<number, [number, number]>();
  const finger = (pointerId: number) => ({ pointerType: "touch", pointerId });
  const points = () => [...at.values()];
  return {
    down(id: number, x: number, y: number) {
      at.set(id, [x, y]);
      pointer(element, "pointerdown", x, y, finger(id));
      return touchEvent(element, "touchstart", points());
    },
    move(to: Record<number, [number, number]>, steps = 10) {
      const from = new Map(at);
      const moves: TouchEvent[] = [];
      for (let step = 1; step <= steps; step += 1) {
        for (const [id, [x, y]] of Object.entries(to)) {
          const [fx, fy] = from.get(Number(id)) ?? [x, y];
          const point: [number, number] = [
            fx + ((x - fx) * step) / steps,
            fy + ((y - fy) * step) / steps,
          ];
          at.set(Number(id), point);
          pointer(element, "pointermove", ...point, finger(Number(id)));
        }
        moves.push(touchEvent(element, "touchmove", points()));
      }
      return moves;
    },
    up(id: number, click = true) {
      const [x, y] = at.get(id) ?? [0, 0];
      at.delete(id);
      pointer(element, "pointerup", x, y, { ...finger(id), click: false });
      touchEvent(element, "touchend", points());
      // The browser's click comes after the touch events.
      if (click)
        element.dispatchEvent(
          new MouseEvent("click", { clientX: x, clientY: y, bubbles: true }),
        );
    },
  };
}

/** Where the bounds land on screen, from −1 to 1 across and up. */
const projected = (camera: PerspectiveCamera) =>
  BOUNDS.map((point) => new Vector3(...point).project(camera));

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("orbit (plan 101)", () => {
  it("fits the bounds in the view at home, filling it one way to its margin, centred", () => {
    for (const elevation of [12, 30, 45, 60, 89.5])
      for (const aspect of [0.5, 12 / 13, 1, 2]) {
        const home = { ...HOME, elevation: (elevation * Math.PI) / 180 };
        const { camera, controls } = setUp(aspect, home);
        const points = projected(camera);
        for (const { x, y } of points) {
          expect(Math.abs(x)).toBeLessThanOrEqual(FIT_REACH + 1e-9);
          expect(Math.abs(y)).toBeLessThanOrEqual(FIT_REACH + 1e-9);
        }
        const reach = Math.max(
          ...points.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]),
        );
        expect(reach).toBeCloseTo(FIT_REACH, 6);
        // Centred within a pixel both ways in a box 2,000 px a side,
        // the free axis too: the band left is split evenly.
        for (const axis of ["x", "y"] as const) {
          const ends = points.map((point) => point[axis]);
          const middle = (Math.min(...ends) + Math.max(...ends)) / 2;
          expect(Math.abs(middle) * 1000).toBeLessThan(1);
        }
        expect(camera.near).toBeGreaterThan(0);
        expect(camera.far).toBeGreaterThan(
          camera.position.distanceTo(controls.target),
        );
        // Away and back, the same picture.
        const at = camera.position.clone();
        controls.set({ azimuth: 1, elevation: 0.3, zoom: 0.5 });
        controls.reset();
        expect(camera.position.distanceTo(at)).toBeLessThan(1e-9);
      }
  });

  it("keeps the closest, lowest view above the tops, clipping none of it", () => {
    // The Tablet of Union's 5 by 4 too, with its margin and plinth.
    const union = [-2.65, 2.65].flatMap((x) =>
      [-2.15, 2.15].flatMap((z) =>
        [-0.3, 1 / 4].map((y): [number, number, number] => [x, y, z]),
      ),
    );
    for (const bounds of [BOUNDS, union])
      for (const aspect of [0.6, 1, 1.23, 1.78, 2.2]) {
        const { camera, controls } = setUp(aspect);
        controls.fit(bounds);
        expect(Math.abs(controls.target.y)).toBeLessThan(1e-9);
        const low = new Vector3(Infinity, Infinity, Infinity);
        const high = low.clone().negate();
        for (const point of bounds) {
          low.min(new Vector3(...point));
          high.max(new Vector3(...point));
        }
        // The widest angle off the line of sight that is still seen.
        const tanY = Math.tan((camera.fov * Math.PI) / 360);
        const corner = Math.atan(tanY * Math.hypot(1, aspect));
        for (let turn = 0; turn < 16; turn += 1) {
          controls.set({
            azimuth: (turn * Math.PI) / 8,
            elevation: (12 * Math.PI) / 180,
            zoom: 0.25,
          });
          const { position } = camera;
          // Its tops' height clear of them, at least.
          expect(position.y).toBeGreaterThanOrEqual(2 * high.y - 1e-9);
          // Nothing of the scene lies nearer than the near plane.
          const nearest = position.distanceTo(
            position.clone().clamp(low, high),
          );
          expect(camera.near).toBeLessThan(nearest * Math.cos(corner));
        }
      }
  });

  it("keeps the scene in the middle of the frame turned or tilted (plan 102)", () => {
    const tablet = (columns: number, rows: number) =>
      [-1, 1].flatMap((x) =>
        [-1, 1].flatMap((z) =>
          [-0.3, 1 / 4].map((y): [number, number, number] => [
            (x * columns) / 2 + x * 0.15,
            y,
            (z * rows) / 2 + z * 0.15,
          ]),
        ),
      );
    const extent = (camera: PerspectiveCamera, bounds: typeof BOUNDS) => {
      const points = bounds.map((point) =>
        new Vector3(...point).project(camera),
      );
      return (["x", "y"] as const).map((axis) => {
        const ends = points.map((point) => point[axis]);
        return [Math.min(...ends), Math.max(...ends)];
      });
    };
    const quarter = Math.PI / 2;
    for (const [columns, rows] of [
      [12, 13],
      [5, 4],
    ])
      for (const aspect of [0.46, 1.231, 1.78]) {
        const bounds = tablet(columns, rows);
        const { camera, controls } = setUp(aspect);
        controls.fit(bounds);
        const home = extent(camera, bounds);
        for (const [azimuth, elevation] of [
          [0, HOME.elevation],
          [quarter, HOME.elevation],
          [2 * quarter, HOME.elevation],
          [3 * quarter, HOME.elevation],
          [0, (89.5 * Math.PI) / 180],
        ]) {
          controls.set({ azimuth, elevation });
          const [x, y] = extent(camera, bounds);
          // Centred both ways, from every side and from above.
          for (const [low, high] of [x, y])
            expect(Math.abs(low + high)).toBeLessThan(1e-6);
          // Within the frame, as main kept it: the distance is fitted
          // for each elevation, so looking straight down backs off.
          expect(Math.max(...x.map(Math.abs), ...y.map(Math.abs))).toBeLessThan(
            1.08,
          );
          // A half turn is the home picture.
          if (azimuth === 2 * quarter)
            [x, y].forEach((ends, axis) =>
              ends.forEach((end, at) =>
                expect(end).toBeCloseTo(home[axis][at], 9),
              ),
            );
        }
      }
  });

  it("tilts smoothly, backing off toward straight down without a jump", () => {
    for (const aspect of [0.46, 1.231, 1.78])
      for (const zoom of [1, 0.25]) {
        const { camera, controls } = setUp(aspect);
        controls.set({ azimuth: 0.4, elevation: (12 * Math.PI) / 180, zoom });
        let last = camera.position.clone();
        let distance = last.distanceTo(controls.target);
        const step = 1e-3;
        for (
          let elevation = (12 * Math.PI) / 180 + step;
          elevation < (89.5 * Math.PI) / 180;
          elevation += step
        ) {
          controls.set({ elevation });
          const now = camera.position.distanceTo(controls.target);
          // Each milliradian moves the camera by little more than its arc.
          expect(camera.position.distanceTo(last)).toBeLessThan(now * step * 3);
          expect(Math.abs(now - distance)).toBeLessThan(now * step * 2);
          last = camera.position.clone();
          distance = now;
        }
      }
  });

  it("zooms in no further than the camera's floor allows, without a dead zone", () => {
    const union = [-2.65, 2.65].flatMap((x) =>
      [-2.15, 2.15].flatMap((z) =>
        [-0.3, 1 / 4].map((y): [number, number, number] => [x, y, z]),
      ),
    );
    const { element, camera, controls } = setUp(2.1);
    controls.fit(union);
    controls.set({ elevation: (12 * Math.PI) / 180 });
    const key = (name: string) =>
      controls.key(new KeyboardEvent("keydown", { key: name }));
    for (let press = 0; press < 12; press += 1) key("+");
    const floor = controls.view.zoom;
    expect(floor).toBeGreaterThan(0.25);
    expect(camera.position.y).toBeCloseTo(0.5, 6);
    // No further by the keys, the wheel or a pinch.
    key("+");
    wheel(element, { ctrlKey: true, deltaY: -50 });
    expect(controls.view.zoom).toBeCloseTo(floor, 9);
    // So the first press out moves the camera at once.
    const before = camera.position.clone();
    key("-");
    expect(controls.view.zoom).toBeCloseTo(floor * 1.25, 9);
    expect(camera.position.distanceTo(before)).toBeGreaterThan(0.1);
  });

  it("zooms out at once after tilting down to the floor, by key, pinch or wheel", () => {
    const union = [-2.65, 2.65].flatMap((x) =>
      [-2.15, 2.15].flatMap((z) =>
        [-0.3, 1 / 4].map((y): [number, number, number] => [x, y, z]),
      ),
    );
    const key = (controls: ReturnType<typeof orbit>, key: string, code = "") =>
      controls.key(new KeyboardEvent("keydown", { key, code }));
    // Zoomed in at 45°, then tilted down to 12°, where the floor holds
    // the camera back further than that zoom.
    const tilted = () => {
      const made = setUp(2.1);
      made.controls.fit(union);
      made.controls.set({ zoom: 0.25 });
      for (let press = 0; press < 4; press += 1)
        key(made.controls, "f", "KeyF");
      expect(made.controls.view.elevation).toBeCloseTo((12 * Math.PI) / 180);
      return { ...made, before: made.camera.position.clone() };
    };
    const byKey = tilted();
    key(byKey.controls, "-");
    expect(byKey.camera.position.distanceTo(byKey.before)).toBeGreaterThan(0.1);
    // Two fingers drawn together a little, in the full window.
    const byPinch = tilted();
    byPinch.controls.setFull(true);
    const touch = { pointerType: "touch" };
    pointer(byPinch.element, "pointerdown", 40, 50, touch);
    pointer(byPinch.element, "pointerdown", 60, 50, { ...touch, pointerId: 2 });
    pointer(byPinch.element, "pointermove", 58, 50, { ...touch, pointerId: 2 });
    expect(byPinch.camera.position.distanceTo(byPinch.before)).toBeGreaterThan(
      0.05,
    );
    // A wheel that moves nothing changes nothing.
    const byWheel = tilted();
    wheel(byWheel.element, { ctrlKey: true, deltaY: 0 });
    expect(byWheel.controls.view.zoom).toBe(0.25);
    wheel(byWheel.element, { ctrlKey: true, deltaY: 10 });
    expect(byWheel.camera.position.distanceTo(byWheel.before)).toBeGreaterThan(
      0.05,
    );
  });

  it("keeps the turned views within 1.6 of the frame, diagonals too", () => {
    // Fitted from home's side, a broad tablet turned to a diagonal can
    // reach past the frame's edge (as on main, by up to 1.48 there);
    // fitting the worst azimuth instead is plan 102's follow-up.
    for (const [columns, rows] of [
      [12, 13],
      [5, 4],
    ])
      for (const aspect of [0.46, 1.231, 1.78]) {
        const bounds = [-1, 1].flatMap((x) =>
          [-1, 1].flatMap((z) =>
            [-0.3, 1 / 4].map((y): [number, number, number] => [
              x * (columns / 2 + 0.15),
              y,
              z * (rows / 2 + 0.15),
            ]),
          ),
        );
        const { camera, controls } = setUp(aspect);
        controls.fit(bounds);
        let reach = 0;
        for (let azimuth = 0; azimuth < 360; azimuth += 5)
          for (const elevation of [12, 30, 45, 60, 75, 89.5]) {
            controls.set({
              azimuth: (azimuth * Math.PI) / 180,
              elevation: (elevation * Math.PI) / 180,
            });
            for (const point of bounds) {
              const { x, y } = new Vector3(...point).project(camera);
              reach = Math.max(reach, Math.abs(x), Math.abs(y));
            }
          }
        expect(reach).toBeLessThan(1.6);
      }
  });

  it("does nothing with bounds of no size, and never takes NaN", () => {
    const { camera, controls } = setUp();
    controls.fit([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    controls.key(new KeyboardEvent("keydown", { key: "+" }));
    controls.set({ azimuth: 1 });
    expect(Number.isFinite(controls.view.zoom)).toBe(true);
    for (const value of camera.position.toArray())
      expect(Number.isFinite(value)).toBe(true);
  });

  it("leaves a touch or a pen to the page, which scrolls by one finger", () => {
    const { element, changed, clicked, controls } = setUp();
    expect(element.style.touchAction).toBe("pan-y");
    // A drag of a finger is the page's scroll, which gives no click.
    for (const pointerType of ["touch", "pen"]) {
      pointer(element, "pointerdown", 10, 10, { pointerType });
      pointer(element, "pointermove", 90, 10, { pointerType });
      pointer(element, "pointerup", 90, 10, { pointerType, click: false });
    }
    expect(controls.view).toEqual(HOME);
    expect(changed).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
  });

  it("takes a tap of a touch or a pen as a click", () => {
    const { element, changed, clicked } = setUp();
    for (const pointerType of ["touch", "pen"]) {
      pointer(element, "pointerdown", 20, 30, { pointerType });
      pointer(element, "pointerup", 21, 30, { pointerType });
    }
    expect(clicked).toHaveBeenCalledTimes(2);
    // A touch that moves is a scroll, which the browser gives no click:
    // no click, no turn.
    pointer(element, "pointerdown", 20, 30, { pointerType: "touch" });
    pointer(element, "pointermove", 20, 90, { pointerType: "touch" });
    pointer(element, "pointerup", 20, 90, {
      pointerType: "touch",
      click: false,
    });
    expect(clicked).toHaveBeenCalledTimes(2);
    expect(changed).not.toHaveBeenCalled();
    // A tap that stops a momentum scroll: the browser fires no click.
    pointer(element, "pointerdown", 20, 30, { pointerType: "touch" });
    pointer(element, "pointerup", 20, 30, {
      pointerType: "touch",
      click: false,
    });
    expect(clicked).toHaveBeenCalledTimes(2);
    // The next tap starts afresh.
    pointer(element, "pointerdown", 20, 30, { pointerType: "touch" });
    pointer(element, "pointerup", 20, 30, { pointerType: "touch" });
    expect(clicked).toHaveBeenCalledTimes(3);
  });

  it("tells a click from a drag by a threshold", () => {
    const { element, changed, clicked, controls } = setUp();
    pointer(element, "pointerdown", 50, 50);
    pointer(element, "pointermove", 50 + DRAG_THRESHOLD - 1, 50);
    pointer(element, "pointerup", 50 + DRAG_THRESHOLD - 1, 50);
    expect(controls.view).toEqual(HOME);
    expect(changed).not.toHaveBeenCalled();
    expect(clicked).toHaveBeenCalledWith(50 + DRAG_THRESHOLD - 1, 50);
  });

  it("takes no mouse release past the threshold for a click, moves or none", () => {
    const { element, clicked } = setUp();
    pointer(element, "pointerdown", 50, 50);
    pointer(element, "pointerup", 50 + DRAG_THRESHOLD, 50);
    expect(clicked).not.toHaveBeenCalled();
  });

  it("leaves a touch's or a pen's tap to the browser's own click", () => {
    const { element, clicked } = setUp();
    // Further than the mouse's threshold, but within the browser's slop:
    // its click says it was a tap.
    for (const pointerType of ["touch", "pen"]) {
      pointer(element, "pointerdown", 50, 50, { pointerType });
      pointer(element, "pointermove", 50, 58, { pointerType });
      pointer(element, "pointerup", 50, 58, { pointerType });
    }
    expect(clicked).toHaveBeenCalledTimes(2);
  });

  it("turns nothing on hover after a release the page never saw", () => {
    const { element, changed, controls } = setUp();
    pointer(element, "pointerdown", 50, 50);
    pointer(element, "pointermove", 100, 50);
    expect(changed).toHaveBeenCalledTimes(1);
    const turned = controls.view.azimuth;
    // Released outside the window: the next move has no button held.
    pointer(element, "pointermove", 150, 50, { buttons: 0 });
    pointer(element, "pointermove", 180, 50);
    expect(controls.view.azimuth).toBe(turned);
    expect(element.dataset.turning).toBeUndefined();
  });

  it("turns about the scene by a drag, one move a frame", () => {
    const { element, camera, changed, clicked, controls } = setUp();
    pointer(element, "pointerdown", 50, 50);
    // Another pointer, or a release elsewhere, does nothing.
    pointer(element, "pointermove", 90, 50, { pointerId: 2 });
    pointer(element, "pointerup", 90, 50, { pointerId: 2 });
    expect(changed).not.toHaveBeenCalled();
    // Half the box's width turns a quarter round; a quarter of its height
    // raises the camera by an eighth of a turn.
    expect(element.dataset.turning).toBeUndefined();
    pointer(element, "pointermove", 150, 50);
    pointer(element, "pointermove", 150, 75);
    expect(changed).toHaveBeenCalledTimes(2);
    // Marked while turning, for the box's cursor and selection.
    expect(element.dataset.turning).toBe("");
    expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 2);
    expect(controls.view.elevation).toBeCloseTo(Math.PI / 4 + Math.PI / 8);
    // Still on the ground, the scene still in the middle of the view.
    expect(controls.target.y).toBeCloseTo(0, 9);
    for (const axis of ["x", "y"] as const) {
      const ends = projected(camera).map((point) => point[axis]);
      expect(Math.min(...ends) + Math.max(...ends)).toBeCloseTo(0, 6);
    }
    expect(camera.position.x).toBeLessThan(0);
    pointer(element, "pointerup", 150, 75);
    expect(clicked).not.toHaveBeenCalled();
    expect(element.dataset.turning).toBeUndefined();
    // Released, the pointer moves nothing.
    pointer(element, "pointermove", 10, 10);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("keeps the camera above the ground and short of straight down", () => {
    const { element, controls } = setUp();
    pointer(element, "pointerdown", 50, 50);
    pointer(element, "pointermove", 50, -1000);
    expect(controls.view.elevation).toBeGreaterThan(0.2);
    pointer(element, "pointermove", 50, 1000);
    expect(controls.view.elevation).toBeLessThan(Math.PI / 2);
    pointer(element, "pointercancel", 50, 1000);
    pointer(element, "pointermove", 50, 50);
    expect(controls.view.elevation).toBeLessThan(Math.PI / 2);
  });

  it("ignores buttons other than the main one and a mouse's right, a pen's barrel button too", () => {
    const { element, changed, clicked } = setUp();
    pointer(element, "pointerdown", 50, 50, { button: 1, buttons: 4 });
    pointer(element, "pointermove", 150, 50, { button: 1, buttons: 4 });
    pointer(element, "pointerup", 150, 50, { button: 1 });
    const pen = { pointerType: "pen", pointerId: 2, button: 2, buttons: 2 };
    pointer(element, "pointerdown", 50, 50, pen);
    pointer(element, "pointermove", 150, 50, pen);
    pointer(element, "pointerup", 150, 50, pen);
    expect(changed).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
  });

  it("zooms with Ctrl or ⌘ and the wheel, and leaves the plain wheel to the page", () => {
    const { element, changed, controls } = setUp();
    const plain = wheel(element, { deltaY: 100 });
    expect(plain.defaultPrevented).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    const zoom = wheel(element, { deltaY: -20, ctrlKey: true });
    expect(zoom.defaultPrevented).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(Math.exp(-0.1));
    // ⌘ as Ctrl, on every platform, as Google Maps has it.
    expect(wheel(element, { deltaY: 20, metaKey: true }).defaultPrevented).toBe(
      true,
    );
    expect(controls.view.zoom).toBeCloseTo(1);
    // One common wheel notch, however the browser reports it. Even
    // a large burst in a single event is smaller than a button tap.
    for (const [deltaY, deltaMode] of [
      [100, 0],
      [120, 0],
      [3, 1],
      [30, 1],
      [1, 2],
    ]) {
      controls.reset();
      wheel(element, { deltaY, deltaMode, ctrlKey: true });
      expect(controls.view.zoom).toBeCloseTo(Math.exp(0.1), 9);
      wheel(element, { deltaY: -deltaY, deltaMode, ctrlKey: true });
      expect(controls.view.zoom).toBeCloseTo(1, 9);
    }
    // High-resolution wheel and trackpad deltas retain fine control.
    wheel(element, { deltaY: 0.5, ctrlKey: true });
    expect(controls.view.zoom).toBeCloseTo(Math.exp(0.005), 9);
    // Never closer or further than its limits.
    for (let i = 0; i < 20; i += 1)
      wheel(element, { deltaY: 100, ctrlKey: true });
    expect(controls.view.zoom).toBe(2.5);
  });

  it("zooms by a trackpad's pinch in Safari, not a touch screen's, and cancels one on the view", () => {
    let fine = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: fine)" && fine,
    }));
    const { element, controls } = setUp();
    const gesture = (type: string, scale?: number) => {
      const event = Object.assign(new Event(type, { cancelable: true }), {
        scale,
      });
      element.dispatchEvent(event);
      return event;
    };
    expect(gesture("gesturestart", 1).defaultPrevented).toBe(true);
    expect(gesture("gesturechange", 2).defaultPrevented).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(0.5);
    gesture("gesturechange", 0);
    expect(controls.view.zoom).toBeCloseTo(1);
    fine = false;
    expect(gesture("gesturechange", 4).defaultPrevented).toBe(false);
    expect(controls.view.zoom).toBeCloseTo(1);
    // A touch down on the view: cancelled, so the page does not zoom, and
    // never a zoom here, a trackpad's pointer or not (plan 103).
    for (const pointing of [false, true]) {
      fine = pointing;
      touchEvent(element, "touchstart", [[50, 50]]);
      expect(gesture("gesturestart", 1).defaultPrevented).toBe(true);
      expect(gesture("gesturechange", 3).defaultPrevented).toBe(true);
      expect(controls.view.zoom).toBeCloseTo(1);
      touchEvent(element, "touchend", []);
    }
    // None left, the trackpad's pinch zooms again.
    gesture("gesturestart", 1);
    gesture("gesturechange", 2);
    expect(controls.view.zoom).toBeCloseTo(0.5);
  });

  it("sets a view, resets to home, and fits again after a resize", () => {
    const { camera, changed, controls } = setUp(2);
    controls.set({ azimuth: 1, zoom: 0.5 });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(controls.view).toEqual({ ...HOME, azimuth: 1, zoom: 0.5 });
    controls.reset();
    expect(controls.view).toEqual(HOME);
    const wide = camera.position.distanceTo(controls.target);
    camera.aspect = 0.5;
    controls.fit();
    expect(camera.position.distanceTo(controls.target)).toBeGreaterThan(wide);
  });

  it("fits new bounds, keeping the reader's turn and zoom", () => {
    const { camera, changed, controls } = setUp(1);
    controls.set({ azimuth: 0.5, zoom: 0.8 });
    const watchtower = camera.position.distanceTo(controls.target);
    changed.mockClear();
    // The Tablet of Union's 5 by 4.
    controls.fit(
      [-2.5, 2.5].flatMap((x) =>
        [-2, 2].map((z): [number, number, number] => [x, 0, z]),
      ),
    );
    expect(changed).toHaveBeenCalledTimes(1);
    expect(controls.view).toEqual({ ...HOME, azimuth: 0.5, zoom: 0.8 });
    expect(camera.position.distanceTo(controls.target)).toBeLessThan(
      watchtower / 2,
    );
    // A later resize keeps the new bounds.
    const union = camera.position.distanceTo(controls.target);
    controls.fit();
    expect(camera.position.distanceTo(controls.target)).toBeCloseTo(union);
  });

  it("stops listening when disposed", () => {
    const viewport = Object.assign(new EventTarget(), { scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    const { element, changed, nudged, controls } = setUp();
    controls.dispose();
    pointer(element, "pointerdown", 50, 50);
    pointer(element, "pointermove", 150, 50);
    wheel(element, { deltaY: 10, ctrlKey: true });
    expect(changed).not.toHaveBeenCalled();
    // Nor to the touches, nor to the page's zoom.
    touchEvent(element, "touchstart", [[50, 50]]);
    touchEvent(element, "touchmove", [[50, 120]]);
    expect(nudged).not.toHaveBeenCalled();
    touchEvent(element, "touchstart", [
      [50, 50],
      [80, 50],
    ]);
    const move = touchEvent(element, "touchmove", [
      [40, 50],
      [90, 50],
    ]);
    expect(move.defaultPrevented).toBe(false);
    viewport.scale = 2;
    viewport.dispatchEvent(new Event("resize"));
    expect(element.style.touchAction).toBe("pan-y");
  });

  it("turns by one finger as well as two in the full window, and picks nothing", () => {
    const { element, changed, clicked, controls } = setUp();
    controls.setFull(true);
    expect(element.style.touchAction).toBe("none");
    const touch = { pointerType: "touch" };
    pointer(element, "pointerdown", 50, 50, touch);
    pointer(element, "pointermove", 150, 50, touch);
    expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 2);
    pointer(element, "pointerup", 150, 50, touch);
    // A second finger: the two spread twice as far apart about their
    // midpoint halve the zoom, a frame a move, and turn nothing.
    changed.mockClear();
    pointer(element, "pointerdown", 40, 50, touch);
    pointer(element, "pointerdown", 60, 50, { ...touch, pointerId: 2 });
    pointer(element, "pointermove", 70, 50, { ...touch, pointerId: 2 });
    pointer(element, "pointermove", 30, 50, touch);
    expect(controls.view.zoom).toBeCloseTo(0.5);
    expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 2);
    expect(changed).toHaveBeenCalledTimes(2);
    pointer(element, "pointerup", 70, 50, { ...touch, pointerId: 2 });
    pointer(element, "pointerup", 30, 50, touch);
    // A tap picks nothing there; the plain wheel zooms.
    pointer(element, "pointerdown", 40, 50, touch);
    pointer(element, "pointerup", 40, 50, touch);
    expect(clicked).not.toHaveBeenCalled();
    expect(wheel(element, { deltaY: 20 }).defaultPrevented).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(0.5 * Math.exp(0.1));
    // Back on the page, a touch turns nothing again.
    controls.setFull(false);
    expect(element.style.touchAction).toBe("pan-y");
    const turned = controls.view.azimuth;
    pointer(element, "pointerdown", 50, 50, touch);
    pointer(element, "pointermove", 150, 50, touch);
    expect(controls.view.azimuth).toBe(turned);
    expect(wheel(element, { deltaY: 20 }).defaultPrevented).toBe(false);
  });

  it("turns, tilts, zooms and resets by key, and leaves other keys alone (plan 109)", () => {
    const { changed, controls } = setUp();
    const key = (code: string, key: string, init: KeyboardEventInit = {}) =>
      controls.key(new KeyboardEvent("keydown", { code, key, ...init }));
    const { azimuth, elevation } = controls.view;
    // Q turns the viewer left, so the tablet turns clockwise seen from
    // above: the "left" step, as the right-hand turn button.
    expect(key("KeyQ", "q")).toBe(true);
    expect(controls.view.azimuth).toBeCloseTo(azimuth + Math.PI / 12);
    // R raises the view toward looking straight down, as Page Up does.
    expect(key("KeyR", "r")).toBe(true);
    expect(controls.view.elevation).toBeCloseTo(elevation + Math.PI / 12);
    expect(key("PageUp", "PageUp")).toBe(true);
    expect(controls.view.elevation).toBeCloseTo(elevation + Math.PI / 6);
    // E, F and Page Down the other way, Shift or not.
    expect(key("KeyE", "E", { shiftKey: true })).toBe(true);
    expect(controls.view.azimuth).toBeCloseTo(azimuth);
    expect(key("KeyF", "f") && key("PageDown", "PageDown")).toBe(true);
    expect(controls.view.elevation).toBeCloseTo(elevation);
    // The number pad's 9 and 3 with Num Lock off: Page Up and Page Down.
    expect(key("Numpad9", "PageUp")).toBe(true);
    expect(controls.view.elevation).toBeCloseTo(elevation + Math.PI / 12);
    expect(key("Numpad3", "PageDown")).toBe(true);
    expect(controls.view.elevation).toBeCloseTo(elevation);
    // By where they sit: AZERTY's A and a Hebrew keyboard's / are where
    // Q is.
    expect(key("KeyQ", "a") && key("KeyQ", "/")).toBe(true);
    expect(controls.view.azimuth).toBeCloseTo(azimuth + Math.PI / 6);
    expect(key("Equal", "+") && key("Equal", "=")).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(1 / 1.25 ** 2);
    expect(key("Minus", "-") && key("", "−")).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(1);
    expect(changed).toHaveBeenCalledTimes(14);
    controls.set({ azimuth: 1, zoom: 2 });
    expect(key("Digit0", "0")).toBe(true);
    expect(controls.view).toEqual(HOME);
    changed.mockClear();
    expect(key("Tab", "Tab")).toBe(false);
    expect(key("", "q")).toBe(false);
    expect(key("KeyZ", "w")).toBe(false);
    // Ctrl, ⌘ and Alt with them are the browser's: reload, find and the rest.
    expect(key("KeyR", "r", { ctrlKey: true })).toBe(false);
    expect(key("KeyF", "f", { metaKey: true })).toBe(false);
    expect(key("KeyQ", "q", { altKey: true })).toBe(false);
    expect(key("PageDown", "PageDown", { ctrlKey: true })).toBe(false);
    expect(key("Equal", "+", { metaKey: true })).toBe(false);
    expect(key("Digit0", "0", { altKey: true })).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });

  it("takes a second finger mid-drag for two's gesture, and goes on when a third lifts", () => {
    const { element, controls } = setUp();
    controls.setFull(true);
    const fingers = hand(element);
    fingers.down(1, 50, 50);
    fingers.move({ 1: [100, 50] });
    const turned = controls.view.azimuth;
    expect(turned).not.toBe(0);
    // The second finger stops the one's turn and starts two's, from the
    // view as it is: spread twice as far about their midpoint, the zoom
    // halves and nothing turns.
    fingers.down(2, 150, 50);
    fingers.move({ 1: [75, 50], 2: [175, 50] });
    expect(controls.view.azimuth).toBeCloseTo(turned, 9);
    expect(controls.view.zoom).toBeCloseTo(0.5);
    // A third, then one of the first two lifted: no jump, and the gesture
    // goes on from the two left.
    fingers.down(3, 20, 20);
    fingers.move({ 2: [300, 50] });
    expect(controls.view.zoom).toBeCloseTo(0.5);
    fingers.up(1);
    expect(controls.view.zoom).toBeCloseTo(0.5);
    expect(controls.view.azimuth).toBeCloseTo(turned, 9);
    // Their spread doubled from there about its midpoint, the zoom halves
    // again, and still nothing turns.
    fingers.move({ 2: [440, 65], 3: [-120, 5] });
    expect(controls.view.zoom).toBeCloseTo(0.25);
    expect(controls.view.azimuth).toBeCloseTo(turned, 9);
  });

  describe("two fingers (plan 103)", () => {
    /** Two fingers down 20 px apart, inline or in the full window. */
    const pair = (full = false) => {
      const made = setUp();
      if (full) made.controls.setFull(true);
      const fingers = hand(made.element);
      fingers.down(1, 90, 50);
      expect(made.settled).not.toHaveBeenCalled();
      fingers.down(2, 110, 50);
      expect(made.settled).toHaveBeenCalledTimes(1);
      return { ...made, fingers };
    };
    const unturned = { azimuth: 0, elevation: HOME.elevation };

    for (const place of ["inline", "in the full window"])
      it(`turn by the motion they share past its dead zone, without a jump, ${place}`, () => {
        const { fingers, clicked, controls } = pair(place !== "inline");
        // Within the dead zone, nothing.
        fingers.move({ 1: [95, 53], 2: [115, 53] }, 1);
        expect(controls.view).toEqual(HOME);
        expect(Math.hypot(5, 3)).toBeLessThan(TWO_FINGER_DEAD_ZONE);
        // Out of it, the turn starts from there: no jump by the zone.
        fingers.move({ 1: [102, 50], 2: [122, 50] }, 1);
        expect(controls.view).toMatchObject(unturned);
        // Then by the mouse's scale: half the box's width a quarter
        // round, a quarter of its height an eighth up; the spread is the
        // same, so the zoom too.
        fingers.move({ 1: [202, 75], 2: [222, 75] }, 5);
        expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 2);
        expect(controls.view.elevation).toBeCloseTo(
          HOME.elevation + Math.PI / 8,
        );
        expect(controls.view.zoom).toBeCloseTo(1);
        // Nothing is picked, by the pair or the finger left.
        fingers.up(2);
        fingers.up(1);
        expect(clicked).not.toHaveBeenCalled();
      });

    it("zoom by their spread, and never turn by a pinch, even or one-sided", () => {
      // Even: the spread doubled about the middle.
      const even = pair();
      even.fingers.move({ 1: [80, 50], 2: [120, 50] });
      expect(even.controls.view.zoom).toBeCloseTo(0.5);
      expect(even.controls.view).toMatchObject(unturned);
      // One finger still and the other 40 px out, which moves the
      // midpoint 20 px: still no turn.
      const oneSided = pair();
      oneSided.fingers.move({ 2: [150, 70] });
      expect(oneSided.controls.view.zoom).toBeCloseTo(20 / Math.hypot(60, 20));
      expect(oneSided.controls.view).toMatchObject(unturned);
    });

    it("turn a drag while pinching by the part both fingers share", () => {
      const { fingers, controls } = pair();
      // Both 12 px right: out of the dead zone, turning from there.
      fingers.move({ 1: [102, 50], 2: [122, 50] }, 1);
      expect(controls.view).toMatchObject(unturned);
      // One 20 px right, the other 60: they share 20, and spread by 40.
      fingers.move({ 1: [122, 50], 2: [182, 50] }, 1);
      expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 10);
      expect(controls.view.elevation).toBeCloseTo(HOME.elevation);
      expect(controls.view.zoom).toBeCloseTo(1 / 3);
    });

    it("measure again when a finger comes down after one", () => {
      const { element, controls } = setUp();
      const fingers = hand(element);
      // One finger inline is the page's; a second, after it moved, starts
      // the gesture from where both are.
      fingers.down(1, 50, 50);
      fingers.move({ 1: [50, 90] });
      fingers.down(2, 100, 90);
      expect(controls.view).toEqual(HOME);
      fingers.move({ 1: [62, 90], 2: [112, 90] }, 1);
      fingers.move({ 1: [112, 90], 2: [162, 90] }, 5);
      expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 4);
      expect(controls.view.zoom).toBeCloseTo(1);
    });

    it("leave one touch inline to the page, and a pen with a finger is not two", () => {
      const { element, nudged, settled, controls } = setUp();
      const fingers = hand(element);
      fingers.down(1, 50, 20);
      const moves = fingers.move({ 1: [50, 90] });
      expect(moves.some((move) => move.defaultPrevented)).toBe(false);
      fingers.up(1, false);
      expect(controls.view).toEqual(HOME);
      // A pen and a finger, in the full window too: no zoom by their
      // spread, no cover.
      for (const full of [false, true]) {
        controls.setFull(full);
        nudged.mockClear();
        pointer(element, "pointerdown", 40, 50, { pointerType: "pen" });
        pointer(element, "pointerdown", 60, 50, {
          pointerType: "touch",
          pointerId: 2,
        });
        pointer(element, "pointermove", 90, 50, {
          pointerType: "touch",
          pointerId: 2,
        });
        expect(controls.view.zoom).toBe(1);
        pointer(element, "pointerup", 90, 50, {
          pointerType: "touch",
          pointerId: 2,
        });
        pointer(element, "pointerup", 40, 50, { pointerType: "pen" });
      }
      // A pen's own scroll shows no cover.
      controls.setFull(false);
      nudged.mockClear();
      touchEvent(element, "touchstart", [[50, 20]], { touchType: "stylus" });
      touchEvent(element, "touchmove", [[50, 90]], { touchType: "stylus" });
      expect(nudged).not.toHaveBeenCalled();
      expect(settled).not.toHaveBeenCalled();
    });

    it("cancel the page's moves while two are down, and after one lifts until the last", () => {
      const { element, clicked, nudged, controls } = setUp();
      const fingers = hand(element);
      fingers.down(1, 80, 50);
      fingers.down(2, 120, 50);
      expect(
        fingers
          .move({ 1: [70, 50], 2: [130, 50] })
          .every((m) => m.defaultPrevented),
      ).toBe(true);
      // The finger left neither turns, nor taps, nor shows the cover, and
      // its moves are still cancelled.
      fingers.up(2, false);
      const view = { ...controls.view };
      expect(
        fingers.move({ 1: [70, 120] }).every((m) => m.defaultPrevented),
      ).toBe(true);
      expect(controls.view).toEqual(view);
      expect(nudged).not.toHaveBeenCalled();
      fingers.up(1);
      expect(clicked).not.toHaveBeenCalled();
      // The next sequence, one finger from the start, is the page's.
      fingers.down(1, 50, 20);
      expect(
        fingers.move({ 1: [50, 90] }).some((m) => m.defaultPrevented),
      ).toBe(false);
    });

    it("forget a finger whose release was lost once no touch is left", () => {
      const { element, settled, controls } = setUp();
      controls.setFull(true);
      const touch = { pointerType: "touch" };
      pointer(element, "pointerdown", 50, 50, touch);
      touchEvent(element, "touchstart", [[50, 50]]);
      touchEvent(element, "touchend", []);
      // A finger alone again: it turns, as one does in the full window,
      // and does not zoom against the lost one.
      pointer(element, "pointerdown", 100, 50, { ...touch, pointerId: 2 });
      expect(settled).not.toHaveBeenCalled();
      pointer(element, "pointermove", 150, 50, { ...touch, pointerId: 2 });
      expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 4);
      expect(controls.view.zoom).toBe(1);
    });

    it("are not two with a pen: the finger's scroll is not cancelled", () => {
      const { element, nudged } = setUp();
      const pen = [50, 20, "stylus"] as const;
      touchEvent(element, "touchstart", [pen]);
      touchEvent(element, "touchstart", [pen, [80, 20]]);
      const move = touchEvent(element, "touchmove", [pen, [80, 90]]);
      expect(move.defaultPrevented).toBe(false);
      // The finger's own scroll, past the slop, shows the cover.
      expect(nudged).toHaveBeenCalledWith("touch");
    });

    it("take a page zoomed by a browser's rounding, under 1.01, as unzoomed", () => {
      vi.stubGlobal(
        "visualViewport",
        Object.assign(new EventTarget(), { scale: 1.005 }),
      );
      const { element, controls, fingers } = pair();
      expect(element.style.touchAction).toBe("pan-y");
      fingers.move({ 1: [80, 50], 2: [120, 50] });
      expect(controls.view.zoom).toBeCloseTo(0.5);
    });

    it("are left to a page the reader has zoomed, to pinch it back out", () => {
      const viewport = Object.assign(new EventTarget(), { scale: 2 });
      vi.stubGlobal("visualViewport", viewport);
      const { element, settled, controls } = setUp();
      expect(element.style.touchAction).toBe("pan-x pan-y pinch-zoom");
      const fingers = hand(element);
      fingers.down(1, 80, 50);
      fingers.down(2, 120, 50);
      const moves = fingers.move({ 1: [40, 80], 2: [160, 80] });
      expect(moves.some((move) => move.defaultPrevented)).toBe(false);
      expect(controls.view).toEqual(HOME);
      expect(settled).not.toHaveBeenCalled();
      fingers.up(2, false);
      fingers.up(1, false);
      // Back at 1, from the next gesture, they are the view's.
      viewport.scale = 1;
      viewport.dispatchEvent(new Event("resize"));
      expect(element.style.touchAction).toBe("pan-y");
      fingers.down(1, 80, 50);
      fingers.down(2, 120, 50);
      fingers.move({ 1: [60, 50], 2: [140, 50] });
      expect(controls.view.zoom).toBeCloseTo(0.5);
      // The full window keeps them, zoomed or not.
      viewport.scale = 2;
      viewport.dispatchEvent(new Event("resize"));
      controls.setFull(true);
      expect(element.style.touchAction).toBe("none");
    });
  });

  describe("the cover's nudges (plan 103)", () => {
    it("tell of nothing while another touch is down off the view", () => {
      const { element, nudged } = setUp();
      touchEvent(element, "touchstart", [[50, 50]], { elsewhere: [[300, 50]] });
      const move = touchEvent(element, "touchmove", [[50, 120]], {
        elsewhere: [[330, 50]],
      });
      expect(move.defaultPrevented).toBe(false);
      expect(nudged).not.toHaveBeenCalled();
    });

    it("tell of nothing, and leave Safari's gestures alone, on a zoomed page", () => {
      vi.stubGlobal(
        "visualViewport",
        Object.assign(new EventTarget(), { scale: 1.5 }),
      );
      const { element, nudged } = setUp();
      const gesture = (type: string) => {
        const event = Object.assign(new Event(type, { cancelable: true }), {
          scale: 2,
        });
        element.dispatchEvent(event);
        return event;
      };
      const touch = { pointerType: "touch" };
      pointer(element, "pointerdown", 50, 50, touch);
      touchEvent(element, "touchstart", [[50, 50]]);
      expect(gesture("gesturestart").defaultPrevented).toBe(false);
      expect(gesture("gesturechange").defaultPrevented).toBe(false);
      touchEvent(element, "touchmove", [[50, 120]]);
      pointer(element, "pointercancel", 50, 120, touch);
      expect(nudged).not.toHaveBeenCalled();
    });

    it("tell of one finger the page scrolls past the view, never of a tap", () => {
      const { element, nudged } = setUp();
      // A tap may move within the slop.
      touchEvent(element, "touchstart", [[50, 50]]);
      touchEvent(element, "touchmove", [[50, 58]]);
      touchEvent(element, "touchend", []);
      expect(nudged).not.toHaveBeenCalled();
      touchEvent(element, "touchstart", [[50, 50]]);
      touchEvent(element, "touchmove", [[50, 50 + TOUCH_SLOP + 1]]);
      expect(nudged).toHaveBeenLastCalledWith("touch");
      // And every move after, though the scrolling browser lets none be
      // cancelled, back within the slop too.
      for (const y of [80, 100, 55])
        touchEvent(element, "touchmove", [[50, y]], { cancelable: false });
      expect(nudged).toHaveBeenCalledTimes(4);
      touchEvent(element, "touchend", []);
    });

    it("tell of a finger's press the browser took for a scroll, inline", () => {
      const { element, nudged, controls } = setUp();
      const touch = { pointerType: "touch" };
      pointer(element, "pointerdown", 50, 50, touch);
      pointer(element, "pointercancel", 50, 50, touch);
      expect(nudged).toHaveBeenCalledWith("touch");
      // Not a pen's.
      nudged.mockClear();
      pointer(element, "pointerdown", 50, 50, { pointerType: "pen" });
      pointer(element, "pointercancel", 50, 50, { pointerType: "pen" });
      expect(nudged).not.toHaveBeenCalled();
      // Nor in the full window.
      controls.setFull(true);
      pointer(element, "pointerdown", 50, 50, touch);
      pointer(element, "pointercancel", 50, 50, touch);
      expect(nudged).not.toHaveBeenCalled();
    });

    it("tell of the plain wheel inline; a zoom settles them", () => {
      const { element, nudged, settled, controls } = setUp();
      // Not a sideways scroll.
      wheel(element, { deltaX: 100 });
      expect(nudged).not.toHaveBeenCalled();
      wheel(element, { deltaY: 100 });
      expect(nudged).toHaveBeenCalledWith("wheel");
      nudged.mockClear();
      wheel(element, { deltaY: 10, ctrlKey: true });
      wheel(element, { deltaY: 10, metaKey: true });
      expect(nudged).not.toHaveBeenCalled();
      expect(settled).toHaveBeenCalledTimes(2);
      // None in the full window, where the wheel zooms and a finger turns.
      controls.setFull(true);
      wheel(element, { deltaY: 10 });
      touchEvent(element, "touchstart", [[50, 50]]);
      touchEvent(element, "touchmove", [[50, 120]]);
      expect(nudged).not.toHaveBeenCalled();
    });
  });

  describe("closer, and toward the pointer (plan 105)", () => {
    /**
     * A tablet's bounds, with its margin and plinth, and the rectangle
     * through its outermost squares' centres.
     */
    const tablet = (columns: number, rows: number) => ({
      bounds: [-1, 1].flatMap((x) =>
        [-1, 1].flatMap((z) =>
          [-0.3, 1 / 4].map((y): [number, number, number] => [
            x * (columns / 2 + 0.15),
            y,
            z * (rows / 2 + 0.15),
          ]),
        ),
      ),
      area: {
        x: [-(columns - 1) / 2, (columns - 1) / 2],
        z: [-(rows - 1) / 2, (rows - 1) / 2],
      } as GroundArea,
    });
    const WATCHTOWER = tablet(12, 13);
    const UNION = tablet(5, 4);
    /** The boxes' ratios (`tablet3DRatio`), at which both axes bind. */
    const [WATCHTOWER_BOX, UNION_BOX] = [1.67, 2.06];
    const degrees = (angle: number) => (angle * Math.PI) / 180;

    /**
     * The orbit on a tablet in a box 100 px high, its closest zoom from a
     * square's width, with ways to find a point on screen and the ground
     * under a point of the screen.
     */
    function closer(aspect: number, scene = WATCHTOWER) {
      const element = document.createElement("div");
      const box = { left: 0, top: 0, width: 100 * aspect, height: 100 };
      element.getBoundingClientRect = () => box as DOMRect;
      const camera = new PerspectiveCamera(30, aspect);
      const changed = vi.fn();
      const controls = orbit(element, camera, {
        home: HOME,
        ...scene,
        detail: 1,
        changed,
      });
      /** Where a point lands in the box, in pixels. */
      const client = (point: Vector3) => {
        const { x, y } = point.clone().project(camera);
        return [((x + 1) / 2) * box.width, ((1 - y) / 2) * box.height];
      };
      /** The ground point (y = 0) under a point of the box. */
      const ground = (x: number, y: number) => {
        const ray = new Vector3(
          (x / box.width) * 2 - 1,
          1 - (y / box.height) * 2,
          0.5,
        )
          .unproject(camera)
          .sub(camera.position);
        return camera.position
          .clone()
          .addScaledVector(ray, -camera.position.y / ray.y);
      };
      /** Ctrl and the wheel with the cursor at a client point. */
      const wheelAt = ([clientX, clientY]: number[], deltaY: number) =>
        wheel(element, { ctrlKey: true, deltaY, clientX, clientY });
      const middle = [box.width / 2, box.height / 2];
      /**
       * Brings a ground point to the middle at the closest zoom, as a
       * reader can: in toward it, then out a little toward the middle and
       * in a little toward it, again and again. Each step out narrows the
       * region a little, so the smaller the steps the nearer it comes.
       */
      const pull = (point: Vector3, fine = false) => {
        for (let step = 0; step < 30; step += 1) wheelAt(client(point), -50);
        const [delta, times] = fine ? [1, 1000] : [10, 200];
        for (let step = 0; step < times; step += 1) {
          wheelAt(middle, delta);
          wheelAt(client(point), -delta);
        }
      };
      return {
        element,
        camera,
        changed,
        controls,
        client,
        ground,
        wheelAt,
        middle,
        pull,
        box,
      };
    }
    /** A repeatable sequence of numbers from 0 to 1. */
    const random = (seed: number) => () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    /** A point of a tablet's area. */
    const onArea = ({ x, z }: GroundArea, next: () => number) =>
      new Vector3(
        x[0] + next() * (x[1] - x[0]),
        0,
        z[0] + next() * (z[1] - z[0]),
      );
    const near = (a: readonly number[], b: readonly number[], within: number) =>
      a.forEach((value, at) =>
        expect(Math.abs(value - b[at])).toBeLessThan(within),
      );

    it("keeps every bound within the fit's margin at home, at every aspect", () => {
      for (const scene of [WATCHTOWER, UNION])
        for (const aspect of [0.46, 1, 1.6, 1.875, 2.2, 812 / 375]) {
          const { camera } = closer(aspect, scene);
          const points = scene.bounds.map((point) =>
            new Vector3(...point).project(camera),
          );
          const reach = Math.max(
            ...points.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]),
          );
          // 3.5% of the frame left on each side, on the axis that binds.
          expect(reach).toBeCloseTo(FIT_REACH, 9);
          expect(FIT_REACH).toBe(0.93);
        }
    });

    it("comes close enough for a square to span 80% of the shorter side; the Union keeps 0.25", () => {
      /** At home at the closest zoom: a square's share of the shorter side. */
      const span = (aspect: number, scene: typeof WATCHTOWER) => {
        const { camera, controls } = closer(aspect, scene);
        controls.set({ zoom: 0 });
        const [left, right] = [-0.5, 0.5].map(
          (x) => new Vector3(x, 0, 0).add(controls.target).project(camera).x,
        );
        return {
          zoom: controls.view.zoom,
          share: ((right - left) / 2) * Math.max(1, aspect),
        };
      };
      for (const aspect of [0.46, 1, WATCHTOWER_BOX, 2.2]) {
        const { zoom, share } = span(aspect, WATCHTOWER);
        expect(zoom).toBeLessThan(0.13);
        expect(share).toBeCloseTo(0.8, 9);
      }
      // A square already fills most of the Union's box at 0.25.
      for (const aspect of [1.6, 1.875, UNION_BOX, 2.2]) {
        const { zoom, share } = span(aspect, UNION);
        expect(zoom).toBe(0.25);
        expect(share).toBeGreaterThan(0.8);
      }
      // Not in a tall window, where the same rule takes it closer.
      expect(span(0.46, UNION).share).toBeCloseTo(0.8, 9);
    });

    /** A view from a random side and height, zoomed to 1. */
    const anywhere = (next: () => number) => ({
      azimuth: next() * 2 * Math.PI,
      elevation: degrees(12 + next() * 77.5),
      zoom: 1,
    });

    it("keeps the point under the cursor there while zooming in, and retraces zooming out, from any side", () => {
      const next = random(105);
      for (const scene of [WATCHTOWER, UNION])
        for (const aspect of [0.46, WATCHTOWER_BOX, UNION_BOX])
          for (let trial = 0; trial < 8; trial += 1) {
            const made = closer(aspect, scene);
            const { camera, controls, client, wheelAt } = made;
            controls.set(anywhere(next));
            const start = camera.position.clone();
            const point = onArea(scene.area, next);
            const at = client(point);
            // In by four steps, the point never moving on screen (four
            // stay over the floor's hold, even at 12°); then out by four
            // at the same point, back through the same views.
            const way: Vector3[] = [];
            for (let step = 0; step < 4; step += 1) {
              way.push(camera.position.clone());
              wheelAt(at, -20);
              near(client(point), at, 1e-6);
            }
            expect(controls.view.zoom).toBeCloseTo(Math.exp(-0.4), 9);
            for (const before of way.reverse()) {
              wheelAt(at, 20);
              expect(camera.position.distanceTo(before)).toBeLessThan(1e-9);
            }
            expect(camera.position.distanceTo(start)).toBeLessThan(1e-9);
            // All the way in: still under the cursor, and on the tablet.
            for (let step = 0; step < 30; step += 1) {
              wheelAt(at, -50);
              near(client(point), at, 1e-6);
            }
            const [x, z] = [controls.target.x, controls.target.z];
            expect(Math.abs(x)).toBeLessThanOrEqual(scene.area.x[1] + 0.5);
            expect(Math.abs(z)).toBeLessThanOrEqual(scene.area.z[1] + 0.5);
          }
    });

    it("ends at plan 102's centre at a zoom of 1, zoomed out from anywhere", () => {
      const next = random(7);
      for (const scene of [WATCHTOWER, UNION])
        for (let trial = 0; trial < 8; trial += 1) {
          const { camera, controls, client, wheelAt } = closer(
            WATCHTOWER_BOX,
            scene,
          );
          const side = anywhere(next);
          controls.set(side);
          const start = camera.position.clone();
          const centre = controls.target.clone();
          for (let step = 0; step < 30; step += 1)
            wheelAt(client(onArea(scene.area, next)), -50);
          // Out toward other points: a step across 1 stops there first.
          while (controls.view.zoom < 1)
            wheelAt(client(onArea(scene.area, next)), 37);
          expect(controls.target.distanceTo(centre)).toBeLessThan(1e-9);
          controls.set({ zoom: 1 });
          expect(camera.position.distanceTo(start)).toBeLessThan(1e-9);
        }
    });

    it("zooms in across 1 toward the ground under the cursor once at 1", () => {
      const made = closer(WATCHTOWER_BOX);
      const twin = closer(WATCHTOWER_BOX);
      const at = [40, 70];
      // The ground under the cursor in the centred framing at zoom 1.
      const under = twin.ground(at[0], at[1]);
      made.controls.set({ zoom: 1.05 });
      made.wheelAt(at, -50);
      expect(made.controls.view.zoom).toBeCloseTo(1.05 * Math.exp(-0.1), 9);
      near(made.client(under), at, 1e-6);
    });

    it("zooms toward the mouse's own place, to a fraction of a pixel, from a wheel's whole pixels", () => {
      const { element, client, wheelAt } = closer(WATCHTOWER_BOX);
      const point = new Vector3(-4.5, 0, 5);
      const [x, y] = client(point);
      // The pointer's events tell where it is; the wheel's, Chromium
      // truncates to whole pixels.
      pointer(element, "pointermove", x, y, { buttons: 0 });
      for (let step = 0; step < 30; step += 1)
        wheelAt([Math.trunc(x), Math.trunc(y)], -50);
      near(client(point), [x, y], 1e-6);
      // A wheel nowhere near the pointer's last place is taken as it is.
      const far = closer(WATCHTOWER_BOX);
      const whole = [Math.trunc(x), Math.trunc(y)];
      const ground = far.ground(whole[0], whole[1]);
      pointer(far.element, "pointermove", 5, 5, { buttons: 0 });
      far.wheelAt(whole, -50);
      near(far.client(ground), whole, 1e-6);
    });

    it("brings a corner pyramid to the middle, and turns and tilts about it", () => {
      for (const scene of [WATCHTOWER, UNION]) {
        const made = closer(
          scene === UNION ? UNION_BOX : WATCHTOWER_BOX,
          scene,
        );
        const { controls, client, middle } = made;
        const corner = new Vector3(scene.area.x[0], 0, scene.area.z[1]);
        made.pull(corner, true);
        expect(controls.target.distanceTo(corner)).toBeLessThan(0.02);
        const kept = controls.target.clone();
        const centred = () => {
          expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
          near(client(kept), middle, 1e-6);
        };
        // A step round each way, and a tilt from the lowest to the top.
        controls.step("left");
        centred();
        controls.step("right");
        controls.step("right");
        centred();
        for (let elevation = 12; elevation <= 89.5; elevation += 0.5) {
          controls.set({ elevation: degrees(elevation) });
          centred();
        }
      }
    });

    it("moves the point only a little on a small step out from a view the floor holds back", () => {
      for (const [scene, aspect] of [
        [UNION, UNION_BOX],
        [WATCHTOWER, 1],
      ] as const) {
        const made = closer(aspect, scene);
        const { controls, client, wheelAt, middle } = made;
        const corner = new Vector3(scene.area.x[0], 0, scene.area.z[1]);
        made.pull(corner, true);
        // Tilted to the lowest, the floor holds the camera back further
        // than the zoom asked for.
        controls.set({ elevation: degrees(12) });
        const kept = controls.target.clone();
        const before = client(kept);
        // A hundredth out: the point moves by about a hundredth of its
        // way to T0, under a pixel in a box 100 px high.
        wheelAt(middle, 1);
        expect(controls.target.distanceTo(kept)).toBeLessThan(0.02);
        near(client(kept), before, 1.5);
      }
    });

    it("keeps a pyramid brought to the middle through the full window and back", () => {
      const made = closer(WATCHTOWER_BOX);
      const { camera, controls, box } = made;
      const corner = new Vector3(5.5, 0, 6);
      made.pull(corner, true);
      const [kept, zoom, at] = [
        controls.target.clone(),
        controls.view.zoom,
        camera.position.clone(),
      ];
      const resize = (aspect: number) => {
        camera.aspect = aspect;
        box.width = 100 * aspect;
        controls.fit();
      };
      for (const aspect of [1, 0.8, 0.46]) {
        resize(aspect);
        // Still the closest zoom there, which is closer, about the same point.
        expect(controls.view.zoom).toBeLessThan(zoom);
        controls.set({ zoom: 0 });
        expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
        resize(WATCHTOWER_BOX);
        expect(controls.view.zoom).toBeCloseTo(zoom, 9);
        expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
        expect(camera.position.distanceTo(at)).toBeLessThan(1e-9);
      }
    });

    it("zooms toward the tablet's nearest square from past it, and toward the middle from above the horizon", () => {
      const { camera, controls, ground, wheelAt, middle } =
        closer(WATCHTOWER_BOX);
      const centre = controls.target.clone();
      const k = Math.exp(-0.1);
      // The top left corner shows the ground beyond the far left corner.
      const beyond = ground(0, 0);
      expect(beyond.x).toBeLessThan(-6);
      expect(beyond.z).toBeLessThan(-6.5);
      wheelAt([0, 0], -50);
      const corner = new Vector3(-5.5, 0, -6);
      const expected = corner.clone().lerp(centre, k);
      expect(controls.target.distanceTo(expected)).toBeLessThan(1e-9);
      // The bottom's middle shows the ground in front of the plinth.
      controls.reset();
      expect(ground(middle[0], 100).z).toBeGreaterThan(6.5);
      wheelAt([middle[0], 100], -50);
      const front = new Vector3(centre.x, 0, 6).lerp(centre, k);
      expect(controls.target.distanceTo(front)).toBeLessThan(1e-9);
      // Seen low, the top of the view is above the horizon.
      controls.set({ elevation: degrees(12), zoom: 0.5 });
      const looked = controls.target.clone();
      const top = new Vector3(0, 1, 0.5).unproject(camera).sub(camera.position);
      expect(top.y).toBeGreaterThan(0);
      wheelAt([middle[0], 0], -20);
      expect(controls.view.zoom).toBeCloseTo(0.5 * Math.exp(-0.1), 9);
      expect(controls.target.distanceTo(looked)).toBeLessThan(1e-9);
    });

    it("zooms toward the pointer by Safari's pinch", () => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query === "(pointer: fine)",
      }));
      const { element, controls, client } = closer(WATCHTOWER_BOX);
      const point = new Vector3(3.5, 0, -2.5);
      const [clientX, clientY] = client(point);
      const gesture = (type: string, scale: number) =>
        element.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), {
            scale,
            clientX,
            clientY,
          }),
        );
      gesture("gesturestart", 1);
      for (const scale of [1.5, 2, 3, 4]) {
        gesture("gesturechange", scale);
        near(client(point), [clientX, clientY], 1e-6);
      }
      expect(controls.view.zoom).toBeCloseTo(0.25, 9);
    });

    it("zooms toward two fingers' midpoint, after turning about the point looked at", () => {
      const { element, controls, client } = closer(WATCHTOWER_BOX);
      controls.setFull(true);
      const fingers = hand(element);
      const point = new Vector3(-2.5, 0, 3.5);
      const [x, y] = client(point);
      fingers.down(1, x - 10, y);
      fingers.down(2, x + 10, y);
      // Spread about the point: it stays between them, within a pixel
      // (each finger's move is an event, the midpoint between moving).
      fingers.move({ 1: [x - 30, y], 2: [x + 30, y] }, 40);
      expect(controls.view.zoom).toBeCloseTo(1 / 3, 9);
      near(client(point), [x, y], 1);
      // At the closest zoom, together to the right: a turn about the
      // point looked at, which stays where it is.
      fingers.up(1);
      fingers.up(2);
      controls.set({ zoom: 0 });
      const looked = controls.target.clone();
      fingers.down(1, x - 30, y);
      fingers.down(2, x + 30, y);
      fingers.move({ 1: [x + 30, y], 2: [x + 90, y] });
      expect(controls.view.azimuth).toBeLessThan(-0.1);
      // Within a fiftieth of a square: each finger moves in its own event,
      // so their spread, and the zoom, wavers by a step between them.
      expect(controls.target.distanceTo(looked)).toBeLessThan(0.02);
    });

    it("keeps its zoom and point within a new tablet, from a Watchtower's corner to the Union", () => {
      const { controls, pull } = closer(WATCHTOWER_BOX);
      pull(new Vector3(5.5, 0, 6));
      expect(controls.view.zoom).toBeLessThan(0.13);
      controls.fit(UNION.bounds, UNION.area);
      expect(controls.view.zoom).toBe(0.25);
      const { x, z } = controls.target.clone();
      // Within the Union's region at its closest: its area, grown to
      // take in plan 102's centre, which lies a little past its near row.
      controls.set({ zoom: 1 });
      const centre = controls.target;
      expect(x).toBeCloseTo(2, 9);
      expect(z).toBeCloseTo(Math.max(1.5, centre.z), 9);
    });

    it("keeps the near plane before the scene, the camera over its tops and the far plane past it, with the point at the corners", () => {
      for (const aspect of [0.46, 1, WATCHTOWER_BOX]) {
        const { camera, controls, pull } = closer(aspect);
        const tanY = Math.tan(degrees(15));
        const sight = Math.atan(tanY * Math.hypot(1, aspect));
        const [low, high] = [new Vector3(-6.15, -0.3, -6.65), new Vector3()];
        high.copy(low).negate().setY(0.25);
        for (const [x, z] of [
          [-5.5, -6],
          [5.5, -6],
          [-5.5, 6],
          [5.5, 6],
        ]) {
          controls.reset();
          pull(new Vector3(x, 0, z));
          for (let turn = 0; turn < 16; turn += 1)
            for (const elevation of [12, 45, 89.5]) {
              controls.set({
                azimuth: (turn * Math.PI) / 8,
                elevation: degrees(elevation),
              });
              const { position } = camera;
              expect(position.y).toBeGreaterThanOrEqual(0.5 - 1e-9);
              const nearest = position.distanceTo(
                position.clone().clamp(low, high),
              );
              expect(camera.near).toBeLessThan(nearest * Math.cos(sight));
              for (const [cx, cy, cz] of WATCHTOWER.bounds)
                expect(
                  position.distanceTo(new Vector3(cx, cy, cz)),
                ).toBeLessThan(camera.far);
            }
        }
      }
    });

    it("steps as the buttons do: a 15° turn, or a zoom by 1.25 toward the middle", () => {
      const { changed, controls } = closer(WATCHTOWER_BOX);
      const centre = controls.target.clone();
      controls.step("in");
      expect(controls.view.zoom).toBeCloseTo(0.8, 9);
      expect(controls.target.distanceTo(centre)).toBeLessThan(1e-9);
      controls.step("out");
      expect(controls.view.zoom).toBeCloseTo(1, 9);
      controls.step("left");
      expect(controls.view.azimuth).toBeCloseTo(Math.PI / 12, 9);
      controls.step("right");
      controls.step("right");
      expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 12, 9);
      controls.step("up");
      expect(controls.view.elevation).toBeCloseTo(Math.PI / 6, 9);
      controls.step("down");
      expect(controls.view.elevation).toBeCloseTo(Math.PI / 4, 9);
      expect(changed).toHaveBeenCalledTimes(7);
      // At a limit, nothing moves.
      for (let step = 0; step < 20; step += 1) controls.step("in");
      const closest = controls.view.zoom;
      controls.step("in");
      expect(controls.view.zoom).toBe(closest);
      for (let step = 0; step < 20; step += 1) controls.step("out");
      expect(controls.view.zoom).toBe(2.5);
    });

    describe("moving across the tablet (plan 106)", () => {
      /** The three ways a mouse grabs the ground, decided at the press. */
      const GRABS = {
        "a right-drag": { button: 2, buttons: 2 },
        "a Shift-drag": { shiftKey: true },
        "a Mac's Ctrl-drag": { ctrlKey: true },
      } as const;
      /** A mouse pressed at a point and moved through others, one event each. */
      const drag = (
        element: Element,
        how: (typeof GRABS)[keyof typeof GRABS],
        [x, y]: readonly number[],
        through: readonly (readonly number[])[],
        release = true,
      ) => {
        pointer(element, "pointerdown", x, y, how);
        for (const [tx, ty] of through)
          pointer(element, "pointermove", tx, ty, how);
        const [ex, ey] = through.at(-1) ?? [x, y];
        if (release)
          pointer(element, "pointerup", ex, ey, { ...how, buttons: 0 });
      };
      /** Whether the ray through a point of the box comes down to the ground. */
      const descends = (
        camera: PerspectiveCamera,
        box: { width: number; height: number },
        x: number,
        y: number,
      ) =>
        new Vector3((x / box.width) * 2 - 1, 1 - (y / box.height) * 2, 0.5)
          .unproject(camera)
          .sub(camera.position).y < 0;
      /** Whether the point looked at lies inside the area, not held at its edge. */
      const inside = (target: Vector3, { x, z }: GroundArea) =>
        target.x > x[0] + 1e-9 &&
        target.x < x[1] - 1e-9 &&
        target.z > z[0] + 1e-9 &&
        target.z < z[1] - 1e-9;
      /** Brings a ground point to the middle by a right-drag, in steps. */
      const bring = (made: ReturnType<typeof closer>, point: Vector3) => {
        const [x, y] = made.client(point);
        const [mx, my] = made.middle;
        const steps = [1, 2, 3, 4, 5, 6, 7, 8].map((step) => [
          x + ((mx - x) * step) / 8,
          y + ((my - y) * step) / 8,
        ]);
        drag(made.element, GRABS["a right-drag"], [x, y], steps);
      };

      it("keeps the ground grabbed under the cursor by any of the three, from any side and zoom, on the plinth and beyond", () => {
        const next = random(106);
        // Checks made after presses on a square, on an edge square's outer
        // half or the plinth, and on the ground beyond.
        const checked = [0, 0, 0];
        for (const scene of [WATCHTOWER, UNION])
          for (const how of Object.values(GRABS))
            for (let trial = 0; trial < 12; trial += 1) {
              const made = closer(
                scene === UNION ? UNION_BOX : WATCHTOWER_BOX,
                scene,
              );
              const { element, camera, controls, client, box } = made;
              controls.set({
                ...anywhere(next),
                zoom: 0.1 * 25 ** next(),
              });
              const { x, z } = scene.area;
              // A square, the outer half of an edge square or the plinth,
              // or the ground beyond the tablet.
              const held = [
                onArea(scene.area, next),
                new Vector3(x[1] + 0.4 + next() * 0.25, 0, z[0] + next() * 3),
                new Vector3(x[0] + next() * 3, 0, z[1] + 1 + next() * 2),
              ][trial % 3];
              let [cx, cy] = client(held);
              if (cx < 0 || cx > box.width || cy < 0 || cy > box.height)
                continue;
              pointer(element, "pointerdown", cx, cy, how);
              for (let move = 0; move < 12; move += 1) {
                // Past the threshold first, then anywhere near.
                cx += move ? (next() - 0.5) * 16 : 6;
                cy += move ? (next() - 0.5) * 16 : 0;
                pointer(element, "pointermove", cx, cy, how);
                if (
                  descends(camera, box, cx, cy) &&
                  inside(controls.target, scene.area)
                ) {
                  near(client(held), [cx, cy], 1e-6);
                  checked[trial % 3] += 1;
                }
              }
              pointer(element, "pointerup", cx, cy, { ...how, buttons: 0 });
            }
        // 146, 90 and 60 of them when written.
        for (const each of checked) expect(each).toBeGreaterThan(40);
      });

      it("moves at the fitted zoom, and turns and tilts about the point it leaves", () => {
        for (const scene of [WATCHTOWER, UNION]) {
          const made = closer(
            scene === UNION ? UNION_BOX : WATCHTOWER_BOX,
            scene,
          );
          const { controls, client, middle } = made;
          const centre = controls.target.clone();
          const square = new Vector3(scene.area.x[0] + 0.5, 0, 0.5);
          bring(made, square);
          expect(controls.view.zoom).toBe(1);
          expect(controls.target.distanceTo(square)).toBeLessThan(1e-6);
          expect(controls.target.distanceTo(centre)).toBeGreaterThan(1);
          const kept = controls.target.clone();
          const still = () => {
            expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
            near(client(kept), middle, 1e-6);
          };
          for (const turn of [15, -15, 45, -45]) {
            controls.set({ azimuth: degrees(turn) });
            still();
          }
          for (let elevation = 12; elevation <= 89.5; elevation += 0.5) {
            controls.set({ elevation: degrees(elevation) });
            still();
          }
        }
      });

      it("keeps a moved point zooming in above the fitted zoom, toward the cursor too, and eases it back zooming out to the farthest", () => {
        const made = closer(WATCHTOWER_BOX);
        const { controls, client, wheelAt } = made;
        controls.set({ zoom: 1.5 });
        const centre = controls.target.clone();
        bring(made, new Vector3(-3.5, 0, 2.5));
        const moved = controls.target.clone();
        expect(moved.distanceTo(centre)).toBeGreaterThan(3);
        controls.step("in");
        expect(controls.view.zoom).toBeCloseTo(1.2, 9);
        expect(controls.target.distanceTo(moved)).toBeLessThan(1e-9);
        // Toward the cursor: what is under it stays there.
        const point = new Vector3(-1.5, 0, 4.5);
        const at = client(point);
        wheelAt(at, -10);
        expect(controls.view.zoom).toBeGreaterThan(1);
        near(client(point), at, 1e-6);
        // Out to the farthest: a little nearer the centre each step, never
        // there at once, and there at the end.
        let left = controls.target.distanceTo(centre);
        const ways: number[] = [];
        while (controls.view.zoom < 2.5) {
          controls.step("out");
          const now = controls.target.distanceTo(centre);
          expect(now).toBeLessThanOrEqual(left + 1e-12);
          ways.push(now);
          left = now;
        }
        expect(ways.length).toBeGreaterThan(2);
        expect(ways[0]).toBeGreaterThan(1);
        expect(left).toBeLessThan(1e-9);
        // The centred framing, as from home.
        const twin = closer(WATCHTOWER_BOX);
        twin.controls.set({ zoom: 2.5 });
        expect(
          made.camera.position.distanceTo(twin.camera.position),
        ).toBeLessThan(1e-9);
      });

      it("ends at the centred framing zooming out to the fitted zoom from closer, and at Reset", () => {
        const made = closer(WATCHTOWER_BOX);
        const { camera, controls } = made;
        const [centre, home] = [
          controls.target.clone(),
          camera.position.clone(),
        ];
        controls.set({ zoom: 0.5 });
        bring(made, new Vector3(4.5, 0, -5));
        expect(controls.target.distanceTo(centre)).toBeGreaterThan(4);
        // Out past 1 by the key: the step stops at 1 on its way.
        while (controls.view.zoom < 1) controls.step("out");
        expect(controls.target.distanceTo(centre)).toBeLessThan(1e-9);
        controls.set({ zoom: 1 });
        expect(camera.position.distanceTo(home)).toBeLessThan(1e-9);
        // Reset, at once, from a move at any zoom.
        controls.set({ azimuth: 1, zoom: 1.7 });
        bring(made, new Vector3(-4.5, 0, 5));
        controls.reset();
        expect(controls.view).toEqual(HOME);
        expect(camera.position.distanceTo(home)).toBeLessThan(1e-9);
        // And the region is the centre alone again: a turn shows plan 102's.
        controls.set({ zoom: 1.7 });
        controls.set({ zoom: 1 });
        expect(camera.position.distanceTo(home)).toBeLessThan(1e-9);
      });

      it("grabs nothing above the horizon, and stops at it dragging up into the sky, seen low", () => {
        const made = closer(WATCHTOWER_BOX);
        const { element, camera, controls, changed, box, middle } = made;
        controls.set({ elevation: degrees(12), zoom: 0.5 });
        expect(descends(camera, box, middle[0], 0)).toBe(false);
        const [view, kept, at] = [
          { ...controls.view },
          controls.target.clone(),
          camera.position.clone(),
        ];
        changed.mockClear();
        // Pressed in the sky: no move, and no turn either.
        drag(
          element,
          GRABS["a Shift-drag"],
          [middle[0], 0],
          [
            [middle[0] + 30, 10],
            [middle[0] - 30, 60],
          ],
        );
        expect(changed).not.toHaveBeenCalled();
        expect(controls.view).toEqual(view);
        expect(camera.position.distanceTo(at)).toBe(0);
        // From the ground up to the top, a pixel a move: the point stays on
        // the tablet and finite all the way, near the horizon where the far
        // plane holds the ground; once in the sky, nothing moves.
        pointer(element, "pointerdown", middle[0], 90, GRABS["a right-drag"]);
        let sky: Vector3 | null = null;
        for (let y = 89; y >= 0; y -= 1) {
          pointer(element, "pointermove", middle[0], y, GRABS["a right-drag"]);
          const { x, z } = controls.target;
          expect(Number.isFinite(x) && Number.isFinite(z)).toBe(true);
          expect(Math.abs(x)).toBeLessThanOrEqual(5.5);
          expect(Math.abs(z)).toBeLessThanOrEqual(6);
          if (descends(camera, box, middle[0], y)) continue;
          sky ??= controls.target.clone();
          expect(controls.target.distanceTo(sky)).toBe(0);
        }
        expect(sky).not.toBeNull();
        expect(controls.target.distanceTo(kept)).toBeGreaterThan(1);
      });

      it("keeps a moved point through turns and tilts once a zoom out has narrowed its region", () => {
        const next = random(1061);
        for (const scene of [WATCHTOWER, UNION])
          for (const way of ["move at 1", "move at 1.5", "move at 0.6"]) {
            const made = closer(
              scene === UNION ? UNION_BOX : WATCHTOWER_BOX,
              scene,
            );
            const { controls, client } = made;
            const side = degrees(next() * 360);
            controls.set({ azimuth: side });
            const corner = new Vector3(
              scene.area.x[0] + 0.5,
              0,
              scene.area.z[1] - 0.5,
            );
            controls.set({ zoom: Number(way.slice(8)) });
            bring(made, corner);
            // One step out narrows the region, a little.
            controls.step("out");
            const kept = controls.target.clone();
            const at = client(kept);
            const still = () => {
              expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
              near(client(kept), at, 1e-6);
            };
            for (const turn of [15, -15, 45, -45]) {
              controls.set({ azimuth: side + degrees(turn) });
              expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
              controls.set({ azimuth: side });
              still();
            }
            for (let elevation = 12; elevation <= 89.5; elevation += 0.5) {
              controls.set({ elevation: degrees(elevation) });
              expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
            }
            controls.set({ elevation: HOME.elevation });
            still();
            // Out to where the share is 0 still ends at the centre.
            const end = controls.view.zoom < 1 ? 1 : 2.5;
            controls.set({ zoom: end });
            const twin = closer(
              scene === UNION ? UNION_BOX : WATCHTOWER_BOX,
              scene,
            );
            twin.controls.set({ azimuth: side, zoom: end });
            expect(
              controls.target.distanceTo(twin.controls.target),
            ).toBeLessThan(1e-9);
          }
      });

      it("turns a point brought there by zooming alone as plan 105 did, its region following the turn", () => {
        for (const scene of [WATCHTOWER, UNION]) {
          const box = scene === UNION ? UNION_BOX : WATCHTOWER_BOX;
          // Plan 105's rule: the point kept within T0 + s·(F − T0), F grown
          // to take in T0, for the new direction's T0, the share unchanged.
          const region = (azimuth: number, share: number, point: Vector3) => {
            const twin = closer(box, scene);
            twin.controls.set({ azimuth });
            const centre = twin.controls.target;
            const kept = point.clone();
            for (const axis of ["x", "z"] as const) {
              const [low, high] = scene.area[axis];
              const middle = centre[axis];
              kept[axis] = Math.min(
                middle + share * (Math.max(high, middle) - middle),
                Math.max(
                  middle + share * (Math.min(low, middle) - middle),
                  kept[axis],
                ),
              );
            }
            return kept;
          };
          const least = (() => {
            const twin = closer(box, scene);
            twin.controls.set({ zoom: 0 });
            return twin.controls.view.zoom;
          })();
          let moves = 0;
          for (const [way, turn] of [
            ["a tick in", 45],
            ["a tick in", 90],
            ["in toward a corner, a step out", -45],
            ["in toward a corner, a step out", 15],
          ] as const) {
            const made = closer(box, scene);
            const { controls, client, middle, wheelAt } = made;
            if (way === "a tick in") wheelAt(middle, -10);
            else {
              const corner = new Vector3(
                scene.area.x[1] - 0.5,
                0,
                scene.area.z[0] + 0.5,
              );
              for (let step = 0; step < 6; step += 1)
                wheelAt(client(corner), -20);
              controls.step("out");
            }
            const share = (1 - controls.view.zoom) / (1 - least);
            const before = controls.target.clone();
            controls.set({ azimuth: degrees(turn) });
            const expected = region(degrees(turn), share, before);
            expect(controls.target.distanceTo(expected)).toBeLessThan(1e-9);
            moves = Math.max(moves, controls.target.distanceTo(before));
          }
          // Not held: some turn carried the point round with its region.
          expect(moves).toBeGreaterThan(0.3);
        }
      });

      it("keeps a moved point through the full window and back, its region narrowed by a step out", () => {
        for (const start of [1, 0.6]) {
          const made = closer(WATCHTOWER_BOX);
          const { camera, controls, box } = made;
          controls.set({ azimuth: degrees(30), zoom: start });
          bring(made, new Vector3(-5, 0, 5.5));
          controls.step("out");
          const [kept, at] = [controls.target.clone(), camera.position.clone()];
          const resize = (aspect: number) => {
            camera.aspect = aspect;
            box.width = 100 * aspect;
            controls.fit();
            expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
          };
          for (const aspect of [1, 0.8, 0.46, 2.2]) {
            resize(aspect);
            resize(WATCHTOWER_BOX);
            expect(camera.position.distanceTo(at)).toBeLessThan(1e-9);
          }
        }
      });

      it("keeps a move on the tablet's own area, so that a turn never pulls it, where the centre lies past it", () => {
        // The Union in its box, seen low from 205°: plan 102's centre lies
        // a third of a square past its outermost squares' centres.
        const { controls } = closer(UNION_BOX, UNION);
        controls.set({ azimuth: degrees(205), elevation: degrees(12) });
        const { x, z } = controls.target;
        const past = Math.max(Math.abs(x) - 2, Math.abs(z) - 1.5);
        expect(past).toBeGreaterThan(0.3);
        expect(
          controls.key(new KeyboardEvent("keydown", { code: "KeyD" })),
        ).toBe(true);
        const kept = controls.target.clone();
        expect(Math.abs(kept.x)).toBeLessThanOrEqual(2);
        expect(Math.abs(kept.z)).toBeLessThanOrEqual(1.5);
        for (const turn of [-15, 15, -45, 45]) {
          controls.set({ azimuth: degrees(205 + turn) });
          expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
        }
      });

      it("keeps a moved point through another script, and brings it onto a new tablet", () => {
        const made = closer(WATCHTOWER_BOX);
        const { controls } = made;
        bring(made, new Vector3(4.5, 0, 1));
        const kept = controls.target.clone();
        // The same tablet's area again, as another script or version gives.
        controls.fit(WATCHTOWER.bounds, WATCHTOWER.area);
        expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
        controls.fit(UNION.bounds, UNION.area);
        expect(controls.target.x).toBeCloseTo(2, 9);
        expect(controls.target.z).toBeCloseTo(1, 6);
        // The whole tablet still open to it: a turn leaves it.
        const onUnion = controls.target.clone();
        controls.step("left");
        expect(controls.target.distanceTo(onUnion)).toBeLessThan(1e-9);
      });

      it("moves by W, A, S and D where they sit, and the arrows, Shift or not, along the way it faces", () => {
        const { camera, changed, controls } = closer(WATCHTOWER_BOX);
        const key = (init: KeyboardEventInit) =>
          controls.key(new KeyboardEvent("keydown", init));
        /** A tenth of the view's width at the point looked at. */
        const tenth = () =>
          0.1 *
          2 *
          camera.position.distanceTo(controls.target) *
          Math.tan(degrees(15)) *
          camera.aspect;
        const moves = (init: KeyboardEventInit, [dx, dz]: [number, number]) => {
          const [from, length, view] = [
            controls.target.clone(),
            tenth(),
            { ...controls.view },
          ];
          expect(key(init)).toBe(true);
          expect(controls.target.x - from.x).toBeCloseTo(dx * length, 9);
          expect(controls.target.z - from.z).toBeCloseTo(dz * length, 9);
          expect(controls.view).toEqual(view);
        };
        // From home, facing −z: W ahead, S back, A left, D right, by place:
        // AZERTY's Z, Q, S and D, a Hebrew keyboard's letters there.
        moves({ code: "KeyW", key: "w" }, [0, -1]);
        moves({ code: "KeyW", key: "z" }, [0, -1]);
        moves({ code: "KeyS", key: "ד" }, [0, 1]);
        moves({ code: "KeyA", key: "q" }, [-1, 0]);
        moves({ code: "KeyD", key: "d", shiftKey: true }, [1, 0]);
        moves({ code: "ArrowUp", key: "ArrowUp" }, [0, -1]);
        moves({ code: "ArrowUp", key: "ArrowUp", shiftKey: true }, [0, -1]);
        moves({ code: "ArrowLeft", key: "ArrowLeft" }, [-1, 0]);
        moves({ code: "ArrowLeft", key: "ArrowLeft", shiftKey: true }, [-1, 0]);
        moves({ key: "ArrowRight" }, [1, 0]);
        // The number pad with Num Lock off: its 8 sends ↑, its 2 ↓.
        moves({ code: "Numpad8", key: "ArrowUp" }, [0, -1]);
        moves({ code: "Numpad2", key: "ArrowDown" }, [0, 1]);
        // With Num Lock on it types digits, which are not ours.
        expect(key({ code: "Numpad8", key: "8" })).toBe(false);
        // Turned a quarter, ahead is −x and right is −z.
        controls.set({ azimuth: Math.PI / 2 });
        moves({ code: "KeyW", key: "w" }, [-1, 0]);
        moves(
          { code: "ArrowRight", key: "ArrowRight", shiftKey: true },
          [0, -1],
        );
        moves({ code: "ArrowDown", key: "ArrowDown" }, [1, 0]);
        // Q and E turn about the point; Shift with + zooms.
        const kept = controls.target.clone();
        expect(key({ code: "KeyE", key: "e" })).toBe(true);
        // E turns the viewer right, so the tablet anticlockwise, as the left
        // turn button does.
        expect(controls.view.azimuth).toBeCloseTo(
          Math.PI / 2 - Math.PI / 12,
          9,
        );
        expect(controls.target.distanceTo(kept)).toBeLessThan(1e-9);
        expect(key({ code: "Equal", key: "+", shiftKey: true })).toBe(true);
        expect(controls.view.zoom).toBeCloseTo(0.8, 9);
        // AZERTY's W, the browser's Ctrl with W, and a key composing text
        // are not moves.
        changed.mockClear();
        expect(key({ code: "KeyZ", key: "w" })).toBe(false);
        expect(key({ code: "KeyW", key: "w", ctrlKey: true })).toBe(false);
        expect(key({ code: "KeyW", key: "w", metaKey: true })).toBe(false);
        expect(key({ code: "KeyW", key: "w", isComposing: true })).toBe(false);
        expect(changed).not.toHaveBeenCalled();
      });

      it("chooses nothing, and moves nothing, by a grab's press without a drag", () => {
        for (const how of Object.values(GRABS)) {
          const { element, camera, changed, clicked, controls } = setUp();
          const [at, kept] = [camera.position.clone(), controls.target.clone()];
          pointer(element, "pointerdown", 100, 50, how);
          pointer(element, "pointermove", 101, 51, how);
          pointer(element, "pointerup", 101, 51, { ...how, buttons: 0 });
          expect(clicked).not.toHaveBeenCalled();
          expect(changed).not.toHaveBeenCalled();
          expect(camera.position.distanceTo(at)).toBe(0);
          expect(controls.target.distanceTo(kept)).toBe(0);
        }
      });

      it("keeps a mouse's menu off the view, and the one a right-drag's release opens anywhere, once", () => {
        const { element, controls } = setUp();
        const menu = (on: Element, init: PointerEventInit = {}) => {
          const event = new (init.pointerType ? PointerEvent : MouseEvent)(
            "contextmenu",
            { bubbles: true, cancelable: true, ...init },
          );
          on.dispatchEvent(event);
          return event.defaultPrevented;
        };
        const right = GRABS["a right-drag"];
        // Opened on the press, as Linux and macOS do: not on the view.
        pointer(element, "pointerdown", 100, 50, right);
        expect(menu(element)).toBe(true);
        pointer(element, "pointerup", 100, 50, { ...right, buttons: 0 });
        // Without a drag, one elsewhere is the page's.
        expect(menu(document.body)).toBe(false);
        // After a right-drag, the next anywhere is swallowed, once, as
        // Windows opens it on the release.
        drag(element, right, [100, 50], [[140, 60]]);
        expect(menu(document.body)).toBe(true);
        expect(menu(document.body)).toBe(false);
        // Not after a press or a key, which show that it is not coming.
        for (const after of ["pointerdown", "keydown"]) {
          drag(element, right, [100, 50], [[60, 40]]);
          document.body.dispatchEvent(new Event(after, { bubbles: true }));
          expect(menu(document.body)).toBe(false);
        }
        // Nor after a Shift-drag, whose menu is not the release's.
        drag(element, GRABS["a Shift-drag"], [100, 50], [[140, 60]]);
        expect(menu(document.body)).toBe(false);
        // A touch's long press is the browser's, as Chromium says or the
        // last press tells.
        expect(menu(element, { pointerType: "touch" })).toBe(false);
        pointer(element, "pointerdown", 100, 50, { pointerType: "touch" });
        expect(menu(element)).toBe(false);
        // Where Chromium names the mouse, that wins over the last press;
        // where it names nothing, the last press decides.
        expect(menu(element, { pointerType: "mouse" })).toBe(true);
        pointer(element, "pointerdown", 100, 50, right);
        pointer(element, "pointerup", 100, 50, { ...right, buttons: 0 });
        const unnamed = new PointerEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          pointerType: "",
        });
        element.dispatchEvent(unnamed);
        expect(unnamed.defaultPrevented).toBe(true);
        // Disposed, nothing is held back.
        drag(element, right, [100, 50], [[140, 60]]);
        controls.dispose();
        expect(menu(document.body)).toBe(false);
        expect(menu(element, { pointerType: "mouse" })).toBe(false);
      });
    });

    describe("held keys and buttons (plan 107)", () => {
      const FRAME = 1 / 60;
      /**
       * The orbit on a Watchtower in its box, animated: `smooth` eases a
       * press's step, as the page does where motion is welcome; without
       * it, a step lands at once, as under reduced motion.
       */
      function holding(smooth = true, scene = WATCHTOWER) {
        const made = closer(WATCHTOWER_BOX, scene);
        made.controls.dispose();
        const animate = vi.fn();
        const controls = orbit(made.element, made.camera, {
          home: HOME,
          ...scene,
          detail: 1,
          changed: made.changed,
          animate,
          smooth: () => smooth,
        });
        const press = (init: KeyboardEventInit) =>
          controls.key(
            new KeyboardEvent("keydown", { bubbles: true, ...init }),
          );
        const lift = (init: KeyboardEventInit) =>
          document.dispatchEvent(
            new KeyboardEvent("keyup", { bubbles: true, ...init }),
          );
        /** Frames of `dt` for `seconds`: whether the last said to go on. */
        const run = (seconds: number, dt = FRAME) => {
          let going = true;
          for (let frame = 0; frame < Math.round(seconds / dt); frame += 1)
            going = controls.tick(dt);
          return going;
        };
        /** Frames until the orbit says to stop: how many. */
        const still = () => {
          let frames = 1;
          while (controls.tick(FRAME) && frames < 10_000) frames += 1;
          expect(frames, "frames until still").toBeLessThan(10_000);
          return frames;
        };
        /** The view's width at its middle, in squares. */
        const width = () =>
          2 *
          made.camera.position.distanceTo(controls.target) *
          Math.tan(degrees(15)) *
          made.camera.aspect;
        return { ...made, controls, animate, press, lift, run, still, width };
      }
      const KEYS: Record<string, KeyboardEventInit> = {
        // The "left" step, the tablet clockwise: Q, turning the viewer
        // left (plan 109).
        Q: { code: "KeyQ", key: "q" },
        // The "up" step, lowering the view toward the horizon: F.
        F: { code: "KeyF", key: "f" },
        in: { code: "Equal", key: "+", shiftKey: true },
        out: { code: "Minus", key: "-" },
        W: { code: "KeyW", key: "w" },
        D: { code: "KeyD", key: "d" },
        S: { code: "KeyS", key: "s" },
        "↑": { code: "ArrowUp", key: "ArrowUp" },
        "Shift ↑": { code: "ArrowUp", key: "ArrowUp", shiftKey: true },
        PageUp: { code: "PageUp", key: "PageUp" },
      };

      it("moves exactly one step for a tap, at once or eased, whatever the frames", () => {
        for (const [name, init] of Object.entries(KEYS)) {
          const at = holding(false);
          // Down and up in the same frame: the step, at once, as before.
          expect(at.press(init)).toBe(true);
          at.lift(init);
          const once = at.camera.position.clone();
          expect(
            once.distanceTo(holding(false).camera.position),
          ).toBeGreaterThan(0.01);
          for (const frames of [[FRAME], [0.007, 0.05, 0.06], [0.1]]) {
            const eased = holding(true);
            eased.press(init);
            // Not yet: it eases from the next frame.
            expect(eased.camera.position.distanceTo(once)).toBeGreaterThan(
              0.01,
            );
            for (const dt of frames) eased.controls.tick(dt);
            eased.lift(init);
            eased.still();
            expect(eased.camera.position.distanceTo(once), name).toBeLessThan(
              1e-9,
            );
          }
          // Held a little under the delay, then let go: the step alone.
          const brief = holding(true);
          brief.press(init);
          brief.run(0.13);
          brief.lift(init);
          brief.still();
          expect(brief.camera.position.distanceTo(once), name).toBeLessThan(
            1e-9,
          );
        }
      });

      it("discards a tap after reset or a stalled frame past the threshold", () => {
        const at = holding(false);
        at.press(KEYS.Q);
        at.controls.reset();
        at.lift(KEYS.Q);
        expect(at.controls.view.azimuth).toBe(0);
        const down = new KeyboardEvent("keydown", KEYS.Q);
        const up = new KeyboardEvent("keyup", KEYS.Q);
        Object.defineProperty(up, "timeStamp", { value: down.timeStamp + 160 });
        at.controls.key(down);
        document.dispatchEvent(up);
        expect(at.controls.view.azimuth).toBe(0);
      });

      it("drops a pending tap on blur even when another key is listening", () => {
        const at = holding(false);
        at.press(KEYS.Q);
        at.run(0.1);
        at.controls.letGo("keys");
        at.press(KEYS.W);
        at.lift(KEYS.Q);
        at.lift(KEYS.W);
        expect(at.controls.view.azimuth).toBe(0);
      });

      it("glides on past the delay at its rate a second, from rest, and eases out", () => {
        const turn = holding();
        turn.press(KEYS.Q);
        expect(turn.animate).toHaveBeenCalled();
        turn.run(0.13);
        expect(turn.controls.view.azimuth).toBe(0);
        turn.run(0.05);
        expect(turn.controls.view.azimuth).toBeGreaterThan(0);
        expect(turn.controls.view.azimuth).toBeLessThan(0.01);
        turn.run(0.8);
        const at = turn.controls.view.azimuth;
        turn.run(0.5);
        // 60° a second, once eased in.
        expect(turn.controls.view.azimuth - at).toBeCloseTo(Math.PI / 6, 3);
        turn.lift(KEYS.Q);
        const released = turn.controls.view.azimuth;
        expect(turn.still()).toBeLessThan(12);
        // Its ease out: about τ of a second at full speed.
        expect(turn.controls.view.azimuth - released).toBeCloseTo(
          (Math.PI / 3) * 0.035,
          2,
        );
        expect(turn.controls.tick(FRAME)).toBe(false);

        // W: half the view's width a second, along the way it faces.
        const move = holding();
        // Close, so that it stays on the tablet.
        move.controls.set({ zoom: 0.25 });
        move.press(KEYS.W);
        move.run(0.8);
        const [from, width] = [move.controls.target.clone(), move.width()];
        move.run(1);
        const went = move.controls.target.clone().sub(from);
        expect(went.length() / width).toBeCloseTo(0.5, 3);
        expect(went.x).toBeCloseTo(0, 9);
        expect(went.z).toBeLessThan(0);

        // + zooms ×2 a second; F tilts 45° a second.
        const zoom = holding();
        zoom.press(KEYS.in);
        zoom.run(0.8);
        const closerBy = zoom.controls.view.zoom;
        zoom.run(0.5);
        expect(closerBy / zoom.controls.view.zoom).toBeCloseTo(Math.SQRT2, 2);
        const tilt = holding();
        tilt.controls.set({ elevation: degrees(85) });
        tilt.press(KEYS.F);
        tilt.run(0.8);
        const high = tilt.controls.view.elevation;
        tilt.run(0.5);
        expect(high - tilt.controls.view.elevation).toBeCloseTo(
          degrees(22.5),
          2,
        );
      });

      it("combines held keys and buttons no faster than one, and cancels opposites", () => {
        // Close, so that a second and a half of moving stays on the tablet.
        const close = () => {
          const at = holding();
          at.controls.set({ zoom: 0.25 });
          return at;
        };
        const speed = (keys: KeyboardEventInit[], buttons: string[] = []) => {
          const at = close();
          for (const init of keys) at.press(init);
          for (const motion of buttons)
            at.controls.hold(`button:${motion}`, motion as "forward", true);
          at.run(1);
          const [from, width] = [at.controls.target.clone(), at.width()];
          at.run(0.5);
          return {
            moved: at.controls.target.distanceTo(from) / width,
            at,
          };
        };
        const alone = speed([KEYS.W]).moved;
        expect(alone).toBeCloseTo(0.25, 3);
        // W with D: diagonally, at W's speed.
        const both = speed([KEYS.W, KEYS.D]);
        expect(both.moved).toBeCloseTo(alone, 9);
        // W and a button held for W's move: one speed.
        expect(speed([KEYS.W], ["forward"]).moved).toBeCloseTo(alone, 9);
        // W and S: their steps undo each other and nothing glides.
        const none = speed([KEYS.W, KEYS.S]);
        expect(none.moved).toBe(0);
        expect(
          none.at.controls.target.distanceTo(close().controls.target),
        ).toBeLessThan(1e-9);
        // Q while moving turns while moving.
        const turning = close();
        turning.press(KEYS.W);
        turning.press(KEYS.Q);
        turning.run(1);
        const [azimuth, target] = [
          turning.controls.view.azimuth,
          turning.controls.target.clone(),
        ];
        turning.run(0.25);
        expect(turning.controls.view.azimuth - azimuth).toBeCloseTo(
          Math.PI / 12,
          3,
        );
        expect(turning.controls.target.distanceTo(target)).toBeGreaterThan(0.3);
      });

      it("claims the system's repeats, which step nothing, and takes up a key let go while still down", () => {
        const at = holding(false);
        expect(at.press(KEYS.Q)).toBe(true);
        const stepped = at.controls.view.azimuth;
        for (let repeat = 0; repeat < 5; repeat += 1)
          expect(at.press({ ...KEYS.Q, repeat: true })).toBe(true);
        expect(at.controls.view.azimuth).toBe(stepped);
        // Not ours, repeated or not.
        expect(at.press({ code: "Tab", key: "Tab", repeat: true })).toBe(false);
        // Let go by the view's blur while still down; its next repeat takes
        // it up again, gliding at once from rest.
        at.controls.letGo("keys");
        at.still();
        at.run(1);
        expect(at.controls.view.azimuth).toBe(stepped);
        expect(at.press({ ...KEYS.Q, repeat: true })).toBe(true);
        at.run(0.5);
        const lost = 0.1 * (1 - Math.exp(-5));
        expect(at.controls.view.azimuth - stepped).toBeCloseTo(
          (Math.PI / 3) * (0.5 - lost),
          2,
        );
        at.lift(KEYS.Q);
        at.still();
        const done = at.controls.view.azimuth;
        at.run(1);
        expect(at.controls.view.azimuth).toBe(done);
      });

      it("fixes a key's meaning at its keydown: Shift let go of, or + become =", () => {
        const at = holding(false);
        at.press(KEYS["Shift ↑"]);
        const elevation = at.controls.view.elevation;
        const from = at.controls.target.clone();
        // Shift comes up; the arrow's repeats come without it, and it
        // still moves, as it began.
        for (let repeat = 0; repeat < 30; repeat += 1) {
          at.press({ ...KEYS["↑"], repeat: true });
          at.run(FRAME * 2);
        }
        expect(at.controls.view.elevation).toBe(elevation);
        expect(at.controls.target.distanceTo(from)).toBeGreaterThan(1);
        at.lift(KEYS["↑"]);
        at.still();
        // + let go of as =, by where it sits.
        at.press(KEYS.in);
        at.run(1);
        at.lift({ code: "Equal", key: "=" });
        at.still();
        const zoom = at.controls.view.zoom;
        at.run(1);
        expect(at.controls.view.zoom).toBe(zoom);
        // And where a key has no code, by its key.
        at.press({ key: "ArrowLeft" });
        at.run(1);
        at.lift({ key: "ArrowLeft" });
        at.still();
        expect(at.controls.tick(FRAME)).toBe(false);
        // The number pad's 8 with Num Lock off, held by its own place and
        // let go by it.
        const moved = at.controls.target.clone();
        at.press({ code: "Numpad8", key: "ArrowUp" });
        at.run(1);
        expect(at.controls.target.distanceTo(moved)).toBeGreaterThan(0.5);
        at.lift({ code: "Numpad8", key: "ArrowUp" });
        at.still();
        expect(at.controls.tick(FRAME)).toBe(false);
      });

      it("lets every hold go wherever its release may be lost, and keeps it through a menu kept off", () => {
        let hidden = false;
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => hidden,
        });
        const ways: Record<string, (at: ReturnType<typeof holding>) => void> = {
          "the key's own release on the page": (at) => at.lift(KEYS.W),
          "the view's blur": (at) => at.controls.letGo("keys"),
          "the window's blur": () => window.dispatchEvent(new Event("blur")),
          "a hidden page": () => {
            hidden = true;
            document.dispatchEvent(new Event("visibilitychange"));
            hidden = false;
          },
          "Ctrl going down": () =>
            document.body.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Control",
                ctrlKey: true,
                bubbles: true,
              }),
            ),
          "⌘ going down": () =>
            document.body.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Meta",
                metaKey: true,
                bubbles: true,
              }),
            ),
          "Alt going down": () =>
            document.body.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Alt",
                altKey: true,
                bubbles: true,
              }),
            ),
          "AltGraph going down": () =>
            document.body.dispatchEvent(
              new KeyboardEvent("keydown", { key: "AltGraph", bubbles: true }),
            ),
          "a menu shown": () =>
            document.body.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
              }),
            ),
          "the full window opening": (at) => at.controls.setFull(true),
          "the full window closing": (at) => {
            at.controls.setFull(true);
            at.press(KEYS.W);
            at.run(1);
            at.controls.setFull(false);
          },
        };
        for (const [name, way] of Object.entries(ways)) {
          const at = holding();
          at.press(KEYS.W);
          at.run(1);
          way(at);
          at.still();
          const stopped = at.controls.target.clone();
          at.run(1);
          expect(at.controls.target.distanceTo(stopped), name).toBe(0);
          expect(at.controls.tick(FRAME), name).toBe(false);
        }
        // The mouse's menu on the view, which the view keeps off, takes
        // nothing; nor does Shift, whose key goes on moving.
        const kept = holding();
        kept.press(KEYS.W);
        kept.run(1);
        kept.element.dispatchEvent(
          new PointerEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            pointerType: "mouse",
          }),
        );
        kept.press({ code: "ShiftLeft", key: "Shift", shiftKey: true });
        const going = kept.controls.target.clone();
        kept.run(0.5);
        expect(kept.controls.target.distanceTo(going)).toBeGreaterThan(0.5);
        // The view's blur lets go of the keys, not of a button held.
        kept.controls.hold("button:in", "in", true);
        kept.run(0.5);
        kept.controls.letGo("keys");
        const zoom = kept.controls.view.zoom;
        kept.run(0.5);
        expect(kept.controls.view.zoom).toBeLessThan(zoom * 0.8);
        // Disposed, nothing is held, and nothing is listened to.
        const remove = vi.spyOn(document, "removeEventListener");
        kept.controls.dispose();
        expect(remove.mock.calls.map(([type]) => type)).toContain("keyup");
        expect(kept.controls.tick(FRAME)).toBe(false);
        delete (document as { hidden?: boolean }).hidden;
      });

      it("pauses held motion while a drag, a grab, two fingers or a pinch work the view out, and goes on after", () => {
        vi.stubGlobal("matchMedia", (query: string) => ({
          matches: query === "(pointer: fine)",
        }));
        const gestures: Record<
          string,
          (at: ReturnType<typeof holding>) => () => void
        > = {
          "a mouse's press, turning or not": ({ element }) => {
            pointer(element, "pointerdown", 80, 50);
            return () =>
              pointer(element, "pointerup", 80, 50, { click: false });
          },
          "a grab": ({ element }) => {
            pointer(element, "pointerdown", 80, 50, { button: 2, buttons: 2 });
            return () =>
              pointer(element, "pointerup", 80, 50, {
                button: 2,
                click: false,
              });
          },
          "two fingers": ({ element }) => {
            const fingers = hand(element);
            fingers.down(1, 60, 50);
            fingers.down(2, 100, 50);
            return () => {
              fingers.up(2, false);
              fingers.up(1, false);
            };
          },
          "Safari's pinch": ({ element }) => {
            element.dispatchEvent(
              new Event("gesturestart", { cancelable: true }),
            );
            return () =>
              element.dispatchEvent(
                new Event("gestureend", { cancelable: true }),
              );
          },
        };
        for (const [name, gesture] of Object.entries(gestures)) {
          const at = holding();
          at.press(KEYS.Q);
          at.run(1);
          const end = gesture(at);
          const azimuth = at.controls.view.azimuth;
          // Paused, though the key is still held: frames go on.
          expect(at.run(0.5), name).toBe(true);
          expect(at.controls.view.azimuth, name).toBe(azimuth);
          end();
          // Then on again, from rest.
          at.run(FRAME);
          expect(at.controls.view.azimuth - azimuth, name).toBeLessThan(
            (Math.PI / 3) * FRAME * 0.5,
          );
          at.run(0.5);
          expect(at.controls.view.azimuth - azimuth, name).toBeGreaterThan(
            degrees(20),
          );
        }
      });

      it("keeps the share rules through held moves, turns and zooms", () => {
        const at = holding();
        // A held move opens the region; a held turn then keeps the point.
        at.press(KEYS.D);
        at.run(1);
        at.lift(KEYS.D);
        at.still();
        const moved = at.controls.target.clone();
        expect(moved.x).toBeGreaterThan(2);
        at.press(KEYS.Q);
        at.run(1.5);
        at.lift(KEYS.Q);
        at.still();
        expect(at.controls.target.distanceTo(moved)).toBeLessThan(1e-9);
        expect(at.controls.view.azimuth).toBeGreaterThan(degrees(60));
        // Zoomed in and held back out to the farthest: the centred framing
        // there, as a fresh view from that side has it.
        at.press(KEYS.in);
        at.run(1);
        at.lift(KEYS.in);
        at.still();
        at.press(KEYS.out);
        at.run(3);
        at.lift(KEYS.out);
        at.still();
        expect(at.controls.view.zoom).toBe(2.5);
        const fresh = holding(false);
        fresh.controls.set({ ...at.controls.view });
        expect(
          at.controls.target.distanceTo(fresh.controls.target),
        ).toBeLessThan(1e-9);
        expect(
          at.camera.position.distanceTo(fresh.camera.position),
        ).toBeLessThan(1e-9);
        // Zoomed in alone, held back out past 1: centred again from 1 on.
        const zoomed = holding();
        zoomed.wheelAt(zoomed.client(new Vector3(4, 0, 4)), -50);
        zoomed.wheelAt(zoomed.client(new Vector3(4, 0, 4)), -50);
        expect(zoomed.controls.target.length()).toBeGreaterThan(0.5);
        zoomed.press(KEYS.out);
        zoomed.run(1.8);
        zoomed.lift(KEYS.out);
        zoomed.still();
        expect(zoomed.controls.view.zoom).toBeGreaterThan(1);
        const centred = holding(false);
        centred.controls.set({ zoom: zoomed.controls.view.zoom });
        expect(
          zoomed.controls.target.distanceTo(centred.controls.target),
        ).toBeLessThan(1e-9);
      });

      it("lands exactly on home at Reset, cutting an ease out short", () => {
        const at = holding();
        const home = at.camera.position.clone();
        at.press(KEYS.W);
        at.press(KEYS.Q);
        at.run(1);
        at.lift(KEYS.W);
        at.lift(KEYS.Q);
        at.run(FRAME);
        expect(at.press({ code: "Digit0", key: "0" })).toBe(true);
        expect(at.camera.position.distanceTo(home)).toBeLessThan(1e-9);
        expect(at.controls.tick(FRAME)).toBe(false);
        expect(at.camera.position.distanceTo(home)).toBeLessThan(1e-9);
        // Reset's own key is no hold.
        expect(at.press({ code: "Digit0", key: "0", repeat: true })).toBe(true);
        expect(at.controls.tick(FRAME)).toBe(false);
      });

      it("goes as far for a key held a second whatever the frames, joining the glide within a frame", () => {
        const after = (dt: number) => {
          const at = holding();
          at.controls.set({ zoom: 0.25 });
          at.press(KEYS.W);
          at.run(1, dt);
          return { target: at.controls.target.clone(), width: at.width() };
        };
        const fine = after(1 / 240);
        for (const dt of [1 / 60, 0.05, 0.1, 0.125]) {
          const { target } = after(dt);
          expect(target.distanceTo(fine.target), String(dt)).toBeLessThan(1e-6);
        }
        // Only 0.85 s of the glide less its ease in, as the rates
        // give it.
        const from = holding();
        from.controls.set({ zoom: 0.25 });
        const way = fine.target.distanceTo(from.controls.target) / fine.width;
        const glided = 0.85 - 0.1 * (1 - Math.exp(-8.5));
        expect(way).toBeCloseTo(0.5 * glided, 9);
      });

      it("lands the first of two quick opposite taps at a limit, so that the second moves", () => {
        // The closest zoom: + does nothing, − then steps out.
        const zoom = holding();
        zoom.controls.set({ zoom: 0 });
        const closest = zoom.controls.view.zoom;
        zoom.press(KEYS.in);
        zoom.lift(KEYS.in);
        zoom.controls.tick(FRAME);
        zoom.press(KEYS.out);
        zoom.lift(KEYS.out);
        zoom.still();
        expect(zoom.controls.view.zoom).toBeCloseTo(closest * 1.25, 9);
        // The highest tilt: R does nothing, F then tilts.
        const tilt = holding();
        tilt.controls.set({ elevation: degrees(89.5) });
        tilt.press({ code: "KeyR", key: "r" });
        tilt.lift({ code: "KeyR", key: "r" });
        tilt.controls.tick(FRAME);
        tilt.press(KEYS.F);
        tilt.lift(KEYS.F);
        tilt.still();
        expect(tilt.controls.view.elevation).toBeCloseTo(degrees(74.5), 9);
        // The tablet's edge: D does nothing, A then moves.
        const edge = holding();
        edge.controls.set({ zoom: 0.25 });
        edge.press(KEYS.D);
        edge.run(3);
        edge.lift(KEYS.D);
        edge.still();
        expect(edge.controls.target.x).toBe(5.5);
        const width = edge.width();
        edge.press(KEYS.D);
        edge.lift(KEYS.D);
        edge.controls.tick(FRAME);
        edge.press({ code: "KeyA", key: "a" });
        edge.lift({ code: "KeyA", key: "a" });
        edge.still();
        expect(edge.controls.target.x).toBeCloseTo(5.5 - 0.1 * width, 9);
        // Two the same way add up, as before.
        const twice = holding();
        twice.press(KEYS.Q);
        twice.lift(KEYS.Q);
        twice.controls.tick(FRAME);
        twice.press(KEYS.Q);
        twice.lift(KEYS.Q);
        twice.still();
        expect(twice.controls.view.azimuth).toBeCloseTo(Math.PI / 6, 9);
      });

      it("stops listening to the page once every hold is let go of, and listens again for a repeat", () => {
        const at = holding();
        const add = vi.spyOn(document, "addEventListener");
        const remove = vi.spyOn(document, "removeEventListener");
        at.press(KEYS.W);
        expect(add.mock.calls.map(([type]) => type)).toContain("keyup");
        at.controls.letGo("keys");
        expect(remove.mock.calls.map(([type]) => type)).toContain("keyup");
        add.mockClear();
        // Its meaning kept: the repeat of a Shift-less arrow still moves.
        const moved = holding(false);
        moved.press(KEYS["Shift ↑"]);
        moved.controls.letGo("keys");
        moved.still();
        const elevation = moved.controls.view.elevation;
        const from = moved.controls.target.clone();
        moved.press({ ...KEYS["↑"], repeat: true });
        expect(add.mock.calls.map(([type]) => type)).toContain("keyup");
        moved.run(0.5);
        expect(moved.controls.view.elevation).toBe(elevation);
        expect(moved.controls.target.distanceTo(from)).toBeGreaterThan(1);
      });

      it("pauses no longer after a pinch whose end was lost, from the next press or the last finger up", () => {
        vi.stubGlobal("matchMedia", (query: string) => ({
          matches: query === "(pointer: fine)",
        }));
        for (const next of ["a press", "the last finger up"]) {
          const at = holding();
          at.press(KEYS.Q);
          at.run(1);
          at.element.dispatchEvent(
            new Event("gesturestart", { cancelable: true }),
          );
          const azimuth = at.controls.view.azimuth;
          at.run(0.5);
          expect(at.controls.view.azimuth, next).toBe(azimuth);
          if (next === "a press") {
            pointer(at.element, "pointerdown", 80, 50, {
              pointerType: "touch",
            });
            pointer(at.element, "pointerup", 80, 50, {
              pointerType: "touch",
              click: false,
            });
          } else touchEvent(at.element, "touchend", []);
          at.run(0.5);
          expect(at.controls.view.azimuth, next).toBeGreaterThan(
            azimuth + degrees(10),
          );
        }
      });

      it("glides a button held past the delay, and says so when let go", () => {
        const at = holding();
        expect(at.controls.hold("button:in", "in", true)).toBe(false);
        expect(at.animate).toHaveBeenCalled();
        // Its tap's step is the click's: nothing moves before the delay.
        at.run(0.25);
        expect(at.controls.view.zoom).toBe(1);
        expect(at.controls.hold("button:in", "in", false)).toBe(false);
        at.controls.hold("button:in", "in", true);
        at.run(1);
        expect(at.controls.view.zoom).toBeLessThan(0.7);
        expect(at.controls.hold("button:in", "in", false)).toBe(true);
        at.still();
        // A button let go of by the window's blur still says it glided.
        at.controls.hold("button:right", "right", true);
        at.run(0.5);
        window.dispatchEvent(new Event("blur"));
        expect(at.controls.hold("button:right", "right", false)).toBe(true);
      });
    });
  });
});

it("frames an elevated subject, holds its pivot on a turn and recentres on zoom out", () => {
  const el = document.createElement("div");
  const camera = new PerspectiveCamera(38, 1);
  const controls = orbit(el, camera, {
    inspect: { floor: 1.45 },
    detail: 0.45,
    home: HOME,
    bounds: [
      [-4, 0, -6],
      [4, 2.35, 5],
    ],
    changed: vi.fn(),
  });
  const start = camera.position.clone();
  const point = new Vector3(2, 1, -3);
  controls.focus(point, 2);
  expect(controls.target.distanceTo(point)).toBeLessThan(1e-8);
  expect(
    camera.position.distanceTo(point) * 2 * Math.tan((19 * Math.PI) / 180),
  ).toBeCloseTo(2);
  controls.set({ azimuth: 1 });
  expect(controls.target.y).toBe(1);
  controls.set({ zoom: 1 });
  expect(controls.target.y).toBe(0);
  controls.reset();
  expect(camera.position.distanceTo(start)).toBeLessThan(1e-8);
  controls.dispose();
});
