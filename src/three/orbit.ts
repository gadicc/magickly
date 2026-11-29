/**
 * Turning and zooming a camera about a scene, by the mouse (plan 101),
 * the scene kept in the middle of the view from every side (plan 102).
 * It is our own rather than three's `OrbitControls`, which sets
 * `touch-action: none` and would trap a phone's scroll. A drag turns the
 * camera about the scene, so a light fixed to the scene stays where it
 * is; Ctrl or ⌘ with the wheel, or a trackpad's pinch (Ctrl and the
 * wheel in Chromium and Firefox, `gesturechange` in Safari), zooms; the
 * plain wheel scrolls the page. There is no damping or inertia: each
 * event moves the camera once and asks for one frame. One finger or a
 * pen taps, as a click does, and otherwise is left to the page, which
 * scrolls past; two fingers turn and zoom, as on an embedded map (plan
 * 103), and `nudged` tells the view when the page took a gesture it
 * might have meant for the tablet. In the full window (`setFull`) one
 * finger turns too, the plain wheel zooms and nothing is picked. The
 * keys come through `key` from the focused view. Of the page it knows
 * only its element and the window's visual viewport.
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
  /**
   * Inline, the page took a gesture past the view: one finger's scroll
   * (`"touch"`) or the plain wheel (`"wheel"`), each event of it.
   */
  nudged?: (kind: "touch" | "wheel") => void;
  /** A two-finger gesture or a zoom by the wheel has begun. */
  settled?: () => void;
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
   * The full window's way, or the page's: there one finger turns as
   * well as two, the plain wheel zooms and nothing is picked.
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
/**
 * Two fingers turn once the motion they share is this many pixels from
 * where they came down, so that a pinch's drift does not.
 */
