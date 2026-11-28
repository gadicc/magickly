/**
 * Turning and zooming a camera about a scene, by the mouse (plan 101),
 * the scene kept in the middle of the view from every side (plan 102).
 * It is our own rather than three's `OrbitControls`, which sets
 * `touch-action: none` and would trap a phone's scroll. A drag turns the
 * camera about the scene, so a light fixed to the scene stays where it
 * is; Ctrl with the wheel, or a trackpad's pinch (Ctrl and the wheel in
 * Chromium and Firefox, `gesturechange` in Safari), zooms; the plain
 * wheel scrolls the page. There is no damping or inertia: each event
 * moves the camera once and asks for one frame. A touch or a pen taps,
 * as a click does, and otherwise is left to the page, which scrolls
 * past. In the full window (`setFull`) one finger turns, two zoom, the
 * plain wheel zooms and nothing is picked. The keys come through `key`
 * from the focused view.
 */
import { type PerspectiveCamera, Vector3 } from "three";

/** Where the camera is, about the point it looks at. */
export interface OrbitView {
  /** Radians about the vertical, 0 from +z. */
  azimuth: number;
  /** Radians above the ground, up to straight down. */
  elevation: number;
  /**
   * The distance as a share of the one that fits the scene at this
   * elevation; seen low, a close view stands back as far as keeps the
   * camera above the tops.
   */
  zoom: number;
}

export interface OrbitOptions {
  /** The view to start from and that `reset` returns to. */
  home: OrbitView;
  /**
   * Points that must fit in the view with a zoom of 1, seen from home's
   * side at any elevation. Turned towards a diagonal, a broad scene can
   * reach past the frame's edge (to about 1.6 of its half-size for the
   * tablets).
   */
  bounds: readonly (readonly [number, number, number])[];
  /** After every move: ask for a frame. */
  changed: () => void;
  /** A press and release without a drag, at its client position. */
  clicked?: (x: number, y: number) => void;
}

export interface Orbit {
  readonly view: Readonly<OrbitView>;
  /** The point looked at, re-centred for each view, on the ground (y = 0). */
  readonly target: Readonly<Vector3>;
  /** Moves the camera to a view at once. */
  set(view: Partial<OrbitView>): void;
  /** Back to the home view. */
  reset(): void;
  /**
   * Fits the scene again, after a resize or to new bounds, keeping the
   * reader's turn and zoom.
   */
  fit(bounds?: OrbitOptions["bounds"]): void;
  /**
   * The full window's way, or the page's: there one finger turns, two
   * zoom, the plain wheel zooms and nothing is picked.
   */
  setFull(full: boolean): void;
  /**
   * A key with the view focused: the arrows turn, + (or =) and − zoom, 0
   * resets. Whether it was one; a key with Ctrl, Alt or Meta never is.
   */
  key(event: KeyboardEvent): boolean;
  dispose(): void;
}

/**
 * A key's turn, round and up, a twelfth of a half turn a press: each
 * arrow does what a drag that way does.
 */
const KEY_TURNS: Record<string, readonly [number, number]> = {
  ArrowLeft: [Math.PI / 12, 0],
  ArrowRight: [-Math.PI / 12, 0],
  ArrowUp: [0, -Math.PI / 12],
  ArrowDown: [0, Math.PI / 12],
};

/** A movement under this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD = 4;

const ELEVATION = [(12 * Math.PI) / 180, (89.5 * Math.PI) / 180] as const;
const ZOOM = [0.25, 2.5] as const;
/** The unit vector from the point toward a view's camera. */
const towards = ({ azimuth, elevation }: OrbitView) =>
  new Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
const clamp = (value: number, [low, high]: readonly [number, number]) =>
  Math.min(high, Math.max(low, value));

