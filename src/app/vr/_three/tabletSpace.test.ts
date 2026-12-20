import { Ray, Vector3 } from "three";
import { expect, it } from "vitest";
import { move } from "@/app/gd/halls/_three/room";
import { destination } from "@/app/gd/halls/_three/visit";
import { diagnostic } from "./guide";
import { pyramidRoom } from "./tabletSpace";

it.each([true, false])(
  "keeps a walkable perimeter, clear aisles and solid bases (Union %s)",
  (union) => {
    const h = pyramidRoom(union);
    expect(h.solids.length).toBe(union ? 20 : 156);
    expect(h.free(h.start)).toBe(true);
    const [a, b] = h.solids;
    const x = (a.x + b.x) / 2;
    const from = { x, z: h.start.z };
    expect(move(h, from, 0, -2 * h.start.z).z).toBeCloseTo(-h.start.z);
    expect(
      move(h, { x: a.x, z: h.start.z }, 0, -2 * h.start.z).z,
    ).toBeGreaterThan(0);
    const ray = (x: number, z: number) =>
      new Ray(new Vector3(x, 1.5, z), new Vector3(0, -1, 0));
    expect(destination(h, ray(x, a.z))?.y).toBe(0);
    expect(destination(h, ray(a.x, a.z))).toBeNull();
    expect(h.free({ x: 0, z: h.edge + 0.2 })).toBe(false);
  },
);

it("retains a transient press and session interruption locally until the test closes", () => {
  const buttons = Array.from({ length: 8 }, () => ({ pressed: false }));
  const session = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    inputSources: [
      {
        handedness: "left",
        profiles: ["meta-quest-touch-plus"],
        gamepad: { buttons, mapping: "xr-standard" },
      },
    ],
  });
  const probe = diagnostic(session as unknown as XRSession);
  expect(probe.read()).toContain("meta-quest-touch-plus · xr-standard · 8");
  buttons[7].pressed = true;
  expect(probe.read()).toContain("left · 7");
  buttons[7].pressed = false;
  session.visibilityState = "hidden";
  session.dispatchEvent(new Event("visibilitychange"));
  session.visibilityState = "visible";
  session.dispatchEvent(new Event("visibilitychange"));
  expect(probe.read()).toContain("left · 7\nhidden");
  probe.dispose();
  session.visibilityState = "visible-blurred";
  session.dispatchEvent(new Event("visibilitychange"));
  expect(probe.read()).toContain("hidden");
});