export const TWO_FINGER_DEAD_ZONE = 10;
/** One finger moved further than this scrolls; within it, it may tap. */
export const TOUCH_SLOP = 16;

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
  { home, bounds: initial, changed, clicked, nudged, settled }: OrbitOptions,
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

  // The mouse turns; one finger or a pen only taps inline, and a pen
  // counts as a touch, which the page may take for a scroll mid-turn. A
  // click is the browser's own, which it withholds from a tap that stops a
  // scroll, after a press that moved less than the threshold.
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
  // Two fingers are the page's while the reader has zoomed it, to pinch it
  // back out (plan 103, design 4); never in the full window. A little over
  // 1, so that a browser's rounding is not taken for a zoom.
  const leftToPage = () => !full && (window.visualViewport?.scale ?? 1) > 1.01;
  // The fingers down on the view, and two's gesture.
  const fingers = new Map<number, [number, number]>();
  const spread = () => {
    const [[ax, ay], [bx, by]] = [...fingers.values()];
    return Math.hypot(ax - bx, ay - by) || 1;
  };
  let two: {
    /** Each finger's place when the turn was last measured from. */
    starts: Map<number, [number, number]>;
    /** The view then, which the turn starts from. */
    from: OrbitView;
    /** The spread and zoom the pinch is measured from. */
    spread: number;
    zoom: number;
    /** Whether their shared motion has left the dead zone. */
    turning: boolean;
  } | null = null;
  // Measured again whenever the number of fingers changes, from the view
  // as it is, so that nothing jumps; a turn once begun goes on.
  const measure = () => {
    const turning = two?.turning ?? false;
    two = null;
    if (fingers.size < 2 || leftToPage()) return;
    two = {
      starts: new Map(fingers),
      from: { ...view },
      spread: spread(),
      zoom: shown(),
      turning,
    };
  };
  // Along one axis, how far two fingers moved together: the lesser of the
  // two moves if they went the same way, else nothing. So a drag of both
  // turns, a pinch, one-sided or even, never does, and a drag while
  // pinching turns by the part they share (plan 103, design 2's dead zone
  // "so that a pinch's drift does not turn it").
  const shared = (a: number, b: number) => {
    if (Math.sign(a) !== Math.sign(b)) return 0;
    return Math.sign(a) * Math.min(Math.abs(a), Math.abs(b));
  };
  // The box's width turns the tablet half round, its height a quarter.
  const turned = (from: OrbitView, dx: number, dy: number) => {
    const { width, height } = element.getBoundingClientRect();
    return {
      azimuth: from.azimuth - (dx / (width || 1)) * Math.PI,
      elevation: from.elevation + (dy / (height || 1)) * (Math.PI / 2),
    };
  };
  const down = (event: PointerEvent) => {
    tapped = false;
    if (event.button !== 0) return;
    if (event.pointerType === "touch") {
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size > 1 && !leftToPage()) {
        cancel();
        measure();
        settled?.();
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
    // Two fingers: their shared motion turns, past its dead zone, and
    // their spread zooms; a twist does nothing. Three wait for one to lift.
    if (two && fingers.has(event.pointerId)) {
      if (fingers.size > 2) return;
      const { starts } = two;
      const [[ax, ay], [bx, by]] = [...fingers].map(([id, [x, y]]) => {
        const [startX, startY] = starts.get(id) ?? [x, y];
        return [x - startX, y - startY];
      });
      let [dx, dy] = [shared(ax, bx), shared(ay, by)];
      // The turn starts from where the fingers are as it leaves the dead
      // zone, so the tablet does not jump by the zone's width.
      if (!two.turning && Math.hypot(dx, dy) >= TWO_FINGER_DEAD_ZONE) {
        two.turning = true;
        two.starts = new Map(fingers);
        two.from = { ...view };
        [dx, dy] = [0, 0];
      }
      const zoom = Math.max((two.zoom * two.spread) / spread(), leastZoom);
      if (two.turning) set({ ...turned(two.from, dx, dy), zoom });
      else set({ zoom });
      return;
    }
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
    set(turned(press.from, dx, dy));
  };
  const up = (event: PointerEvent) => {
    lift(event);
    if (!press || event.pointerId !== press.id) return;
    // Measured again: a drag may reach here without a move between.
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    tapped = !press.turns || (!dragging && moved < DRAG_THRESHOLD);
    cancel();
  };
  // Two left of three: the gesture goes on from where they are. The one
  // left of two neither turns nor taps: its press went with the second.
  const lift = (event: PointerEvent) => {
    if (fingers.delete(event.pointerId)) measure();
  };
  const click = (event: MouseEvent) => {
    if (tapped && !full) clicked?.(event.clientX, event.clientY);
    tapped = false;
  };
  function cancel() {
    press = null;
    delete element.dataset.turning;
  }

  // The touches of one sequence on the view, from the first down to the
  // last up: whether two were ever down, and where a lone one started.
  // Pointer events alone cannot stop the page: a browser that panned
  // would only cancel them.
  let touching = false;
  let several = false;
  let began: [number, number] | null = null;
  let scrolled = false;
  // Fingers on the view: a pen's touches take no part in two's gesture.
  const fingersOn = (list: TouchList) =>
    Array.from(list).filter(
      (touch) =>
        (touch as Touch & { touchType?: string }).touchType !== "stylus",
    );
  const touchstart = (event: TouchEvent) => {
    const touches = fingersOn(event.targetTouches);
    if (touches.length === 1) {
      several = false;
      scrolled = false;
      began = [touches[0].clientX, touches[0].clientY];
    } else if (touches.length > 1) several = true;
    touching = true;
  };
  // Not passive: once two touches are down, every move until the last
  // lifts is cancelled, so that neither the pair nor the finger left
  // after one lifts scrolls the page mid-gesture.
  const touchmove = (event: TouchEvent) => {
    const touches = fingersOn(event.targetTouches);
    if (leftToPage()) return;
    if (touches.length > 1) several = true;
    if (several) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    // One finger the page scrolls past the view: past a tap's slop, and
    // for every move after, which a scrolling browser goes on sending.
    // Not while another touch is down off the view, as in a page's pinch.
    const [touch] = touches;
    if (full || !began || !touch || fingersOn(event.touches).length > 1) return;
    const away = Math.hypot(touch.clientX - began[0], touch.clientY - began[1]);
    scrolled ||= away > TOUCH_SLOP;
    if (scrolled) nudged?.("touch");
  };
  // None left: the sequence is over, and a finger whose release was lost
  // cannot go on turning.
  const touchend = (event: TouchEvent) => {
    if (event.targetTouches.length) return;
    touching = several = false;
    began = null;
    fingers.clear();
    two = null;
  };
  // The browser took a lone finger inline for a scroll.
  const pointercancel = (event: PointerEvent) => {
    const scroll =
      !full && !several && event.pointerType === "touch" && !leftToPage();
    if (scroll && press?.id === event.pointerId) nudged?.("touch");
    lift(event);
    cancel();
  };
  // Not passive, so that a zoom can stop the page scrolling or zooming.
  // Ctrl or ⌘ on every platform, as an embedded map has it.
  const wheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey && !full) {
      // Not for a sideways scroll, which a vertical page does not take.
      if (event.deltaY) nudged?.("wheel");
      return;
    }
    event.preventDefault();
    settled?.();
    const delta = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
    if (delta) zoomTo(shown() * Math.exp(clamp(delta, [-50, 50]) / 100));
  };
  // Safari's trackpad pinch zooms. A touch screen's never does here, where
  // the pointer events zoom: while a touch is down on the view (its first
  // `touchstart` comes before any gesture event) it is cancelled, unless
  // the reader has zoomed the page and the pinch is the page's.
  let pinchFrom = 1;
  const pinching = () => window.matchMedia?.("(pointer: fine)").matches;
  const gesture = (event: Event) => {
    if (touching) {
      if (!leftToPage()) event.preventDefault();
      return;
    }
    if (!pinching()) return;
    event.preventDefault();
    const { scale } = event as Event & { scale: number };
    if (event.type === "gesturestart") {
      pinchFrom = shown();
      settled?.();
    } else zoomTo(pinchFrom / (scale || 1));
  };

  // One finger scrolls the page past the view; a pinch on it is ours, not
  // the page's, unless the page is zoomed. From the next gesture.
  const touchAction = () => {
    const page = leftToPage() ? "pan-x pan-y pinch-zoom" : "pan-y";
    element.style.touchAction = full ? "none" : page;
  };
  touchAction();
  window.visualViewport?.addEventListener("resize", touchAction);
  const passive = { passive: true };
  const listeners: [string, EventListener, AddEventListenerOptions?][] = [
    ["pointerdown", down as EventListener],
    ["pointermove", move as EventListener],
    ["pointerup", up as EventListener],
    ["pointercancel", pointercancel as EventListener],
    ["click", click as EventListener],
    ["touchstart", touchstart as EventListener, passive],
    ["touchmove", touchmove as EventListener, { passive: false }],
    ["touchend", touchend as EventListener, passive],
    ["touchcancel", touchend as EventListener, passive],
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
      two = null;
      touchAction();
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
      window.visualViewport?.removeEventListener("resize", touchAction);
    },
  };
}
