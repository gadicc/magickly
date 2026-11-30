import { describe, expect, it } from "vitest";
import {
  glide,
  HOLD,
  type Motion,
  moving,
  opposed,
  plus,
  STEP,
  settle,
  stepOf,
  still,
  toward,
} from "./glide";

/** Frames of `dt` seconds for `seconds`, from `speed`, toward `wanted`. */
function run(speed: Motion, wanted: Motion, seconds: number, dt = 1 / 60) {
  let by = still();
  for (let frame = 0; frame < Math.round(seconds / dt); frame += 1) {
    const next = glide(speed, wanted, dt);
    speed = next.speed;
    by = plus(by, next.by);
  }
  return { speed, by };
}

describe("held motion (plan 107)", () => {
  it("eases in from rest to its rate a second on each axis", () => {
    for (const [motion, axis] of [
      ["forward", "ahead"],
      ["rightward", "across"],
      ["left", "turn"],
      ["down", "tilt"],
      ["in", "zoom"],
    ] as const) {
      const wanted = toward([motion]);
      const { speed, by } = run(still(), wanted, 1);
      // Full speed after the ease in, and a second's way less what the
      // ease in cost: τ (1 − e^(−1/τ)) of a second.
      expect(speed[axis]).toBeCloseTo(1, 4);
      const lost = HOLD.easeIn * (1 - Math.exp(-1 / HOLD.easeIn));
      expect(by[axis]).toBeCloseTo(HOLD.rates[axis] * (1 - lost), 12);
      // A second more at full speed goes its rate.
      expect(run(speed, wanted, 1).by[axis]).toBeCloseTo(HOLD.rates[axis], 4);
    }
    // The rates: half the view's width, 60°, 45° and ×2 a second.
    expect(HOLD.rates).toEqual({
      across: 0.5,
      ahead: 0.5,
      turn: Math.PI / 3,
      tilt: Math.PI / 4,
      zoom: Math.log(2),
    });
  });

  it("eases out on release within about a tenth of a second, then stops", () => {
    const { speed, by } = run({ ...still(), turn: 1 }, still(), 0.1);
    expect(speed.turn).toBeLessThan(0.1);
    // Its way out: τ of a second at full speed, near enough.
    expect(by.turn).toBeCloseTo(HOLD.rates.turn * HOLD.easeOut, 2);
    const after = run(speed, still(), 0.2);
    expect(after.speed).toEqual(still());
    expect(moving(after.speed)).toBe(false);
    expect(run(after.speed, still(), 1).by).toEqual(still());
  });

  it("goes as far whatever the frame rate", () => {
    const wanted = toward(["forward", "left"]);
    const smooth = run(still(), wanted, 0.6, 1 / 120);
    for (const dt of [1 / 30, 0.1, 0.2]) {
      const rough = run(still(), wanted, 0.6, dt);
      expect(rough.by.ahead).toBeCloseTo(smooth.by.ahead, 12);
      expect(rough.by.turn).toBeCloseTo(smooth.by.turn, 12);
    }
    // A frame of no time goes nowhere.
    expect(glide(smooth.speed, wanted, 0).by).toEqual(still());
  });

  it("combines held motions no faster than one, and cancels opposites", () => {
    // W with D: diagonally, at W's speed.
    const diagonal = toward(["forward", "rightward"]);
    expect(Math.hypot(diagonal.across, diagonal.ahead)).toBeCloseTo(1, 12);
    expect(diagonal.across).toBeCloseTo(diagonal.ahead, 12);
    // A key and a button for the same motion: one speed.
    expect(toward(["forward", "forward"])).toEqual(toward(["forward"]));
    expect(toward(["in", "in", "left"])).toEqual({
      ...still(),
      zoom: 1,
      turn: 1,
    });
    // Opposites cancel, axis by axis.
    expect(toward(["forward", "back"])).toEqual(still());
    expect(toward(["left", "right", "up", "down", "in", "out"])).toEqual(
      still(),
    );
    // Three of the four moves: the odd one out alone, at full speed.
    expect(toward(["forward", "leftward", "rightward"])).toEqual({
      ...still(),
      ahead: 1,
    });
    // A turn while moving: both at full speed, each its own axis.
    expect(toward(["forward", "left"])).toEqual({
      ...still(),
      ahead: 1,
      turn: 1,
    });
  });

  it("lands a press's step exactly, eased or in one long frame", () => {
    // Opposite ways along an axis, or not.
    expect(opposed(stepOf("in"), stepOf("out"))).toBe(true);
    expect(opposed(stepOf("in"), stepOf("left"))).toBe(false);
    expect(opposed(stepOf("in"), stepOf("in"))).toBe(false);
    const step = plus(stepOf("left"), stepOf("in"));
    expect(step).toEqual({
      ...still(),
      turn: STEP.turn,
      zoom: Math.log(1.25),
    });
    for (const dt of [1 / 144, 1 / 60, 0.04, 0.1]) {
      let [left, age, by] = [step, 0, still()];
      let frames = 0;
      while (moving(left)) {
        const next = settle(left, age, dt);
        [left, age, by] = [next.left, age + dt, plus(by, next.by)];
        frames += 1;
      }
      expect(by.turn).toBeCloseTo(step.turn, 12);
      expect(by.zoom).toBeCloseTo(step.zoom, 12);
      // Within its time, a frame at least.
      expect(frames).toBeLessThanOrEqual(Math.ceil(HOLD.stepTime / dt) + 1);
    }
    // Most of the way within its time constants.
    const first = settle(step, 0, 3 * HOLD.stepEase);
    expect(first.by.turn / step.turn).toBeCloseTo(1 - Math.exp(-3), 9);
  });

  it("says a step in the units of plans 101, 105 and 106", () => {
    expect(stepOf("forward")).toEqual({ ...still(), ahead: 0.1 });
    expect(stepOf("leftward")).toEqual({ ...still(), across: -0.1 });
    expect(stepOf("right")).toEqual({ ...still(), turn: -Math.PI / 12 });
    expect(stepOf("up")).toEqual({ ...still(), tilt: -Math.PI / 12 });
    expect(Math.exp(-stepOf("out").zoom)).toBeCloseTo(1.25, 12);
  });
});
