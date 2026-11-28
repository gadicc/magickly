// @vitest-environment jsdom
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DRAG_THRESHOLD, type OrbitView, orbit } from "./orbit";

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
    ({ width: 200, height: 100 }) as DOMRect;
  document.body.append(element);
  const camera = new PerspectiveCamera(30, aspect);
  const changed = vi.fn();
  const clicked = vi.fn();
  const controls = orbit(element, camera, {
    home,
    bounds: BOUNDS,
    changed,
    clicked,
  });
  return { element, camera, changed, clicked, controls };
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

/** Where the bounds land on screen, from −1 to 1 across and up. */
const projected = (camera: PerspectiveCamera) =>
  BOUNDS.map((point) => new Vector3(...point).project(camera));

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("orbit (plan 101)", () => {
  it("fits the bounds in the view at home, filling it one way, centred", () => {
    for (const elevation of [12, 30, 45, 60, 89.5])
      for (const aspect of [0.5, 12 / 13, 1, 2]) {
        const home = { ...HOME, elevation: (elevation * Math.PI) / 180 };
        const { camera, controls } = setUp(aspect, home);
        const points = projected(camera);
        for (const { x, y } of points) {
          expect(Math.abs(x)).toBeLessThanOrEqual(1 + 1e-9);
          expect(Math.abs(y)).toBeLessThanOrEqual(1 + 1e-9);
        }
        const reach = Math.max(
          ...points.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]),
        );
        expect(reach).toBeCloseTo(1, 6);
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
    const key = (controls: ReturnType<typeof orbit>, name: string) =>
      controls.key(new KeyboardEvent("keydown", { key: name }));
    // Zoomed in at 45°, then tilted down to 12°, where the floor holds
    // the camera back further than that zoom.
    const tilted = () => {
      const made = setUp(2.1);
      made.controls.fit(union);
      made.controls.set({ zoom: 0.25 });
      for (let press = 0; press < 4; press += 1) key(made.controls, "ArrowUp");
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
    expect(element.style.touchAction).toBe("pan-y pinch-zoom");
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

  it("ignores buttons other than the main one", () => {
    const { element, changed } = setUp();
    pointer(element, "pointerdown", 50, 50, { button: 2 });
    pointer(element, "pointermove", 150, 50, { button: 2 });
    expect(changed).not.toHaveBeenCalled();
  });

  it("zooms with Ctrl and the wheel, and leaves the plain wheel to the page", () => {
    const { element, changed, controls } = setUp();
    const plain = wheel(element, { deltaY: 100 });
    expect(plain.defaultPrevented).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    const zoom = wheel(element, { deltaY: -20, ctrlKey: true });
    expect(zoom.defaultPrevented).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(Math.exp(-0.2));
    // A mouse's notch counts no more than half an e-fold; lines count
    // as pixels.
    controls.reset();
    wheel(element, { deltaY: 120, ctrlKey: true });
    expect(controls.view.zoom).toBeCloseTo(Math.exp(0.5));
    controls.reset();
    wheel(element, { deltaY: 1, deltaMode: 1, ctrlKey: true });
    expect(controls.view.zoom).toBeCloseTo(Math.exp(0.33));
    // Never closer or further than its limits.
    for (let i = 0; i < 20; i += 1)
      wheel(element, { deltaY: 100, ctrlKey: true });
    expect(controls.view.zoom).toBe(2.5);
  });

  it("zooms by a trackpad's pinch in Safari, not a touch screen's", () => {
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
    const { element, changed, controls } = setUp();
    controls.dispose();
    pointer(element, "pointerdown", 50, 50);
    pointer(element, "pointermove", 150, 50);
    wheel(element, { deltaY: 10, ctrlKey: true });
    expect(changed).not.toHaveBeenCalled();
  });

  it("turns by one finger and zooms by two in the full window, and picks nothing", () => {
    const { element, changed, clicked, controls } = setUp();
    controls.setFull(true);
    expect(element.style.touchAction).toBe("none");
    const touch = { pointerType: "touch" };
    pointer(element, "pointerdown", 50, 50, touch);
    pointer(element, "pointermove", 150, 50, touch);
    expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 2);
    pointer(element, "pointerup", 150, 50, touch);
    // A second finger: the two spread twice as far apart halve the zoom.
    changed.mockClear();
    pointer(element, "pointerdown", 40, 50, touch);
    pointer(element, "pointerdown", 60, 50, { ...touch, pointerId: 2 });
    pointer(element, "pointermove", 80, 50, { ...touch, pointerId: 2 });
    expect(controls.view.zoom).toBeCloseTo(0.5);
    expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 2);
    expect(changed).toHaveBeenCalledTimes(1);
    pointer(element, "pointerup", 80, 50, { ...touch, pointerId: 2 });
    pointer(element, "pointerup", 40, 50, touch);
    // A tap picks nothing there; the plain wheel zooms.
    pointer(element, "pointerdown", 40, 50, touch);
    pointer(element, "pointerup", 40, 50, touch);
    expect(clicked).not.toHaveBeenCalled();
    expect(wheel(element, { deltaY: 20 }).defaultPrevented).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(0.5 * Math.exp(0.2));
    // Back on the page, a touch turns nothing again.
    controls.setFull(false);
    expect(element.style.touchAction).toBe("pan-y pinch-zoom");
    const turned = controls.view.azimuth;
    pointer(element, "pointerdown", 50, 50, touch);
    pointer(element, "pointermove", 150, 50, touch);
    expect(controls.view.azimuth).toBe(turned);
    expect(wheel(element, { deltaY: 20 }).defaultPrevented).toBe(false);
  });

  it("turns, zooms and resets by key, and leaves other keys alone", () => {
    const { changed, controls } = setUp();
    const key = (key: string, init: KeyboardEventInit = {}) =>
      controls.key(new KeyboardEvent("keydown", { key, ...init }));
    expect(key("ArrowRight")).toBe(true);
    expect(controls.view.azimuth).toBeCloseTo(-Math.PI / 12);
    // As a drag that way: up lowers the camera, as dragging up does.
    expect(key("ArrowUp")).toBe(true);
    expect(controls.view.elevation).toBeCloseTo(Math.PI / 4 - Math.PI / 12);
    expect(key("ArrowLeft") && key("ArrowDown")).toBe(true);
    expect(key("+") && key("=")).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(1 / 1.25 ** 2);
    expect(key("-") && key("−")).toBe(true);
    expect(controls.view.zoom).toBeCloseTo(1);
    expect(changed).toHaveBeenCalledTimes(8);
    controls.set({ azimuth: 1, zoom: 2 });
    expect(key("0")).toBe(true);
    expect(controls.view).toEqual(HOME);
    changed.mockClear();
    expect(key("Tab")).toBe(false);
    expect(key("a")).toBe(false);
    expect(key("ArrowLeft", { ctrlKey: true })).toBe(false);
    expect(key("+", { metaKey: true })).toBe(false);
    expect(key("0", { altKey: true })).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });

  it("takes a second finger mid-drag for a pinch, and goes on when a third lifts", () => {
    const { element, controls } = setUp();
    controls.setFull(true);
    const finger = (id: number) => ({ pointerType: "touch", pointerId: id });
    pointer(element, "pointerdown", 50, 50, finger(1));
    pointer(element, "pointermove", 100, 50, finger(1));
    const turned = controls.view.azimuth;
    expect(turned).not.toBe(0);
    // The second finger stops the turn and starts a pinch.
    pointer(element, "pointerdown", 150, 50, finger(2));
    pointer(element, "pointermove", 200, 50, finger(2));
    expect(controls.view.azimuth).toBe(turned);
    expect(controls.view.zoom).toBeCloseTo(0.5);
    // A third, then one of the first two lifted: no jump, and the pinch
    // goes on from the two left.
    pointer(element, "pointerdown", 20, 20, finger(3));
    pointer(element, "pointermove", 300, 50, finger(2));
    expect(controls.view.zoom).toBeCloseTo(0.5);
    pointer(element, "pointerup", 100, 50, finger(1));
    expect(controls.view.zoom).toBeCloseTo(0.5);
    pointer(element, "pointermove", 20, 20, finger(3));
    expect(controls.view.zoom).toBeCloseTo(0.5);
    // Their spread doubled from there, the zoom halves again.
    pointer(element, "pointermove", 580, 50, finger(2));
    expect(controls.view.zoom).toBeCloseTo(0.25);
  });
});