/** Controls `camera` from pointer and wheel events on `element`. */
export function orbit(
  element: HTMLElement,
  camera: PerspectiveCamera,
  { home, bounds: initial, changed, clicked }: OrbitOptions,
): Orbit {
  const view: OrbitView = { ...home };
  let bounds = initial;
  // The least height for the camera: twice the scene's top, so that a
  // small scene in a wide box, zoomed in and looked at low, is still
  // seen from above its tops.
  let floor = 0;
  // The least zoom that floor allows in this view.
  let leastZoom = 0;
  const target = new Vector3();
  /** A view's axes: toward the camera, across the screen and up it. */
  const axes = (at: OrbitView) => {
    const back = towards(at);
    const right = new Vector3(0, 1, 0).cross(back).normalize();
    return { back, right, up: back.clone().cross(right) };
  };
  /** Each bound's distance along `axis` and toward the camera. */
  const along = (axis: Vector3, back: Vector3) =>
    bounds.map((point) => {
      const p = new Vector3(...point);
      return [p.dot(axis), p.dot(back)] as const;
    });
  /**
   * The nearest distance at which every bound lies inside the frustum,
   * centred, seen from home's side at `elevation`: so turning keeps the
   * scene's size, and tilting toward straight down backs off as far as
   * the depth it uncovers needs. Along one of the screen's axes, with
   * `tan` the tangent of half its angle, a point s across and z toward
   * the camera is seen from d back from a point t across if
   * ±(s − t) ≤ tan (d − z): with A the most of s + tan z over the bounds
   * and B of −s + tan z, the least d is (A + B) / (2 tan). The larger of
   * the two axes' is taken.
   */
  const fitting = (elevation: number) => {
    const { back, right, up } = axes({ ...home, elevation });
    const tanY = Math.tan((camera.fov * Math.PI) / 360);
    const least = (axis: Vector3, tan: number) => {
      const points = along(axis, back);
      const most = (sign: number) =>
        Math.max(...points.map(([s, z]) => sign * s + tan * z));
      return (most(1) + most(-1)) / 2 / tan;
    };
    return Math.max(least(right, tanY * camera.aspect), least(up, tanY));
  };
  /**
   * The camera for the view, the bounds centred in it from `fitting`'s
   * distance whichever way it faces, so that turning never swings them
   * out of the frame. Along each of the screen's axes the point looked
   * at, t across, is halved toward the one where the bounds' farthest
   * angles out on either side, (s − t) / (d − z) and its opposite, are
   * equal. It is then slid along the line of sight onto the ground
   * (y = 0), the distance shortened by as much, which leaves the picture
   * as it is but keeps the point turned about, and so a camera zoomed in
   * low, above the scene rather than under it.
   */
  const place = () => {
    const fitted = fitting(view.elevation);
    // A scene with no extent has nothing to fit or look at.
    if (!(fitted > 0)) return;
    const { back, right, up } = axes(view);
    // Every bound lies in front of the camera here (fitted − z > 0): for
    // a flat, roughly square scene `fitted` is at least its half-width
    // over tan 15°, nearly four half-widths, more than any corner's
    // distance from its middle.
    const centre = (axis: Vector3) => {
      const points = along(axis, back);
      const lean = (t: number, sign: number) =>
        Math.max(...points.map(([s, z]) => (sign * (s - t)) / (fitted - z)));
      let [low, high] = [-1, 1].map(
        (sign) => sign * Math.max(...points.map(([s]) => sign * s)),
      );
      for (let step = 0; step < 50; step += 1) {
        const t = (low + high) / 2;
        if (lean(t, 1) > lean(t, -1)) low = t;
        else high = t;
      }
      return (low + high) / 2;
    };
    target
      .copy(right)
      .multiplyScalar(centre(right))
      .addScaledVector(up, centre(up));
    const onto = -target.y / back.y;
    target.addScaledVector(back, onto);
    leastZoom = floor / back.y / (fitted - onto);
    const distance = (fitted - onto) * Math.max(view.zoom, leastZoom);
    camera.position.copy(back).multiplyScalar(distance).add(target);
    camera.lookAt(target);
    // Both follow the camera: nearer as it comes in, so that a close view
    // clips nothing, and past the scene, which lies within `fitted` of the
    // point looked at, by as much again.
    camera.near = distance / 20;
    camera.far = distance + 2 * fitted;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  const fit = (next = bounds) => {
    bounds = next;
    floor = 2 * Math.max(0, ...bounds.map(([, y]) => y));
    place();
  };
  const set = (next: Partial<OrbitView>) => {
    Object.assign(view, next);
    view.elevation = clamp(view.elevation, ELEVATION);
    view.zoom = clamp(view.zoom, ZOOM);
    place();
    changed();
  };
  // Zooming starts from the zoom shown, never under what the floor
  // allows, so that zooming in past it, or tilting down to it, leaves
  // nothing for zooming out to undo first.
  const shown = () => Math.max(view.zoom, leastZoom);
  const zoomTo = (zoom: number) => set({ zoom: Math.max(zoom, leastZoom) });

  // The mouse turns; a touch or a pen only taps, and a pen counts as a
  // touch, which the page may take for a scroll mid-turn. A click is the
  // browser's own, which it withholds from a tap that stops a scroll,
  // after a press that moved less than the threshold.
  let press: {
    id: number;
    x: number;
    y: number;
    from: OrbitView;
    turns: boolean;
  } | null = null;
  let dragging = false;
  let tapped = false;
  let full = false;
  // The full window's fingers, and a pinch's start.
  const fingers = new Map<number, [number, number]>();
  let pinch: { spread: number; zoom: number } | null = null;
  const spread = () => {
    const [[ax, ay], [bx, by]] = [...fingers.values()];
    return Math.hypot(ax - bx, ay - by) || 1;
  };
  const down = (event: PointerEvent) => {
    tapped = false;
    if (event.button !== 0) return;
    if (full && event.pointerType !== "mouse") {
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size === 2) {
        cancel();
        pinch = { spread: spread(), zoom: shown() };
        return;
      }
    }
    const turns = full || event.pointerType === "mouse";
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: { ...view },
      turns,
    };
    dragging = false;
    if (turns) element.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (fingers.has(event.pointerId))
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
    if (pinch && fingers.size === 2)
      return zoomTo((pinch.zoom * pinch.spread) / spread());
    // A touch or pen that does not turn is the page's, and its tap the
    // browser's to judge; a mouse released where the page never saw it
    // turns nothing more.
    if (!press?.turns || event.pointerId !== press.id) return;
    if (event.pointerType === "mouse" && event.buttons === 0) return cancel();
    const [dx, dy] = [event.clientX - press.x, event.clientY - press.y];
    if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    dragging = true;
    // For the box's style: no selection, a grabbing hand.
    element.dataset.turning = "";
    // The box's width turns the tablet half round, its height a quarter.
    const { width, height } = element.getBoundingClientRect();
    set({
      azimuth: press.from.azimuth - (dx / (width || 1)) * Math.PI,
      elevation: press.from.elevation + (dy / (height || 1)) * (Math.PI / 2),
    });
  };
  const up = (event: PointerEvent) => {
    lift(event);
    if (!press || event.pointerId !== press.id) return;
    // Measured again: a drag may reach here without a move between.
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    tapped = !press.turns || (!dragging && moved < DRAG_THRESHOLD);
    cancel();
  };
  const lift = (event: PointerEvent) => {
    fingers.delete(event.pointerId);
    // Two left of three: the pinch goes on from where they are.
    pinch =
      fingers.size < 2 ? null : pinch && { spread: spread(), zoom: shown() };
  };
  const click = (event: MouseEvent) => {
    if (tapped && !full) clicked?.(event.clientX, event.clientY);
    tapped = false;
  };
  function cancel() {
    press = null;
    delete element.dataset.turning;
  }
  // Not passive, so that a zoom can stop the page scrolling or zooming.
  const wheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !full) return;
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
    if (delta) zoomTo(shown() * Math.exp(clamp(delta, [-50, 50]) / 100));
  };
  // Safari's trackpad pinch; not a touch screen's, which zooms the page.
  let pinchFrom = 1;
  const pinching = () => window.matchMedia?.("(pointer: fine)").matches;
  const gesture = (event: Event) => {
    if (!pinching()) return;
    event.preventDefault();
    const { scale } = event as Event & { scale: number };
    if (event.type === "gesturestart") pinchFrom = shown();
    else zoomTo(pinchFrom / (scale || 1));
  };

  // One finger scrolls the page past the view, and two zoom the page.
  element.style.touchAction = "pan-y pinch-zoom";
  const listeners: [string, EventListener, AddEventListenerOptions?][] = [
    ["pointerdown", down as EventListener],
    ["pointermove", move as EventListener],
    ["pointerup", up as EventListener],
    [
      "pointercancel",
      ((event: PointerEvent) => {
        lift(event);
        cancel();
      }) as EventListener,
    ],
    ["click", click as EventListener],
    ["wheel", wheel as EventListener, { passive: false }],
    ["gesturestart", gesture],
    ["gesturechange", gesture],
  ];
  for (const [type, listener, options] of listeners)
    element.addEventListener(type, listener, options);
  fit();

  return {
    view,
    target,
    set,
    reset: () => set(home),
    fit: (next) => {
      fit(next);
      changed();
    },
    setFull(on) {
      full = on;
      fingers.clear();
      pinch = null;
      element.style.touchAction = on ? "none" : "pan-y pinch-zoom";
    },
    key({ key, ctrlKey, altKey, metaKey }) {
      if (ctrlKey || altKey || metaKey) return false;
      const turn = KEY_TURNS[key];
      if (turn)
        set({
          azimuth: view.azimuth + turn[0],
          elevation: view.elevation + turn[1],
        });
      else if (key === "+" || key === "=") zoomTo(shown() / 1.25);
      else if (key === "-" || key === "−") zoomTo(shown() * 1.25);
      else if (key === "0") set(home);
      else return false;
      return true;
    },
    dispose() {
      for (const [type, listener] of listeners)
        element.removeEventListener(type, listener);
    },
  };
}
