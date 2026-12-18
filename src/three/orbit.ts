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
 *
 * Zooming heads for a point on the ground (plan 105): the cursor's, the
 * pinch's or the fingers', so that what is under them stays there, while
 * the keys and the buttons' `step` zoom toward the middle. The point
 * looked at is kept through turns and tilts, within a region that grows
 * from plan 102's centre to the whole tablet as the reader comes closer,
 * and shrinks back to that centre as they draw back to the fitted zoom.
 *
 * The reader can also move across the tablet (plan 106): a mouse grabs
 * the ground with its right button, or with Shift or Ctrl (a Mac's
 * right-click) and the main one, and the keys move along the ground
 * (plan 109: W, A, S and D by where they sit, or the arrows). A move
 * opens the whole tablet to the point looked at, at any zoom; above the
 * fitted zoom the region then shrinks only as the reader zooms out, back
 * to the centre at the farthest zoom. A mouse's menu on the view is not
 * shown, so that its right button is free to grab.
 *
 * Held keys and buttons glide (plan 107): a tap steps on release, eased
 * over a tenth of a second where the host lets it (`smooth`), and held
 * longer, motion starts smoothly from rest (`hold`,
 * `tick`; the motion itself is `glide.ts`'s). Every hold is let go when
 * its key's release might be lost: the view's blur (`letGo`), the
 * window's, a hidden page, a modifier, a menu, the full window opening or
 * closing. A drag, a grab, two fingers or a pinch, which work the view
 * out from their own start, pause it.
 */
import { type PerspectiveCamera, Vector3 } from "three";
import {
  glide,
  type HeldMotion,
  HOLD,
  type Motion,
  moving,
  opposed,
  plus,
  settle,
  stepOf,
  still,
  toward,
} from "./glide";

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

/** A rectangle on the ground (y = 0): its least and most x, then z. */
export interface GroundArea {
  readonly x: readonly [number, number];
  readonly z: readonly [number, number];
}

export interface OrbitOptions {
  /** At eye level gestures and held keys stay the same. The room owns
   * the position, collision and lens instead of the board's fit. */
  walk?: {
    look(view: OrbitView, across: number, ahead: number): void;
    reset(): void;
  };
  /** The view to start from and that `reset` returns to. */
  home: OrbitView;
  /**
   * Points that must fit in the view with a zoom of 1, seen from home's
   * side at any elevation. Turned towards a diagonal, a broad scene can
   * reach past the frame's edge (to about 1.6 of its half-size for the
   * tablets).
   */
  bounds: readonly (readonly [number, number, number])[];
  /**
   * Where the point looked at may go as the reader zooms in: for a
   * tablet, the rectangle through its outermost squares' centres, so
   * that a corner pyramid can be brought to the middle. Without it, the
   * bounds' own rectangle.
   */
  area?: GroundArea;
  /**
   * The width of the scene's smallest part, a tablet's square: the least
   * zoom brings it to 80% of the view's shorter side, seen from home,
   * unless a zoom of 0.25 already comes as close. Without it the least
   * zoom is 0.25.
   */
  detail?: number;
  /** Permit orbiting a raised subject and moving below the scene tops. */
  inspect?: { floor: number };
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
  /**
   * Ask for frames, each calling `tick` before it is drawn, until `tick`
   * says to stop (plan 107). Without it nothing glides, and every step
   * lands at once.
   */
  animate?: () => void;
  /**
   * Whether a step may ease over about a tenth of a second rather than
   * land at once: not where the reader asks for less motion. Read at each
   * press; without it, at once.
   */
  smooth?: () => boolean;
}

export interface Orbit {
  readonly view: Readonly<OrbitView>;
  /**
   * The point looked at, on the ground (y = 0): where the reader's zooming
   * or moving took it, kept through turns and tilts, within its region;
   * plan 102's centre for the view where the region is that alone, as at
   * home, after Reset, and after zooming out to the fitted zoom from
   * closer or to the farthest after a move.
   */
  readonly target: Readonly<Vector3>;
  /** Frame a subject with this vertical span in world units. */
  focus(point: Vector3, span: number): void;
  /**
   * Moves the camera to a view at once. A zoom goes through the same path
   * as the keys', toward the middle of the view, so it moves the region's
   * share as a zoom by the reader would, and is held at the floor's zoom
   * where the floor binds (a zoom of 0 at a low tilt is the floor's).
   */
  set(view: Partial<OrbitView>): void;
  /** Back to the home view, looking at its centre. */
  reset(): void;
  /**
   * Fits the scene again, after a resize or to new bounds and area (the
   * bounds' own without it), keeping the reader's turn, the region's
   * share, and the zoom and the point looked at as far as the new scene
   * allows.
   */
  fit(bounds?: OrbitOptions["bounds"], area?: GroundArea): void;
  /**
   * One step, a key's or a button's: a twelfth of a half turn round or
   * up, or a zoom by 1.25 toward the middle. At a limit, nothing.
   */
  step(kind: HeldMotion): void;
  /**
   * A key or a button held down (`on`) or let go, by `source`, one of each
   * at a time (plan 107, design 2). Held past `HOLD.delay` it glides on at
   * its rate; with others, no faster than one, and opposites cancel. Let
   * go, it eases out. Whether that source's hold had begun to glide, so
   * that a button can swallow the click its release brings.
   */
  hold(source: string, motion: HeldMotion, on: boolean): boolean;
  /**
   * Lets go of every hold, or only the keys' (the view's blur): what was
   * gliding eases out, and a key still down glides again from its next
   * repeat.
   */
  letGo(only?: "keys"): void;
  /**
   * One frame, `dt` seconds after the last: held motion and steps still
   * easing move the view. Whether to go on asking for frames.
   */
  tick(dt: number): boolean;
  /**
   * The full window's way, or the page's: there one finger turns as
   * well as two, the plain wheel zooms and nothing is picked.
   */
  setFull(full: boolean): void;
  /**
   * A key with the view focused (plan 109): W, A, S and D or the arrows
   * move across the ground, Q and E turn, R and F or Page Up and Page
   * Down tilt, + (or =) and − zoom, 0 resets; Shift changes nothing.
   * Whether it was one; a key with Ctrl, Alt or Meta, which is the
   * browser's, or one composing text never is.
   */
  key(event: KeyboardEvent): boolean;
  dispose(): void;
}

/**
 * A step: "left" turns the tablet as a drag to the left does (the camera
 * goes round to its right), "up" as a drag up (the camera lowers), "in"
 * and "out" zoom.
 */
export type OrbitStep = "left" | "right" | "up" | "down" | "in" | "out";

/**
 * The keys by where they sit (`code`), as a strategy game's over a board
 * (plan 109): W, A, S and D or the arrows move the viewer along the
 * ground, Q and E turn it, R and F (or Page Up and Page Down) tilt it.
 * The letters keep their places on any layout (Z, Q, S and D for the
 * moves on AZERTY). Q turns the viewer left, so what lies ahead swings
 * right and the tablet turns clockwise seen from above: the "left" step.
 * R raises the view toward looking straight down: the "down" step.
 * The keys' drawing is held to it by its test (plan 110).
 */
export const PLACES: Record<string, HeldMotion> = {
  KeyW: "forward",
  KeyA: "leftward",
  KeyS: "back",
  KeyD: "rightward",
  ArrowUp: "forward",
  ArrowLeft: "leftward",
  ArrowDown: "back",
  ArrowRight: "rightward",
  KeyQ: "left",
  KeyE: "right",
  KeyR: "down",
  PageUp: "down",
  KeyF: "up",
  PageDown: "up",
};
/**
 * The navigation keys, read by name too: the number pad with Num Lock off
 * sends them from its own keys (↑ from Numpad8, Page Up from Numpad9).
 */
const NAVIGATION = /^(Arrow(Up|Left|Down|Right)|Page(Up|Down))$/;
/** Zoom by the character typed, wherever the layout puts it. */
export const ZOOMS: Record<string, HeldMotion> = {
  "+": "in",
  "=": "in",
  "-": "out",
  "−": "out",
};
/**
 * The keys that are not keys of their own but change others: going down,
 * every hold is let go, since its key's release may go to the browser.
 */
const MODIFIERS = new Set(["Control", "Meta", "Alt", "AltGraph", "OS"]);
/**
 * After a right-drag, the next of these on the page ends the wait for
 * the menu its release may open: the menu itself, or a press or a key,
 * which shows that it is not coming.
 */
const AFTER_RIGHT_DRAG = ["contextmenu", "pointerdown", "keydown"] as const;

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
/** The closest zoom, unless the scene's detail asks for closer, and the furthest. */
const ZOOM = [0.25, 2.5] as const;
/**
 * How far toward the frame's edges the fit lets the bounds reach, as a
 * share of the half-frame on both axes: a margin of 3.5% of the frame on
 * each side (plan 105), so the plinth never touches the box's edge.
 */
export const FIT_REACH = 0.93;
/** The share of the view's shorter side one `detail` spans at the least zoom. */
const DETAIL_SPAN = 0.8;
/** The unit vector from the point toward a view's camera. */
const towards = ({ azimuth, elevation }: OrbitView) =>
  new Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
const clamp = (value: number, [low, high]: readonly [number, number]) =>
  Math.min(high, Math.max(low, value));
/** The rectangle the bounds cover on the ground. */
const spanOf = (bounds: OrbitOptions["bounds"]): GroundArea => {
  const span = (at: 0 | 2) => {
    const values = bounds.map((point) => point[at]);
    return values.length
      ? ([Math.min(...values), Math.max(...values)] as const)
      : ([0, 0] as const);
  };
  return { x: span(0), z: span(2) };
};

/** Controls `camera` from pointer and wheel events on `element`. */
export function orbit(
  element: HTMLElement,
  camera: PerspectiveCamera,
  {
    home,
    walk,
    bounds: initial,
    area: initialArea,
    detail,
    inspect,
    changed,
    clicked,
    nudged,
    settled,
    animate,
    smooth,
  }: OrbitOptions,
): Orbit {
  const slope = () => Math.tan((camera.fov * Math.PI) / 360);
  const view: OrbitView = { ...home };
  let bounds = initial;
  let area = initialArea ?? spanOf(initial);
  // The least height for the camera: twice the scene's top, so that a
  // small scene in a wide box, zoomed in and looked at low, is still
  // seen from above its tops.
  let floor = 0;
  // The least zoom that floor allows in this view.
  let floorZoom = 0;
  // The least zoom the reader may ask for, from the scene's detail.
  let least: number = ZOOM[0];
  // How far the point looked at may stray from plan 102's centre toward
  // the area's edges, from 0 to 1: changed by zooming (`rescale`), made 1
  // by a move across the ground (plan 106), 0 by Reset, and raised by a
  // turn or a tilt only as far as keeps the point where it is (`hold`).
  let share = 0;
  // Whether a move opened the region (plan 106), until the share is 0
  // again: only a moved point is held through turns and resizes; one
  // brought there by zooming alone follows plan 105's region as before.
  let moved = false;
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
   * the two axes' is taken. Each `tan` is shrunk by `FIT_REACH`, so the
   * bounds come no nearer the frame's edges than its margin (plan 105).
   */
  const fitting = (elevation: number) => {
    const { back, right, up } = axes({ ...home, elevation });
    const tanY = slope() * FIT_REACH;
    const distanceFor = (axis: Vector3, tan: number) => {
      const points = along(axis, back);
      const most = (sign: number) =>
        Math.max(...points.map(([s, z]) => sign * s + tan * z));
      return (most(1) + most(-1)) / 2 / tan;
    };
    return Math.max(
      distanceFor(right, tanY * camera.aspect),
      distanceFor(up, tanY),
    );
  };
  /**
   * Plan 102's framing for a view's direction: the point on the ground
   * the bounds are centred about (T0), and the distance from it that fits
   * them, a zoom of 1. From `fitting`'s distance, along each of the
   * screen's axes the point looked at, t across, is halved toward the one
   * where the bounds' farthest angles out on either side, (s − t) / (d − z)
   * and its opposite, are equal; so whichever way the camera faces the
   * bounds are centred and turning never swings them out of the frame.
   * The point is then slid along the line of sight onto the ground, the
   * distance shortened by as much, which leaves the picture as it is but
   * keeps the point turned about, and so a camera zoomed in low, above
   * the scene rather than under it.
   */
  const framing = (at: OrbitView) => {
    const fitted = fitting(at.elevation);
    // A scene with no extent has nothing to fit or look at.
    if (!(fitted > 0)) return null;
    const { back, right, up } = axes(at);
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
    const centred = right
      .clone()
      .multiplyScalar(centre(right))
      .addScaledVector(up, centre(up));
    const onto = -centred.y / back.y;
    centred.addScaledVector(back, onto);
    return { centred, distance: fitted - onto, back, fitted };
  };
  /**
   * Keeps the point looked at within its region (plan 105, design 5):
   * T0 + s·(F − T0), T0 plan 102's centre for this direction, F the area
   * and s the `share`, at any zoom (plan 106). At s = 0 the region is T0
   * alone, so zooming back out to where the share is 0 always ends at the
   * centred framing; at s = 1, the least zoom's and a move's, it is all of
   * F, whatever the direction, so a corner pyramid can be brought to the
   * middle and a turn then never moves it. Each region holds those of
   * every smaller s, which is what lets a zoom in toward a point of F
   * never need moving by it (`rescale`). That holds only while T0 lies in
   * F, so F is grown to take T0 in where it does not: the Union, seen from
   * some sides in its own box, is centred over its outer rows, past their
   * squares' centres.
   */
  const confine = (centred: Vector3) => {
    for (const axis of ["x", "z"] as const) {
      const middle = centred[axis];
      const [low, high] = area[axis];
      const toward = (edge: number) => middle + share * (edge - middle);
      target[axis] = clamp(target[axis], [
        toward(Math.min(low, middle)),
        toward(Math.max(high, middle)),
      ]);
    }
    if (!inspect || !share) target.y = 0;
  };
  /**
   * After a turn or a tilt, the share is raised as far as the new region
   * needs to hold the point looked at (plan 106's review, M1). T0 moves
   * with the direction, and with it a region of a share under 1, which
   * would otherwise drag the point: a move then a step out and a 45° turn
   * had moved it 1.5 squares. Along each axis the point lies a way `off`
   * T0 toward one side, whose edge lies `reach` from T0 at a share of 1;
   * the least share that holds it there is off / reach, and the larger of
   * the two axes' is taken, never over 1. Zooming out still shrinks it to
   * 0 at the fitted or the farthest zoom, so invariant 1 holds.
   *
   * Only for a moved point (`moved`), and the same after a resize, whose
   * new box moves T0 too. A point brought there by zooming alone keeps
   * plan 105's way, following its region round as the reader turns
   * (chosen after plan 106's second review, for Gadi to confirm): holding
   * it as well had left the next small step out to carry it the whole way
   * back, 2.1 squares at once. At a share of 0 (home, after Reset, or zoomed
   * all the way out) the point is T0, and turning keeps plan 102's
   * centred framing.
   */
  const hold = (centred: Vector3) => {
    if (!moved) return;
    for (const axis of ["x", "z"] as const) {
      const middle = centred[axis];
      const [low, high] = area[axis];
      const off = target[axis] - middle;
      const reach =
        off < 0
          ? Math.min(low, middle) - middle
          : Math.max(high, middle) - middle;
      if (off !== 0)
        share = Math.max(share, reach ? Math.min(1, off / reach) : 1);
    }
  };
  /**
   * The share after a zoom from the zoom shown `from` to the zoom shown
   * `to`, wherever the floor holds the camera; the two never lie either
   * side of 1 (`zoomAt` splits a step there).
   *
   * Below the fitted zoom, plan 105's rules. Zooming in by k (to = k·from)
   * toward a point P of F takes the point looked at to P + k·(target − P),
   * within the region of k·s + 1 − k, so the share becomes at least that
   * and the point is never moved by the region; and at least
   * (1 − to) / (1 − least), so that it reaches 1 at the least zoom.
   * Zooming out shrinks it in proportion to the way left to 1, where it is
   * 0: a small step out moves the point a little, wherever the zoom asked
   * for lies, and a step back in at the same point restores it.
   *
   * At or above it, where only a move opens the region (plan 106, design
   * 3): zooming in keeps the share, and zooming out shrinks it in
   * proportion to the way left to the farthest zoom, where it is 0, so
   * that the view eases back to the centre as the reader draws back
   * rather than snapping there at the first step.
   */
  const rescale = (from: number, to: number) => {
    if (to < from) {
      if (to >= 1) return;
      const k = to / from;
      share = Math.max(k * share + 1 - k, byLeast(to));
    } else if (from < 1) share *= (1 - to) / (1 - from);
    else share *= (ZOOM[1] - to) / (ZOOM[1] - from);
    // Zoomed all the way out, the move is over.
    if (share === 0) moved = false;
  };
  /** The share a zoom reached from 1 gives, 1 at the least zoom. */
  const byLeast = (zoom: number) => clamp((1 - zoom) / (1 - least), [0, 1]);
  /** The camera for the view, looking at the point within its region. */
  const place = (holding = false) => {
    const framed = framing(view);
    if (!framed) return;
    const { centred, distance: fits, back, fitted } = framed;
    floorZoom = target.y > 0 ? 0 : floor / back.y / fits;
    if (holding) hold(centred);
    confine(centred);
    const distance = fits * shown();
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
  /**
   * The least zoom (plan 105, design 4): the smaller of 0.25 and the zoom
   * at which one `detail`, across, spans `DETAIL_SPAN` of the view's
   * shorter side at home. From d away a width w across the line of sight
   * spans w / (2 d tan) of a side whose half-angle has tangent tan.
   */
  const leastZoom = () => {
    const framed = framing(home);
    if (!detail || !framed) return ZOOM[0];
    const tan = slope() * Math.min(1, camera.aspect);
    const close = detail / (2 * DETAIL_SPAN * tan);
    return Math.min(ZOOM[0], close / framed.distance);
  };
  /**
   * Fits a new tablet, or the same one in a box of another shape (design
   * 7). For the same scene the reader's framing is kept: the zoom is
   * mapped from the old range to the new one, the least zoom to the least
   * and 1 to 1 (evenly in its logarithm), and the share stays, so a pyramid
   * brought to the middle stays there through the full window and back.
   * A new scene keeps the share too (plan 106, design 4) and takes the
   * zoom into its range and the point onto its region (`place`), which
   * may not reach as far: the same tablet in another script, version or
   * mirroring, whose area is the same, keeps the point exactly.
   */
  const fit = (next?: OrbitOptions["bounds"], nextArea?: GroundArea) => {
    if (walk) return walk.look(view, 0, 0);
    const before = least;
    if (next) {
      bounds = next;
      area = nextArea ?? spanOf(next);
    }
    floor = inspect?.floor ?? 2 * Math.max(0, ...bounds.map(([, y]) => y));
    least = leastZoom();
    if (!next && view.zoom < 1)
      view.zoom = least ** (Math.log(view.zoom) / Math.log(before));
    view.zoom = clamp(view.zoom, [least, ZOOM[1]]);
    // A new box for the same scene moves T0 as a turn does.
    update({}, !next);
  };
  /**
   * Moves the camera to a view, without asking for a frame; holding a
   * moved point where the direction changes or the box was `resized`.
   */
  const update = (next: Partial<OrbitView>, resized = false) => {
    const { azimuth, elevation } = view;
    Object.assign(view, next);
    if (walk) {
      view.elevation = clamp(view.elevation, [-1.45, 1.45]);
      return walk.look(view, 0, 0);
    }
    view.elevation = clamp(view.elevation, ELEVATION);
    view.zoom = clamp(view.zoom, [least, ZOOM[1]]);
    place(resized || view.azimuth !== azimuth || view.elevation !== elevation);
  };
  /** A view at once; a new zoom as a zoom toward the middle. */
  const set = ({ zoom, ...turn }: Partial<OrbitView>) => {
    update(turn);
    if (zoom !== undefined) zoomAt(zoom, null);
    changed();
  };
  const reset = () => {
    // Nothing eases on past home (plan 107, design 4).
    letGo();
    speed = still();
    left = still();
    if (walk) {
      walk.reset();
      return set(home);
    }
    // Its centre whatever home's zoom: plan 102's framing.
    const framed = framing(home);
    if (framed) target.copy(framed.centred);
    share = 0;
    moved = false;
    set(home);
  };
  // Zooming starts from the zoom shown, never under what the floor
  // allows, so that zooming in past it, or tilting down to it, leaves
  // nothing for zooming out to undo first.
  const shown = () => Math.max(view.zoom, floorZoom);
  /**
   * Zooms to `wanted`, within the limits and over the floor, toward the
   * ground under a client point (plan 105, design 6), or with none toward
   * the middle, which leaves the point looked at where it is. The point
   * looked at moves to P + k·(target − P), P that ground point and k the
   * zoom after over the zoom before: the camera, at target + back·distance,
   * then moves to P + k·(camera − P), along its line to P, without
   * turning, so every point on the line of sight through P stays where it
   * is on screen. A zoom across 1 is taken as two, the part below 1 from
   * T0, so that it comes in toward P as a zoom from 1 does.
   */
  const zoomAt = (wanted: number, at: readonly [number, number] | null) => {
    if (walk) return update({ zoom: clamp(wanted, [0.45, 1.4]) });
    let to = Math.max(clamp(wanted, [least, ZOOM[1]]), floorZoom);
    // A zoom eased or held in small parts lands on 1 to within rounding;
    // there it is 1, so that the share is 0 as a step's would leave it.
    if (Math.abs(to - 1) < 1e-9) to = 1;
    // Held at the floor already, or at a limit: nothing to do, and the
    // zoom asked for is left as it is.
    if (Math.abs(to / shown() - 1) < 1e-12) return;
    const crosses = (shown() - 1) * (to - 1) < 0;
    for (const zoom of crosses ? [1, to] : [to]) {
      // `shown()` is read again for each part, so the second's ratio is
      // from 1, and so is the ground under the point, from where the
      // first part left the camera.
      const from = shown();
      const toward = at && under(...at);
      if (toward) target.lerp(toward, 1 - zoom / from);
      if (inspect && from < 1 && zoom > from)
        target.y *= (1 - zoom) / (1 - from);
      view.zoom = zoom;
      rescale(from, zoom);
      place();
    }
  };
  /**
   * The ground point under a client point; none above the horizon, as a
   * view tilted under about 15° shows, where the ray through it does not
   * come down.
   *
   * To zoom toward (plan 105, design 6), it is taken onto the area: its
   * nearest point where the pointer is past the tablet or in front of its
   * plinth. To grab (`grabbing`, plan 106), it is the ground itself, so
   * that a press on an edge square's outer half or on the plinth holds
   * where it was pressed; and no further along the ray than the far
   * distance (a sphere about the camera, within the far plane's reach),
   * past which nothing is drawn, so that a drag up toward the horizon
   * moves the view a long way, not an endless one.
   */
  const under = (x: number, y: number, grabbing = false) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const ray = new Vector3(
      ((x - left) / width) * 2 - 1,
      ((top - y) / height) * 2 + 1,
      0.5,
    )
      .unproject(camera)
      .sub(camera.position);
    // Level or rising, or from a box with no size, it meets no ground.
    if (!(ray.y < 0)) return null;
    // How far along the ray the ground is.
    let along = (target.y - camera.position.y) / ray.y;
    if (grabbing) along = Math.min(along, camera.far / ray.length());
    const point = camera.position.clone().addScaledVector(ray, along);
    // On the ground, where the far distance held it short of there.
    point.y = target.y;
    if (!grabbing) {
      point.x = clamp(point.x, area.x);
      point.z = clamp(point.z, area.z);
    }
    return point;
  };
  /**
   * A move across the ground, by the mouse's grab or a key (plan 106):
   * the point looked at moves by `by`, and the region opens to the whole
   * tablet (a share of 1), so that the point may go anywhere on it from
   * any side, at any zoom. It is kept on the tablet's area itself, F, axis
   * by axis, so that a move past an edge slides along it; not on F grown
   * to take in T0 (`confine`), since T0 moves as the reader turns, and a
   * point in the strip between F and one direction's T0 would be pulled
   * by a turn. From a view whose T0 lies outside F (the Union, from some
   * sides, by up to 0.35 of a square) a move so shifts the point once onto
   * F, the lesser evil. The camera's distance and direction depend only
   * on the view, never on the point looked at, so the camera moves with
   * the point, rigidly, and the ground under every pixel by as much.
   */
  const slide = (by: Vector3) => {
    share = 1;
    moved = true;
    target.add(by);
    target.x = clamp(target.x, area.x);
    target.z = clamp(target.z, area.z);
    place();
  };
  /**
   * The grab (plan 106, design 1): the point looked at moves by the ground
   * held, under the press, less the ground under the cursor now, which
   * brings the held point back under the cursor exactly (`slide`). Worked
   * out through the camera as the last move left it, so that each move
   * makes up any part of the last that an edge held back. Where the
   * cursor is above the horizon there is no ground to hold, and the view
   * stays as it is.
   */
  const grab = (held: Vector3, x: number, y: number) => {
    const now = under(x, y, true);
    if (now) slide(held.clone().sub(now));
  };
  /**
   * A move along the ground (plan 106, design 2): `ahead` the way the
   * reader faces, from the azimuth alone, and `across` to the screen's
   * right, in `widths` of the view where the point looked at is, in the
   * middle of the view. Ahead is away from the camera: −(sin a, 0, cos a),
   * the opposite of `towards` on the ground; across is (cos a, 0, −sin a),
   * `axes`' right. Seen low, a move ahead looks shorter than one across,
   * foreshortened; that is accepted.
   */
  const ground = (across: number, ahead: number, widths: number) => {
    const distance = camera.position.distanceTo(target);
    const [sin, cos] = [Math.sin(view.azimuth), Math.cos(view.azimuth)];
    return new Vector3(
      across * cos - ahead * sin,
      0,
      -across * sin - ahead * cos,
    ).multiplyScalar(widths * 2 * distance * slope() * camera.aspect);
  };
  /**
   * The view moved by a motion (`glide.ts`'s units), without asking for a
   * frame: a turn and a tilt, about the point looked at, then a zoom
   * toward the middle, then a move along the ground.
   */
  const apply = ({ across, ahead, turn, tilt, zoom }: Motion) => {
    if (turn || tilt)
      update({
        azimuth: view.azimuth + turn,
        elevation: view.elevation + tilt,
      });
    if (zoom) zoomAt(shown() * Math.exp(-zoom), null);
    if (across || ahead) {
      if (walk) walk.look(view, across, ahead);
      else slide(ground(across, ahead, 1));
    }
  };
  /**
   * A press's step (a key's or a button's, `glide.ts`'s `STEP`): eased
   * where the host lets it (`smooth`), the steps still to land kept in
   * `left`, which `tick` lands; otherwise at once, as plans 101, 105 and
   * 106 have it.
   */
  const step = (motion: HeldMotion) => {
    if (animate && smooth?.()) {
      const next = stepOf(motion);
      // A press the other way first lands what is left of the last, so
      // that two quick taps at a limit are not one cancelling the other.
      if (opposed(left, next)) {
        apply(left);
        left = still();
      }
      left = plus(left, next);
      stepAge = 0;
      return animate();
    }
    apply(stepOf(motion));
    changed();
  };

  // Held keys and buttons (plan 107): each hold by its source, a key's
  // `code` or a button's name, with what it means, fixed when it began;
  // time until glide in seconds, keyboard timestamp in ms for checking
  // short taps even if rendering stalls, and cancellation on blur.
  const holdFor = (motion: HeldMotion, wait: number, down?: number) => ({
    motion,
    wait,
    down,
    stopped: false,
    glided: !wait,
  });
  const holds = new Map<string, ReturnType<typeof holdFor>>();
  // The glide's speed on each axis, and the steps still to land, the last
  // pressed `stepAge` seconds ago.
  let speed = still();
  let left = still();
  let stepAge = 0;
  // Safari's pinch, between its start and end.
  let gesturing = false;
  /**
   * Whether a gesture that works the view out from its own start is under
   * way, which held motion would fight: a mouse's drag or grab (from its
   * press), a finger's turn in the full window, two fingers, a pinch.
   */
  const busy = () => Boolean(press?.turns) || two !== null || gesturing;
  const held = (source: string, pending: ReturnType<typeof holdFor>) => {
    holds.set(source, pending);
    listenForRelease();
    animate?.();
  };
  const release = (source: string) => {
    const was = holds.get(source);
    holds.delete(source);
    listenForRelease();
    return was?.glided ?? false;
  };
  const letGo = (only?: "keys") => {
    for (const each of holds.values())
      if (!only || each.down !== undefined) each.stopped = true;
    listenForRelease();
    if (moving(speed)) animate?.();
  };
  const tick = (dt: number) => {
    const going = [...holds.values()].filter((each) => !each.stopped);
    // Paused, the keys still held, resuming from rest (plan 107, design 5).
    const paused = busy();
    if (paused) speed = still();
    // The frame is glided in parts: a hold joins at the moment within it
    // that it reaches the delay, not at its start, so that how far a held
    // key goes does not depend on the frames (the review's M1).
    let by = still();
    let at = 0;
    const glideFor = (seconds: number) => {
      if (paused) return;
      const wanted = toward(
        going.filter((each) => each.glided).map((each) => each.motion),
      );
      const next = glide(speed, wanted, seconds);
      speed = next.speed;
      by = plus(by, next.by);
    };
    const joining = going
      .filter((each) => !each.glided && each.wait <= dt)
      .sort((a, b) => a.wait - b.wait);
    for (const each of joining) {
      const when = each.wait;
      glideFor(when - at);
      at = when;
      each.glided = true;
    }
    glideFor(dt - at);
    for (const each of going) each.wait -= dt;
    if (paused) return going.length > 0 || moving(left);
    const stepped = settle(left, stepAge, dt);
    left = stepped.left;
    stepAge += dt;
    apply(plus(by, stepped.by));
    return going.length > 0 || moving(speed) || moving(left);
  };

  // Where the mouse is, to a fraction of a pixel, as its pointer events
  // tell. A wheel's position, and Safari's gesture's, is in whole pixels
  // (Chromium truncates it), and a zoom toward it keeps that point, so a
  // deep zoom would magnify the fraction into a drift of the point under
  // the cursor, a pixel for every 1× (plan 105). The pointer's own place
  // is taken while it lies within a pixel of the event's.
  let mouseAt: [number, number] | null = null;
  const cursor = (x: number, y: number): [number, number] =>
    mouseAt && Math.abs(mouseAt[0] - x) < 1 && Math.abs(mouseAt[1] - y) < 1
      ? mouseAt
      : [x, y];
  // The mouse turns, or grabs the ground; one finger or a pen only taps
  // inline, and a pen counts as a touch, which the page may take for a
  // scroll mid-turn. A click is the browser's own, which it withholds from
  // a tap that stops a scroll, after a press that moved less than the
  // threshold.
  let press: {
    id: number;
    x: number;
    y: number;
    button: number;
    from: OrbitView;
    turns: boolean;
    /** The ground under a grab's press, which the drag keeps under it. */
    held: Vector3 | null;
  } | null = null;
  // What the last press on the view was, for a menu that does not say.
  let pressedBy = "";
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
  // Where the fingers are between them, to zoom toward.
  const midpoint = () => {
    const [[ax, ay], [bx, by]] = [...fingers.values()];
    return [(ax + bx) / 2, (ay + by) / 2] as const;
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
    // A new gesture: a pinch whose end was lost is over.
    gesturing = false;
    pressedBy = event.pointerType;
    const mouse = event.pointerType === "mouse";
    // A mouse grabs the ground with its right button, or with Shift or
    // Ctrl (a Mac's right-click) and the main one, decided at the press
    // (plan 106). A pen's barrel button stays as it was, its own.
    const grabs =
      !walk &&
      mouse &&
      (event.button === 2 ||
        (event.button === 0 && (event.shiftKey || event.ctrlKey)));
    if (event.button !== 0 && !grabs) return;
    if (event.pointerType === "touch") {
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size > 1 && !leftToPage()) {
        cancel();
        measure();
        settled?.();
        return;
      }
    }
    const held = grabs ? under(event.clientX, event.clientY, true) : null;
    // A grab pressed above the horizon has nothing to hold: it neither
    // moves nor turns.
    if (grabs && !held) return cancel();
    const turns = full || mouse;
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      button: event.button,
      from: { ...view },
      turns,
      held,
    };
    dragging = false;
    if (turns) element.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (event.pointerType === "mouse") mouseAt = [event.clientX, event.clientY];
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
      // Stepped each move: the turn first, about the point looked at,
      // then the zoom toward where the fingers are now (plan 105).
      if (two.turning) update(turned(two.from, dx, dy));
      zoomAt((two.zoom * two.spread) / spread(), midpoint());
      changed();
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
    if (press.held) {
      grab(press.held, event.clientX, event.clientY);
      changed();
    } else set(turned(press.from, dx, dy));
  };
  const up = (event: PointerEvent) => {
    lift(event);
    if (!press || event.pointerId !== press.id) return;
    // Measured again: a drag may reach here without a move between.
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    // A grab chooses nothing, moved or not.
    tapped =
      !press.turns || (!press.held && !dragging && moved < DRAG_THRESHOLD);
    if (press.button === 2 && dragging) awaitMenu(true);
    cancel();
  };
  // Two left of three: the gesture goes on from where they are. The one
  // left of two neither turns nor taps: its press went with the second.
  const lift = (event: PointerEvent) => {
    if (fingers.delete(event.pointerId)) measure();
  };
  const click = (event: MouseEvent) => {
    if (tapped && (!full || walk || inspect))
      clicked?.(event.clientX, event.clientY);
    tapped = false;
  };
  function cancel() {
    press = null;
    delete element.dataset.turning;
  }

  // A mouse's menu on the view is not shown, so that its right button can
  // grab (plan 106, design 7): Chromium says which pointer opened it, and
  // elsewhere the last press on the view tells. The keyboard's (the menu
  // key, Shift+F10) comes to the focused box, not its canvas, and a long
  // press's on a touch screen is left to the browser.
  const contextmenu = (event: MouseEvent) => {
    const by = (event as Partial<PointerEvent>).pointerType || pressedBy;
    if (by === "mouse") event.preventDefault();
  };
  // After a right-drag that moved, the next menu on the page is not shown,
  // once: Windows opens it on the release, which may land off the view.
  // Until the next press or key, which shows that it is not coming.
  const afterRightDrag = (event: Event) => {
    if (event.type === "contextmenu") event.preventDefault();
    awaitMenu(false);
  };
  // Whether the page is being listened to for it: only then is there
  // anything to remove (and a document to remove it from).
  let awaiting = false;
  const awaitMenu = (on: boolean) => {
    if (on === awaiting) return;
    awaiting = on;
    for (const type of AFTER_RIGHT_DRAG)
      if (on) document.addEventListener(type, afterRightDrag, true);
      else document.removeEventListener(type, afterRightDrag, true);
  };

  // While anything is held, its release is heard anywhere on the page, and
  // whatever might lose it lets every hold go (plan 107, design 4): a key
  // let go after the focus left the view comes to the document, or to
  // nothing at all once the window or the page is left, a modifier takes
  // the next keys for the browser, and a menu shown takes the keyboard.
  const keyup = (event: KeyboardEvent) => {
    const source = event.code || event.key;
    const pending = holds.get(source);
    if (pending?.down === undefined || release(source) || pending.stopped)
      return;
    if (event.timeStamp - pending.down < HOLD.keyDelay * 1000)
      step(pending.motion);
  };
  const keydown = (event: KeyboardEvent) => {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      MODIFIERS.has(event.key) ||
      event.getModifierState?.("AltGraph")
    )
      letGo();
  };
  const blurred = () => letGo();
  const hidden = () => document.hidden && letGo();
  // A menu that will show: one the page or the view keeps off (a mouse's
  // on the canvas, a touch's on the step buttons) changes nothing.
  const menu = (event: Event) => event.defaultPrevented || letGo();
  // Listened for only while something is held and not let go of, so that
  // the page is touched only then (the stills run the orbit where there
  // is none). A hold let go of keeps its meaning, for a repeat to take it
  // up again.
  let listening = false;
  const listenForRelease = () => {
    const on = [...holds.values()].some((each) => !each.stopped);
    if (on === listening) return;
    listening = on;
    const releases: [EventTarget, string, EventListener, boolean][] = [
      [document, "keyup", keyup as EventListener, true],
      [document, "keydown", keydown as EventListener, true],
      [document, "visibilitychange", hidden, false],
      [window, "blur", blurred, false],
      [window, "contextmenu", menu, false],
    ];
    for (const [where, type, listener, capture] of releases)
      if (on) where.addEventListener(type, listener, capture);
      else where.removeEventListener(type, listener, capture);
  };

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
    // A pinch whose end was lost pauses held motion no longer.
    gesturing = false;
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
  // Ctrl or ⌘ on every platform, as an embedded map has it; toward the
  // cursor.
  const wheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey && !full) {
      // Not for a sideways scroll, which a vertical page does not take.
      if (event.deltaY) nudged?.("wheel");
      return;
    }
    event.preventDefault();
    settled?.();
    // Keep fine trackpad deltas. Cap a wheel notch (typically 100 px
    // or three lines) at about 10% magnification in either direction.
    const unit =
      event.deltaMode === 1 ? 10 / 3 : event.deltaMode === 2 ? 10 : 1;
    const delta = event.deltaY * unit;
    if (!delta) return;
    const zoom = shown() * Math.exp(clamp(delta, [-10, 10]) / 100);
    zoomAt(zoom, cursor(event.clientX, event.clientY));
    changed();
  };
  // Safari's trackpad pinch zooms, toward the pointer, which its events
  // carry. A touch screen's never does here, where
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
    const { scale, clientX, clientY } = event as MouseEvent & {
      scale: number;
    };
    if (event.type === "gestureend") gesturing = false;
    else if (event.type === "gesturestart") {
      gesturing = true;
      pinchFrom = shown();
      settled?.();
    } else {
      zoomAt(pinchFrom / (scale || 1), cursor(clientX, clientY));
      changed();
    }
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
    ["contextmenu", contextmenu as EventListener],
    ["touchstart", touchstart as EventListener, passive],
    ["touchmove", touchmove as EventListener, { passive: false }],
    ["touchend", touchend as EventListener, passive],
    ["touchcancel", touchend as EventListener, passive],
    ["wheel", wheel as EventListener, { passive: false }],
    ["gesturestart", gesture],
    ["gesturechange", gesture],
    ["gestureend", gesture],
  ];
  for (const [type, listener, options] of listeners)
    element.addEventListener(type, listener, options);
  fit();

  return {
    view,
    target,
    focus(point, span) {
      const frame = inspect && framing(view);
      if (!frame || walk) return;
      const height = 2 * frame.distance * slope();
      share = 1;
      moved = true;
      target.copy(point);
      update({ zoom: span / height });
      changed();
    },
    set,
    reset,
    fit: (next, nextArea) => {
      fit(next, nextArea);
      changed();
    },
    step,
    hold(source, motion, on) {
      if (!on) return release(source);
      held(source, holdFor(motion, HOLD.delay));
      return false;
    },
    letGo: (only) => letGo(only),
    tick,
    setFull(on) {
      full = on;
      fingers.clear();
      two = null;
      touchAction();
      // A key's release may be lost as the focus moves (plan 107's review),
      // and nothing eases on into the new box.
      letGo();
      speed = still();
    },
    key(event) {
      const { key, code, timeStamp, repeat } = event;
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing)
        return false;
      // Held by where it sits (its key where it has no code), its meaning
      // fixed now (plan 107, design 3).
      const source = code || key;
      const motion = Object.hasOwn(PLACES, source)
        ? PLACES[source]
        : NAVIGATION.test(key)
          ? PLACES[key]
          : Object.hasOwn(ZOOMS, key)
            ? ZOOMS[key]
            : null;
      if (!motion && key !== "0") return false;
      if (repeat) {
        // The system's repeats step nothing, but are the view's, and take
        // up again a key still down whose hold was let go of.
        const was = holds.get(source);
        if (motion && (!was || was.stopped))
          held(source, holdFor(was?.motion ?? motion, 0, timeStamp));
      } else if (!motion) reset();
      else if (animate) held(source, holdFor(motion, HOLD.keyDelay, timeStamp));
      else step(motion);
      return true;
    },
    dispose() {
      for (const [type, listener] of listeners)
        element.removeEventListener(type, listener);
      window.visualViewport?.removeEventListener("resize", touchAction);
      awaitMenu(false);
      holds.clear();
      listenForRelease();
      speed = still();
      left = still();
    },
  };
}
