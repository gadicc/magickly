/**
 * Held keys and buttons (plan 107): how the view moves while a key or a
 * button is held, worked out as a pure function of the motion's state
 * and the time since the last frame, so that it is tested without a
 * frame loop. `orbit.ts` turns what it gives into turns, tilts, zooms and
 * moves; the viewer calls it once a frame.
 *
 * A press steps at once, exactly as before (plans 101, 105 and 106),
 * eased over about a tenth of a second unless the reader asks for less
 * motion (`settle`). Held past `HOLD.delay`, the motion glides on from
 * rest at a rate a second, easing in, and on release eases out (`glide`).
 * Several held at once combine (`toward`): W with D moves diagonally at
 * one key's speed, an arrow while moving turns while moving, and
 * opposites cancel.
 */

/**
 * A motion of the view along each of its axes: across and ahead along
 * the ground in widths of the view at its middle; round and up in
 * radians, as the azimuth and the elevation; and closer in the logarithm
 * of the distance.
 */
export interface Motion {
  /** To the screen's right along the ground (D). */
  across: number;
  /** The way the reader faces, along the ground (W). */
  ahead: number;
  /** The azimuth: + turns the tablet as a drag to the left does. */
  turn: number;
  /** The elevation: + raises the camera, as a drag down does. */
  tilt: number;
  /** Closer, as the logarithm of the distance's ratio: + zooms in. */
  zoom: number;
}

const AXES = ["across", "ahead", "turn", "tilt", "zoom"] as const;

/** No motion. */
export const still = (): Motion => ({
  across: 0,
  ahead: 0,
  turn: 0,
  tilt: 0,
  zoom: 0,
});

/**
 * The feel, in one place to tune (plan 107, design 1; set by Gadi's feel
 * on the first build). Times are in seconds. An exponential ease with
 * time constant τ is 95% of the way there after 3τ.
 */
export const HOLD = {
  /** How long a key or a button is held before it glides. */
  delay: 0.3,
  /** The glide's ease in from rest, and its ease out on release. */
  easeIn: 0.1,
  easeOut: 0.035,
  /** A step's ease, and the time by which the rest of it lands at once. */
  stepEase: 0.025,
  stepTime: 0.1,
  /**
   * A glide's rate a second at full speed, in `Motion`'s units: half the
   * view's width along the ground, a turn of 60°, a tilt of 45°, a zoom
   * of ×2.
   */
  rates: {
    across: 0.5,
    ahead: 0.5,
    turn: Math.PI / 3,
    tilt: Math.PI / 4,
    zoom: Math.LN2,
  } satisfies Motion,
} as const;

/**
 * What a held key or button does: the steps of a key or a button
 * (`OrbitStep`'s turns, tilts and zooms) and the four moves along the
 * ground.
 */
export type HeldMotion =
  | "left"
  | "right"
  | "up"
  | "down"
  | "in"
  | "out"
  | "forward"
  | "back"
  | "leftward"
  | "rightward";

/** Each motion's direction: its axis, and which way along it. */
export const MOTIONS: Record<HeldMotion, readonly [keyof Motion, 1 | -1]> = {
  left: ["turn", 1],
  right: ["turn", -1],
  up: ["tilt", -1],
  down: ["tilt", 1],
  in: ["zoom", 1],
  out: ["zoom", -1],
  forward: ["ahead", 1],
  back: ["ahead", -1],
  leftward: ["across", -1],
  rightward: ["across", 1],
};

/**
 * One step, in `Motion`'s units, the same as plans 101, 105 and 106 give
 * a press: a tenth of the view's width along the ground, a twelfth of a
 * half turn round or up, a zoom by 1.25.
 */
export const STEP: Motion = {
  across: 0.1,
  ahead: 0.1,
  turn: Math.PI / 12,
  tilt: Math.PI / 12,
  zoom: Math.log(1.25),
};

/** A motion's step: its direction times `STEP`. */
export const stepOf = (motion: HeldMotion): Motion => {
  const [axis, sign] = MOTIONS[motion];
  return { ...still(), [axis]: sign * STEP[axis] };
};

export const plus = (a: Motion, b: Motion): Motion => {
  const sum = still();
  for (const axis of AXES) sum[axis] = a[axis] + b[axis];
  return sum;
};

/** Whether a motion moves at all. */
export const moving = (motion: Motion) => AXES.some((axis) => motion[axis]);

/** Whether two motions go opposite ways along any axis. */
export const opposed = (a: Motion, b: Motion) =>
  AXES.some((axis) => a[axis] * b[axis] < 0);

/**
 * Where the held motions head, as a share of each axis' rate from −1 to
 * 1: their directions added, so that opposites cancel, and held to one
 * key's speed: each of turn, tilt and zoom within ±1, and the move along
 * the ground at most 1 in length, so that W with D goes diagonally no
 * faster than W alone.
 */
export function toward(motions: Iterable<HeldMotion>): Motion {
  const sum = still();
  for (const motion of motions) {
    const [axis, sign] = MOTIONS[motion];
    sum[axis] += sign;
  }
  for (const axis of ["turn", "tilt", "zoom"] as const)
    sum[axis] = Math.max(-1, Math.min(1, sum[axis]));
  const length = Math.hypot(sum.across, sum.ahead);
  if (length > 1) {
    sum.across /= length;
    sum.ahead /= length;
  }
  return sum;
}

/**
 * Easing out, a speed under this share of the rate is taken as stopped,
 * so that an ease out ends within about 0.16 s, the last of it under 1%
 * of the rate. Easing in, the speed is never rounded, so that the way
 * gone does not depend on the frames.
 */
const STOPPED = 0.01;

/**
 * One frame of the glide: each axis' speed (a share of its rate) eases
 * from `speed` toward `wanted`'s over `dt` seconds, `1 − e^(−dt/τ)` of
 * the way, τ the ease in where something is held on that axis and the
 * ease out where nothing is; and the way it went, the speed's exact
 * integral over the frame times the axis' rate, so that the distance
 * does not depend on the frame rate.
 */
export function glide(
  speed: Motion,
  wanted: Motion,
  dt: number,
): { speed: Motion; by: Motion } {
  const next = still();
  const by = still();
  for (const axis of AXES) {
    const [from, to] = [speed[axis], wanted[axis]];
    const tau = to ? HOLD.easeIn : HOLD.easeOut;
    const left = Math.exp(-dt / tau);
    const now = to + (from - to) * left;
    next[axis] = !to && Math.abs(now) < STOPPED ? 0 : now;
    by[axis] = (to * dt + (from - to) * tau * (1 - left)) * HOLD.rates[axis];
  }
  return { speed: next, by };
}

/**
 * One frame of the steps still to land (`left`), the last of them pressed
 * `age` seconds before this frame: `1 − e^(−dt/τ)` of what is left, and
 * all of it once `HOLD.stepTime` has passed, so that a press moves
 * exactly its step.
 */
export function settle(
  left: Motion,
  age: number,
  dt: number,
): { left: Motion; by: Motion } {
  if (age + dt >= HOLD.stepTime) return { left: still(), by: left };
  const share = 1 - Math.exp(-dt / HOLD.stepEase);
  const by = still();
  const rest = still();
  for (const axis of AXES) {
    by[axis] = left[axis] * share;
    rest[axis] = left[axis] - by[axis];
  }
  return { left: rest, by };
}
