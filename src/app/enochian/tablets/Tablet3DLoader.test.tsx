// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import enochianTablets, { tabletVersion } from "magick-data/enochian/tablets";
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIT_REACH, orbit } from "@/three/orbit";
import { tablet3DRatio } from "@/ui/view3d/view3dBox";
import { pyramidSides } from "./pyramidSides";
import Tablet3DLoader from "./Tablet3DLoader";
import { HOME_ELEVATION } from "./three/look";
import { tabletExtent } from "./three/tabletObject";

// The view's chunk fails as many times as asked, then loads a stand-in.
const chunk = vi.hoisted(() => ({ failures: 0, imports: 0 }));
vi.mock("./three/Tablet3D", () => {
  chunk.imports += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error("Loading chunk tablet3d failed");
  }
  return { default: () => <div data-testid="view3d" /> };
});

const fire = tabletVersion(enochianTablets.fire, "gd") as NonNullable<
  ReturnType<typeof tabletVersion>
>;
const props = () => ({
  view: fire,
  sides: pyramidSides(fire),
  mirrorReversed: true,
  label: "The Fire tablet as pyramids, in 3D",
  unavailable: vi.fn(),
});

afterEach(cleanup);

// In order: next/dynamic keeps the first test's failed import, as a
// browser's page would.
describe("the 3D view's loader (plan 101)", () => {
  it("tells the page when the view's code will not load", async () => {
    chunk.failures = Number.POSITIVE_INFINITY;
    const each = props();
    render(<Tablet3DLoader {...each} />);
    await waitFor(() => expect(each.unavailable).toHaveBeenCalledWith("load"));
    expect(screen.queryByTestId("view3d")).toBeNull();
    // Both the first import and a fresh one were tried.
    expect(chunk.imports).toBeGreaterThanOrEqual(2);
  });

  it("tries a fresh import when asked again, and shows the view", async () => {
    chunk.failures = 0;
    const each = props();
    render(<Tablet3DLoader {...each} />);
    expect(await screen.findByTestId("view3d")).toBeTruthy();
    expect(each.unavailable).not.toHaveBeenCalled();
  });
});

describe("the 3D box's ratio (plan 105)", () => {
  /** How far the bounds reach across and up at home, of the half-frame. */
  const reach = (columns: number, rows: number, aspect: number) => {
    const { bounds, area } = tabletExtent(columns, rows);
    const camera = new PerspectiveCamera(30, aspect);
    const home = { azimuth: 0, elevation: (HOME_ELEVATION * Math.PI) / 180 };
    const element = document.createElement("div");
    orbit(element, camera, {
      home: { ...home, zoom: 1 },
      bounds,
      area,
      changed() {},
    });
    const points = bounds.map((point) => new Vector3(...point).project(camera));
    return (["x", "y"] as const).map((axis) =>
      Math.max(...points.map((point) => Math.abs(point[axis]))),
    );
  };

  it("is the box shape at which the fit binds both ways, from orbit itself", () => {
    for (const [union, columns, rows] of [
      [false, 12, 13],
      [true, 5, 4],
    ] as const) {
      // Wider, the height binds: the shape where both do, by halving.
      let [low, high] = [0.5, 4];
      for (let step = 0; step < 50; step += 1) {
        const middle = (low + high) / 2;
        const [across, up] = reach(columns, rows, middle);
        if (up < across) low = middle;
        else high = middle;
      }
      expect(Math.abs(tablet3DRatio(union) - low)).toBeLessThan(0.005);
      // There, the margin all round.
      for (const each of reach(columns, rows, tablet3DRatio(union)))
        expect(each).toBeCloseTo(FIT_REACH, 2);
    }
  });
});
