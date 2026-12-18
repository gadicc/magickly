// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import enochianTablets, {
  type TabletView,
  tabletVersion,
} from "magick-data/enochian/tablets";
import { type PerspectiveCamera, type Scene, Vector3 } from "three";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import LocaleProvider from "@/i18n/LocaleProvider";
import { messages as hebrew } from "@/locales/he/messages.js";
import { PLACES, ZOOMS } from "@/three/orbit";
import FullWindow from "@/ui/view3d/FullWindow";
import { COVER_MS } from "@/ui/view3d/GestureCover";
import { pyramidSides } from "../pyramidSides";
import type { PyramidSides } from "../pyramidSidesData";
import {
  ENVIRONMENT_INTENSITY,
  EXPOSURE,
  HOME_ELEVATION,
  HOME_VIEW,
} from "./look";
import { MARKS_SHEET_ENOCHIAN_LAYER } from "./marksSheet.generated";
import { PYRAMID_HEIGHT } from "./pyramidGeometry";
import Tablet3DView, { type Tablet3DProps } from "./Tablet3D";

/** Each view's sides, worked out once, as the pages hand them over. */
const sidesOf = new WeakMap<TabletView, PyramidSides>();
/** The view as the pages give it, with its own tablet's sides (plan 108). */
function Tablet3D(props: Omit<Tablet3DProps, "sides">) {
  let sides = sidesOf.get(props.view);
  if (!sides) sidesOf.set(props.view, (sides = pyramidSides(props.view)));
  return <Tablet3DView {...props} sides={sides} />;
}

// A viewer without a GPU where a test asks for one; jsdom has no WebGL, so
// the real one fails as a browser without it does.
const stub = vi.hoisted(() => ({
  on: false,
  made: 0,
  rasters: 0,
  /** Whether each sheet rasterised had the Enochian layer. */
  enochian: [] as boolean[],
  scene: null as Scene | null,
  camera: null as PerspectiveCamera | null,
  canvas: null as HTMLCanvasElement | null,
  renderer: null as { toneMappingExposure?: number } | null,
  // When the mark sheet comes: at once, unless a test holds it back.
  sheet: Promise.resolve() as Promise<unknown>,
  // A renderer made, whose use then throws.
  brokenAfterContext: false,
  invalidate: vi.fn(),
  animate: vi.fn(),
  dispose: vi.fn(),
  /** The view's tick, which a test calls as frames pass (plan 107). */
  tick: undefined as ((dt: number) => boolean) | undefined,
  /** Draws a frame, as the viewer does soon after an invalidation. */
  frame: () => {},
  /** Whether an invalidation draws by itself; a test may draw by hand. */
  drawsOnInvalidate: true,
}));
vi.mock("@/three/viewer", async (original) => {
  const viewer = await original<typeof import("@/three/viewer")>();
  return {
    ...viewer,
    createViewer: (
      box: HTMLElement,
      options: Parameters<typeof viewer.createViewer>[1],
    ) => {
      if (!stub.on) return viewer.createViewer(box, options);
      stub.made += 1;
      stub.scene = options.scene;
      stub.camera = options.camera;
      const canvas = document.createElement("canvas");
      // jsdom lays nothing out: the canvas fills its box.
      canvas.getBoundingClientRect = () =>
        (canvas.parentElement as HTMLElement).getBoundingClientRect();
      box.append(canvas);
      stub.canvas = canvas;
      stub.renderer = {
        domElement: canvas,
        capabilities: {
          getMaxAnisotropy: () => {
            if (stub.brokenAfterContext) throw new Error("lost already");
            return 16;
          },
        },
      } as { toneMappingExposure?: number };
      stub.frame = () => options.drawn?.();
      stub.tick = options.tick;
      return {
        renderer: stub.renderer,
        frames: 0,
        invalidate: () => {
          stub.invalidate();
          if (stub.drawsOnInvalidate) setTimeout(stub.frame);
        },
        animate: stub.animate,
        dispose: stub.dispose,
        moveTo: (into: HTMLElement) => into.append(canvas),
      };
    },
  };
});
vi.mock("./tabletObject", async (original) => ({
  ...(await original<typeof import("./tabletObject")>()),
  rasteriseSheet: async (svg: string) => {
    stub.rasters += 1;
    stub.enochian.push(svg.includes(MARKS_SHEET_ENOCHIAN_LAYER));
    await stub.sheet;
    return document.createElement("canvas");
  },
}));

// The locale provider refreshes the router; no app router is mounted here.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

const view = (tablet: "fire" | "earth" | "union") => {
  const each = tabletVersion(enochianTablets[tablet], "gd");
  if (!each) throw new Error(`no ${tablet} tablet`);
  return each;
};

/** A point in the scene where it lands in a 200 px box, as a client point. */
const onScreen = (point: Vector3) => {
  const at = point.project(stub.camera as PerspectiveCamera);
  return { x: ((at.x + 1) / 2) * 200, y: ((1 - at.y) / 2) * 200 };
};

/** A mouse's press, release and click at a client point in the box. */
function clickAt(box: HTMLElement, { x, y }: { x: number; y: number }) {
  const canvas = box.querySelector("canvas") as HTMLCanvasElement;
  const at = { pointerType: "mouse", pointerId: 1, button: 0, bubbles: true };
  fireEvent(
    canvas,
    new PointerEvent("pointerdown", { ...at, clientX: x, clientY: y }),
  );
  fireEvent(
    canvas,
    new PointerEvent("pointerup", { ...at, clientX: x, clientY: y }),
  );
  fireEvent(
    canvas,
    new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }),
  );
}

afterEach(() => {
  cleanup();
  stub.on = false;
  stub.made = 0;
  stub.rasters = 0;
  stub.enochian = [];
  stub.sheet = Promise.resolve();
  stub.brokenAfterContext = false;
  stub.drawsOnInvalidate = true;
  stub.invalidate.mockClear();
  stub.animate.mockClear();
  stub.dispose.mockClear();
  stub.tick = undefined;
  vi.restoreAllMocks();
});

describe("the 3D view (plan 101)", () => {
  it("says it cannot be shown where WebGL cannot be made", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unavailable = vi.fn();
    render(
      <Tablet3D
        view={view("fire")}
        mirrorReversed
        label="The Fire tablet as pyramids, in 3D"
        unavailable={unavailable}
      />,
    );
    expect(unavailable).toHaveBeenCalledWith("webgl");
  });

  it("lets go of a renderer it made when setting it up fails", () => {
    stub.on = true;
    stub.brokenAfterContext = true;
    const unavailable = vi.fn();
    render(
      <Tablet3D
        view={view("fire")}
        mirrorReversed
        label="The Fire tablet as pyramids, in 3D"
        unavailable={unavailable}
      />,
    );
    expect(stub.dispose).toHaveBeenCalledTimes(1);
    expect(unavailable).toHaveBeenCalledWith("webgl");
  });

  it("draws flat, rather than loading for ever, when building the tablet fails", async () => {
    stub.on = true;
    const fire = view("fire");
    // A letter the sheet has no cell for: the model throws.
    const broken = {
      ...fire,
      grid: fire.grid.map((row, at) =>
        at === 0 ? ["Q", ...row.slice(1)] : row,
      ),
    };
    const unavailable = vi.fn();
    render(
      <Tablet3D
        view={broken}
        mirrorReversed
        label="The Fire tablet as pyramids, in 3D"
        unavailable={unavailable}
      />,
    );
    await waitFor(() => expect(unavailable).toHaveBeenCalledWith("load"));
  });

  it("chooses the square a click lands on, as the highlights allow, and tints it", async () => {
    stub.on = true;
    const onSelect = vi.fn();
    const props = {
      view: view("fire"),
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const { rerender } = render(
      <Tablet3D {...props} highlights={{ squares: [], onSelect }} />,
    );
    await waitFor(() =>
      expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
    );
    const box = screen.getByRole("group", { name: props.label });
    box.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 200 }) as DOMRect;
    // Straight above the middle of a square's top.
    const over = ({ row, column }: { row: number; column: number }) =>
      onScreen(new Vector3(column + 0.5 - 6, PYRAMID_HEIGHT, row + 0.5 - 6.5));
    // The Differences tab's way: an unoutlined square is not chosen.
    clickAt(box, over({ row: 6, column: 6 }));
    expect(onSelect).not.toHaveBeenCalled();
    // The Names tab's: any square is, the one under the click, near each
    // corner too, so that a flipped axis would choose the wrong one.
    rerender(
      <Tablet3D
        {...props}
        highlights={{ squares: [], anySquare: true, onSelect }}
      />,
    );
    for (const square of [
      { row: 6, column: 6 },
      { row: 0, column: 0 },
      { row: 0, column: 11 },
      { row: 12, column: 0 },
      { row: 12, column: 11 },
    ]) {
      clickAt(box, over(square));
      expect(onSelect).toHaveBeenLastCalledWith(square);
    }
    const square = { row: 6, column: 6 };
    // Its highlight is a change, and draws; the same again does not.
    stub.invalidate.mockClear();
    rerender(
      <Tablet3D
        {...props}
        highlights={{ squares: [square], selected: square, onSelect }}
      />,
    );
    expect(stub.invalidate).toHaveBeenCalledTimes(1);
    rerender(
      <Tablet3D
        {...props}
        highlights={{ squares: [square], selected: square, onSelect }}
      />,
    );
    expect(stub.invalidate).toHaveBeenCalledTimes(1);
  });

  it("chooses on the Tablet of Union, its 5 by 4 squares", async () => {
    stub.on = true;
    const onSelect = vi.fn();
    render(
      <Tablet3D
        view={view("union")}
        mirrorReversed
        label="The Tablet of Union as pyramids, in 3D"
        unavailable={vi.fn()}
        highlights={{ squares: [], anySquare: true, onSelect }}
      />,
    );
    await waitFor(() =>
      expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
    );
    const box = screen.getByRole("group", {
      name: "The Tablet of Union as pyramids, in 3D",
    });
    box.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 200 }) as DOMRect;
    for (const square of [
      { row: 0, column: 4 },
      { row: 3, column: 0 },
    ]) {
      clickAt(
        box,
        onScreen(
          new Vector3(
            square.column + 0.5 - 2.5,
            PYRAMID_HEIGHT,
            square.row + 0.5 - 2,
          ),
        ),
      );
      expect(onSelect).toHaveBeenLastCalledWith(square);
    }
  });

  it("says once when a frame with the tablet in it is drawn (plan 104)", async () => {
    stub.on = true;
    stub.drawsOnInvalidate = false;
    let release = () => {};
    stub.sheet = new Promise<void>((resolve) => {
      release = resolve;
    });
    const onDrawn = vi.fn();
    const props = {
      mirrorReversed: false,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: () => {},
      onDrawn,
    };
    const { rerender } = render(<Tablet3D view={view("fire")} {...props} />);
    // A frame before the tablet is in the scene (a resize's) is not it.
    await act(async () => stub.frame());
    expect(onDrawn).not.toHaveBeenCalled();
    expect(screen.getByText("Loading the 3D view…")).toBeTruthy();
    await act(async () => release());
    // In the scene and asked for, but not drawn yet: nothing said.
    await waitFor(() => expect(stub.scene?.children).toHaveLength(1));
    expect(stub.invalidate).toHaveBeenCalled();
    expect(onDrawn).not.toHaveBeenCalled();
    expect(screen.getByText("Loading the 3D view…")).toBeTruthy();
    await act(async () => stub.frame());
    expect(onDrawn).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Loading the 3D view…")).toBeNull();
    // Another tablet, and more frames: still once.
    await act(async () => {
      rerender(<Tablet3D view={view("union")} {...props} />);
    });
    await act(async () => stub.frame());
    expect(onDrawn).toHaveBeenCalledTimes(1);
  });

  it("draws the tablet in one renderer, a focusable view with a name", async () => {
    stub.on = true;
    const props = {
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const { rerender, unmount } = render(
      <Tablet3D view={view("fire")} {...props} />,
    );
    const box = screen.getByRole("group", { name: props.label });
    expect(box.getAttribute("aria-roledescription")).toBe("3D view");
    expect(box.tabIndex).toBe(0);
    expect(box.querySelector("canvas")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(screen.getByText("Loading the 3D view…")).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
    );
    expect(stub.invalidate).toHaveBeenCalled();
    const [first] = stub.scene?.children ?? [];
    expect(first).toBeDefined();
    // Plan 102's exposure, environment and home view.
    expect([EXPOSURE, ENVIRONMENT_INTENSITY, HOME_ELEVATION]).toEqual([
      1.05, 0.4, 45,
    ]);
    expect(stub.renderer?.toneMappingExposure).toBe(EXPOSURE);
    expect(stub.scene?.environmentIntensity).toBe(ENVIRONMENT_INTENSITY);
    expect(HOME_VIEW).toEqual({ azimuth: 0, elevation: Math.PI / 4, zoom: 1 });
    // The reader turns it; another tablet is drawn in the same renderer,
    // from the same sheet, turned as it was.
    const canvas = box.querySelector("canvas") as HTMLCanvasElement;
    box.getBoundingClientRect = () => ({ width: 200, height: 100 }) as DOMRect;
    const press = { pointerType: "mouse", pointerId: 1, button: 0, buttons: 1 };
    fireEvent(
      canvas,
      new PointerEvent("pointerdown", {
        ...press,
        bubbles: true,
        clientX: 10,
        clientY: 10,
      }),
    );
    fireEvent(
      canvas,
      new PointerEvent("pointermove", {
        ...press,
        bubbles: true,
        clientX: 60,
        clientY: 10,
      }),
    );
    fireEvent(
      canvas,
      new PointerEvent("pointerup", {
        ...press,
        bubbles: true,
        clientX: 60,
        clientY: 10,
      }),
    );
    const turned = stub.camera?.position.clone();
    expect(turned?.x).not.toBeCloseTo(0);
    await act(async () => {
      rerender(<Tablet3D view={view("earth")} {...props} />);
    });
    await waitFor(() => expect(stub.scene?.children[0]).not.toBe(first));
    expect(stub.scene?.children).toHaveLength(1);
    expect(stub.made).toBe(1);
    expect(stub.rasters).toBe(1);
    expect(stub.camera?.position.x).toBeCloseTo(turned?.x ?? 0);
    // The Enochian letters: the sheet again with its layer, and the
    // tablet rebuilt from it; back in Latin, the sheet again without it,
    // one script's texture held at a time.
    const latin = stub.scene?.children[0];
    await act(async () => {
      rerender(<Tablet3D view={view("earth")} {...props} enochian />);
    });
    await waitFor(() => expect(stub.scene?.children[0]).not.toBe(latin));
    expect(stub.enochian).toEqual([false, true]);
    const enochian = stub.scene?.children[0];
    await act(async () => {
      rerender(<Tablet3D view={view("earth")} {...props} />);
    });
    await waitFor(() => expect(stub.scene?.children[0]).not.toBe(enochian));
    expect(stub.scene?.children).toHaveLength(1);
    expect(stub.enochian).toEqual([false, true, false]);
    expect(stub.made).toBe(1);
    expect(stub.camera?.position.x).toBeCloseTo(turned?.x ?? 0);
    expect(props.unavailable).not.toHaveBeenCalled();
    unmount();
    expect(stub.dispose).toHaveBeenCalled();
    expect(stub.scene?.children).toHaveLength(0);
  });

  it("draws again for new sides, not for the same again, and refuses another tablet's (plan 108)", async () => {
    stub.on = true;
    const props = {
      view: view("fire"),
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const sides = pyramidSides(props.view);
    const { rerender } = render(<Tablet3DView {...props} sides={sides} />);
    await waitFor(() => expect(stub.scene?.children).toHaveLength(1));
    const first = stub.scene?.children[0];
    // A re-render with the same sides keeps the tablet.
    await act(async () => {
      rerender(<Tablet3DView {...props} sides={sides} label="Again" />);
    });
    expect(stub.scene?.children[0]).toBe(first);
    // The same sides worked out again are new ones: drawn again.
    await act(async () => {
      rerender(<Tablet3DView {...props} sides={pyramidSides(props.view)} />);
    });
    await waitFor(() => expect(stub.scene?.children[0]).not.toBe(first));
    expect(props.unavailable).not.toHaveBeenCalled();
    // Earth's sides with Fire's view: refused, and drawn flat.
    await act(async () => {
      rerender(<Tablet3DView {...props} sides={pyramidSides(view("earth"))} />);
    });
    await waitFor(() => expect(props.unavailable).toHaveBeenCalledWith("load"));
  });

  describe("the full window", () => {
    // Its dialog's code comes on the first open (plan 104): fetched once
    // here, so that each test opens the window in the click.
    beforeAll(async () => {
      render(
        <FullWindow open label="preload" onClose={() => {}}>
          <div />
        </FullWindow>,
      );
      await screen.findByRole("dialog", { name: "preload" });
      cleanup();
    });
    const props = {
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const drawn = async () => {
      render(<Tablet3D view={view("fire")} {...props} />);
      await waitFor(() =>
        expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
      );
    };
    const dialog = () => screen.queryByRole("dialog", { name: props.label });
    /** The history entry a Back or a Forward lands on. */
    const land = (state: object) =>
      act(() => {
        window.history.replaceState(state, "", "/");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
    /** A touch, on the canvas, from one point to another. */
    const touch = (
      canvas: HTMLCanvasElement,
      from: [number, number],
      to: [number, number],
    ) => {
      const at = {
        pointerType: "touch",
        pointerId: 7,
        button: 0,
        bubbles: true,
      };
      fireEvent(
        canvas,
        new PointerEvent("pointerdown", {
          ...at,
          clientX: from[0],
          clientY: from[1],
        }),
      );
      fireEvent(
        canvas,
        new PointerEvent("pointermove", {
          ...at,
          clientX: to[0],
          clientY: to[1],
        }),
      );
      fireEvent(
        canvas,
        new PointerEvent("pointerup", {
          ...at,
          clientX: to[0],
          clientY: to[1],
        }),
      );
      fireEvent(
        canvas,
        new MouseEvent("click", {
          bubbles: true,
          clientX: to[0],
          clientY: to[1],
        }),
      );
    };
    afterEach(() => window.history.replaceState(null, "", "/"));

    it("opens with a history entry, takes the canvas, and goes back to close", async () => {
      stub.on = true;
      window.history.replaceState({ tabletsTab: "squares" }, "", "/");
      await drawn();
      const canvas = stub.canvas;
      const button = screen.getByRole("button", { name: "Full screen" });
      button.focus();
      const push = vi.spyOn(window.history, "pushState");
      fireEvent.click(button);
      // Its entry keeps the page's own state.
      expect(push).toHaveBeenCalledTimes(1);
      expect(window.history.state).toMatchObject({
        tabletsTab: "squares",
        tablet3dFull: true,
      });
      const window3d = dialog() as HTMLElement;
      expect(window3d).not.toBeNull();
      // The same canvas, moved: one renderer, one context.
      expect(window3d.querySelectorAll("canvas")).toHaveLength(1);
      expect(window3d.querySelector("canvas")).toBe(canvas);
      expect(stub.made).toBe(1);
      // Focus is on the view itself, so its keys work at once.
      expect(document.activeElement).toBe(
        within(window3d).getByRole("group", { name: props.label }),
      );
      // Its touch turns the tablet there, and the page does not scroll.
      expect((canvas as HTMLCanvasElement).style.touchAction).toBe("none");
      // Close goes back; Back closes it, and the canvas returns.
      const back = vi.spyOn(window.history, "back").mockImplementation(() => {
        window.history.replaceState({ tabletsTab: "squares" }, "", "/");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      fireEvent.click(within(window3d).getByRole("button", { name: "Close" }));
      expect(back).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(dialog()).toBeNull());
      const inline = screen.getByRole("group", { name: props.label });
      expect(canvas?.parentElement).toBe(inline);
      expect(canvas?.style.touchAction).toBe("pan-y");
      expect(document.activeElement).toBe(button);
      expect(stub.made).toBe(1);
    });

    it("goes back on Esc, and opens again on Forward", async () => {
      stub.on = true;
      await drawn();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const back = vi
        .spyOn(window.history, "back")
        .mockImplementation(() => {});
      fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });
      expect(back).toHaveBeenCalledTimes(1);
      land({});
      await waitFor(() => expect(dialog()).toBeNull());
      // Focus is back on the button, as Safari would not leave it.
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Full screen" }),
      );
      // Forward: the canvas moves in again, and turns by touch there.
      land({ tablet3dFull: true });
      expect(dialog()?.querySelector("canvas")).toBe(stub.canvas);
      expect(stub.canvas?.style.touchAction).toBe("none");
    });

    it("goes back once, however often it is closed before Back lands", async () => {
      stub.on = true;
      await drawn();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const back = vi
        .spyOn(window.history, "back")
        .mockImplementation(() => {});
      const closeButton = within(dialog() as HTMLElement).getByRole("button", {
        name: "Close",
      });
      fireEvent.click(closeButton);
      fireEvent.click(closeButton);
      fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });
      expect(back).toHaveBeenCalledTimes(1);
      land({});
      await waitFor(() => expect(dialog()).toBeNull());
      // Opened again, it closes again.
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      fireEvent.click(
        within(dialog() as HTMLElement).getByRole("button", { name: "Close" }),
      );
      expect(back).toHaveBeenCalledTimes(2);
    });

    it("turns by touch in a window opened before the sheet came, and picks nothing", async () => {
      stub.on = true;
      let release = () => {};
      stub.sheet = new Promise<void>((resolve) => {
        release = resolve;
      });
      const onSelect = vi.fn();
      render(
        <Tablet3D
          view={view("fire")}
          {...props}
          highlights={{ squares: [], anySquare: true, onSelect }}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const window3d = dialog() as HTMLElement;
      await act(async () => release());
      await waitFor(() =>
        expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
      );
      const canvas = stub.canvas as HTMLCanvasElement;
      expect(canvas.parentElement?.closest("[role=dialog]")).toBe(window3d);
      expect(canvas.style.touchAction).toBe("none");
      (canvas.parentElement as HTMLElement).getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 200, height: 200 }) as DOMRect;
      const camera = stub.camera as PerspectiveCamera;
      const from = camera.position.clone();
      touch(canvas, [50, 100], [150, 100]);
      expect(camera.position.distanceTo(from)).toBeGreaterThan(0.1);
      touch(canvas, [100, 100], [100, 100]);
      expect(onSelect).not.toHaveBeenCalled();
      expect(window.history.state).toMatchObject({ tablet3dFull: true });
    });

    it("lets go of an entry a reload left open", async () => {
      stub.on = true;
      window.history.replaceState(
        { tabletsTab: "names", tablet3dFull: true },
        "",
        "/",
      );
      await drawn();
      expect(dialog()).toBeNull();
      expect(window.history.state).toMatchObject({
        tabletsTab: "names",
        tablet3dFull: false,
      });
    });

    it("turns, tilts, moves and zooms by key, one frame a key, leaving others alone", async () => {
      stub.on = true;
      await drawn();
      const view3d = screen.getByRole("group", { name: props.label });
      expect(
        document.getElementById(
          view3d.getAttribute("aria-describedby") as string,
        )?.textContent,
      ).toMatch(/where Q and E sit turn the view, and R and F tilt it/);
      const camera = stub.camera as PerspectiveCamera;
      const from = camera.position.clone();
      for (const [code, key] of [
        ["KeyQ", "q"],
        ["KeyR", "r"],
        ["ArrowUp", "ArrowUp"],
        ["PageDown", "PageDown"],
        ["Equal", "+"],
        ["Equal", "="],
        ["Minus", "-"],
        ["Digit0", "0"],
      ]) {
        stub.invalidate.mockClear();
        const event = fireEvent.keyDown(view3d, { code, key });
        fireEvent.keyUp(view3d, { code, key });
        expect(event).toBe(false);
        expect(stub.invalidate).toHaveBeenCalledTimes(1);
      }
      // 0 brought it home.
      expect(camera.position.distanceTo(from)).toBeLessThan(1e-9);
      stub.invalidate.mockClear();
      for (const init of [
        { key: "Tab" },
        { code: "KeyR", key: "r", ctrlKey: true },
        { code: "KeyF", key: "f", metaKey: true },
        { key: "+", metaKey: true },
        { key: "0", altKey: true },
      ])
        expect(fireEvent.keyDown(view3d, init)).toBe(true);
      expect(stub.invalidate).not.toHaveBeenCalled();
    });

    describe("in the browser's full screen", () => {
      let screenElement: Element | null = null;
      // As a browser does: the change comes after the call returns.
      const exit = vi.fn(async () => {
        screenElement = null;
        queueMicrotask(() =>
          document.dispatchEvent(new Event("fullscreenchange")),
        );
      });
      /** The browser leaving the full screen by itself. */
      const leave = () =>
        act(async () => {
          screenElement = null;
          document.dispatchEvent(new Event("fullscreenchange"));
        });
      const request = vi.fn(async function (this: Element) {
        screenElement = this;
      });
      const offer = (enabled: boolean, fails = false) => {
        Object.defineProperty(document, "fullscreenEnabled", {
          configurable: true,
          get: () => enabled,
        });
        Object.defineProperty(document, "fullscreenElement", {
          configurable: true,
          get: () => screenElement,
        });
        document.exitFullscreen = exit;
        HTMLElement.prototype.requestFullscreen = fails
          ? vi.fn(() => Promise.reject(new Error("refused")))
          : request;
      };
      const opened = async () => {
        stub.on = true;
        await drawn();
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        return vi.spyOn(window.history, "back").mockImplementation(() => {
          land({});
        });
      };
      afterEach(() => {
        screenElement = null;
        exit.mockClear();
        request.mockClear();
        offer(false);
      });
      afterAll(() => {
        for (const name of [
          "fullscreenEnabled",
          "fullscreenElement",
          "exitFullscreen",
        ])
          Reflect.deleteProperty(document, name);
        Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
      });
      /** Opened, with Back mocked to land nowhere until a test says so. */
      const held = async () => {
        offer(true);
        stub.on = true;
        await drawn();
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        return vi.spyOn(window.history, "back").mockImplementation(() => {});
      };
      const closeButton = () =>
        within(dialog() as HTMLElement).getByRole("button", { name: "Close" });

      it("asks for it within the click itself", async () => {
        offer(true);
        stub.on = true;
        await drawn();
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        expect(request).toHaveBeenCalledTimes(1);
      });

      for (const [first, by] of [
        ["Close", () => fireEvent.click(closeButton())],
        [
          "Esc",
          () => fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" }),
        ],
      ] as const)
        it(`goes back once when ${first} and the browser's leaving race`, async () => {
          const back = await held();
          by();
          await leave();
          land({});
          await waitFor(() => expect(dialog()).toBeNull());
          expect(back).toHaveBeenCalledTimes(1);
        });

      it("goes back once when the browser's leaving comes before Esc", async () => {
        const back = await held();
        await leave();
        fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });
        land({});
        await waitFor(() => expect(dialog()).toBeNull());
        expect(back).toHaveBeenCalledTimes(1);
      });

      it("leaves it, and neutralises its entry, when the view goes", async () => {
        await held();
        cleanup();
        expect(exit).toHaveBeenCalledTimes(1);
        expect(window.history.state).toMatchObject({ tablet3dFull: false });
      });

      it("does not ask for it again when Forward reopens the window", async () => {
        offer(true);
        await opened();
        land({});
        await waitFor(() => expect(dialog()).toBeNull());
        request.mockClear();
        land({ tablet3dFull: true });
        expect(dialog()).not.toBeNull();
        expect(request).not.toHaveBeenCalled();
      });

      it("closes, and gives focus back, where it was refused", async () => {
        offer(true, true);
        const back = await opened();
        await act(async () => {});
        fireEvent.click(closeButton());
        await waitFor(() => expect(dialog()).toBeNull());
        expect(back).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: "Full screen" }),
        );
      });

      it("asks for it on the dialog in the same click", async () => {
        offer(true);
        await opened();
        expect(request).toHaveBeenCalledTimes(1);
        expect(screenElement).toBe(dialog());
      });

      it("closes the view, going back once, when the browser leaves it", async () => {
        offer(true);
        const back = await opened();
        await act(async () => {
          screenElement = null;
          document.dispatchEvent(new Event("fullscreenchange"));
        });
        expect(back).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(dialog()).toBeNull());
        expect(exit).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: "Full screen" }),
        );
      });

      it("leaves it on Close, going back once", async () => {
        offer(true);
        const back = await opened();
        fireEvent.click(
          within(dialog() as HTMLElement).getByRole("button", {
            name: "Close",
          }),
        );
        await waitFor(() => expect(dialog()).toBeNull());
        expect(exit).toHaveBeenCalledTimes(1);
        // Its change, the window gone, goes back no further.
        expect(back).toHaveBeenCalledTimes(1);
        // And focus is back on the button, once out of the full screen.
        await waitFor(() =>
          expect(document.activeElement).toBe(
            screen.getByRole("button", { name: "Full screen" }),
          ),
        );
      });

      it("leaves it when Back closes the view", async () => {
        offer(true);
        await opened();
        land({});
        await waitFor(() => expect(dialog()).toBeNull());
        expect(exit).toHaveBeenCalledTimes(1);
      });

      it("fills the window instead where it is not offered or is refused", async () => {
        offer(false);
        await opened();
        expect(request).not.toHaveBeenCalled();
        expect(dialog()).not.toBeNull();
        cleanup();
        offer(true, true);
        await opened();
        await act(async () => {});
        expect(dialog()).not.toBeNull();
        expect(screenElement).toBeNull();
      });
    });
  });

  describe("the cover and the hints (plan 103)", () => {
    const props = {
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const drawn = async () => {
      stub.on = true;
      render(<Tablet3D view={view("fire")} {...props} />);
      await waitFor(() =>
        expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
      );
      return screen.getByRole("group", { name: props.label });
    };
    /** Touches on the canvas; jsdom has no `Touch`. */
    const touches = (type: string, points: [number, number][]) => {
      const event = new TouchEvent(type, { bubbles: true, cancelable: true });
      const list = points.map(([clientX, clientY]) => ({ clientX, clientY }));
      for (const name of ["touches", "targetTouches"])
        Object.defineProperty(event, name, { value: list });
      fireEvent(stub.canvas as HTMLCanvasElement, event);
    };
    const wheel = (init: WheelEventInit = {}) =>
      fireEvent.wheel(stub.canvas as HTMLCanvasElement, {
        deltaY: 100,
        ...init,
      });
    const fingersLine = "Use two fingers to turn the tablet.";
    const wheelLine = "Use Ctrl and the wheel to zoom.";
    /** A pointer, coarse or fine, for MUI's media query and orbit's. */
    const pointing = (coarse: boolean) =>
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query === (coarse ? "(pointer: coarse)" : "(pointer: fine)"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }));
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      window.history.replaceState(null, "", "/");
    });

    it("shows over the view on a nudge, hidden from screen readers, and goes after its time", async () => {
      const view3d = await drawn();
      vi.useFakeTimers();
      wheel();
      const cover = screen.getByText(wheelLine).parentElement as HTMLElement;
      expect(view3d.contains(cover)).toBe(true);
      expect(cover.getAttribute("aria-hidden")).toBe("true");
      // More nudges restart its time.
      act(() => vi.advanceTimersByTime(COVER_MS - 100));
      wheel();
      act(() => vi.advanceTimersByTime(COVER_MS - 100));
      expect(screen.getByText(wheelLine)).toBeTruthy();
      expect(cover.hasAttribute("data-fading")).toBe(false);
      // Then it fades, and goes.
      act(() => vi.advanceTimersByTime(200));
      expect(cover.hasAttribute("data-fading")).toBe(true);
      act(() => vi.advanceTimersByTime(300));
      expect(screen.queryByText(wheelLine)).toBeNull();
      // A finger the page scrolls past the view: the touch line.
      touches("touchstart", [[50, 50]]);
      touches("touchmove", [[50, 90]]);
      expect(screen.getByText(fingersLine)).toBeTruthy();
      // A nudge while it fades shows it again, its own line.
      act(() => vi.advanceTimersByTime(COVER_MS));
      wheel();
      const again = screen.getByText(wheelLine).parentElement as HTMLElement;
      expect(again.hasAttribute("data-fading")).toBe(false);
      expect(screen.queryByText(fingersLine)).toBeNull();
    });

    it("goes at once when a zoom or two fingers' gesture starts", async () => {
      await drawn();
      wheel();
      expect(screen.getByText(wheelLine)).toBeTruthy();
      wheel({ ctrlKey: true });
      expect(screen.queryByText(wheelLine)).toBeNull();
      wheel();
      wheel({ metaKey: true });
      expect(screen.queryByText(wheelLine)).toBeNull();
      // Two fingers down on the view.
      touches("touchstart", [[50, 50]]);
      touches("touchmove", [[50, 90]]);
      expect(screen.getByText(fingersLine)).toBeTruthy();
      const canvas = stub.canvas as HTMLCanvasElement;
      for (const [pointerId, clientX] of [
        [1, 40],
        [2, 60],
      ])
        fireEvent(
          canvas,
          new PointerEvent("pointerdown", {
            pointerType: "touch",
            pointerId,
            button: 0,
            bubbles: true,
            clientX,
            clientY: 50,
          }),
        );
      expect(screen.queryByText(fingersLine)).toBeNull();
    });

    it("names ⌘ on a Mac, in the cover and the hint", async () => {
      vi.spyOn(Navigator.prototype, "platform", "get").mockReturnValue(
        "MacIntel",
      );
      await drawn();
      expect(
        screen.getByText(
          "Drag to turn the tablet, Shift-drag or right-drag to move, ⌘ and the wheel zoom, and a click chooses a square.",
        ),
      ).toBeTruthy();
      wheel();
      expect(screen.getByText("Use ⌘ and the wheel to zoom.")).toBeTruthy();
      expect(screen.queryByText(wheelLine)).toBeNull();
    });

    it("never shows in the full window, and goes when it opens", async () => {
      await drawn();
      wheel();
      expect(screen.getByText(wheelLine)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      expect(screen.queryByText(wheelLine)).toBeNull();
      expect(stub.canvas?.closest("[role=dialog]")).not.toBeNull();
      wheel();
      touches("touchstart", [[50, 50]]);
      touches("touchmove", [[50, 120]]);
      expect(screen.queryByText(wheelLine)).toBeNull();
      expect(screen.queryByText(fingersLine)).toBeNull();
    });

    for (const [coarse, inline, full] of [
      [
        true,
        "Turn the tablet with two fingers, pinch to zoom, and tap a square to choose it.",
        "One finger or two turn the tablet, and a pinch zooms.",
      ],
      [
        false,
        "Drag to turn the tablet, Shift-drag or right-drag to move, Ctrl and the wheel zoom, and a click chooses a square.",
        "Drag to turn the tablet, Shift-drag or right-drag to move, and use the wheel to zoom.",
      ],
    ] as const)
      it(`tells ${coarse ? "a touch screen" : "a mouse"} how to turn it, inline and in the full window`, async () => {
        pointing(coarse);
        await drawn();
        expect(screen.getByText(inline)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        expect(within(screen.getByRole("dialog")).getByText(full)).toBeTruthy();
        expect(screen.queryByText(inline)).toBeNull();
      });
  });

  describe("the zoom and turn buttons (plan 105)", () => {
    const props = {
      view: view("fire"),
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const drawn = async (element = <Tablet3D {...props} />) => {
      stub.on = true;
      render(element);
      await waitFor(() => expect(screen.queryByText(/…$/)).toBeNull());
    };
    /** The two pairs in a row, each a named group of named buttons. */
    const pairs = (row: HTMLElement, names: Record<string, string[]>) =>
      Object.entries(names).map(([group, buttons]) => {
        const pair = within(row).getByRole("group", { name: group });
        const each = within(pair).getAllByRole("button");
        expect(each.map((button) => button.getAttribute("aria-label"))).toEqual(
          buttons,
        );
        // Titled as named, for a mouse's hover; the icons unread.
        for (const button of each) {
          expect(button.title).toBe(button.getAttribute("aria-label"));
          expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
            "true",
          );
        }
        return pair;
      });
    const english = {
      Zoom: ["Zoom out", "Zoom in"],
      Turn: ["Turn anticlockwise", "Turn clockwise"],
    };
    // The Hebrew interface sets the document's direction.
    afterEach(() => {
      document.documentElement.removeAttribute("dir");
      document.documentElement.removeAttribute("lang");
    });

    it("step the view inline, a frame a press, and undo each other", async () => {
      await drawn();
      const row = screen.getByRole("button", { name: "Reset" })
        .parentElement as HTMLElement;
      pairs(row, english);
      for (const name of ["Reset", "Full screen"]) {
        const action = within(row).getByRole("button", { name });
        expect(action.title).toBe(name);
        expect(action.getAttribute("aria-label")).toBe(name);
        expect(action.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
          "true",
        );
      }
      // Under the view, not in it, after Reset and Full screen.
      const view3d = screen.getByRole("group", { name: props.label });
      expect(view3d.contains(row)).toBe(false);
      const camera = stub.camera as PerspectiveCamera;
      const home = camera.position.clone();
      for (const [name, back] of [
        ["Zoom in", "Zoom out"],
        ["Turn anticlockwise", "Turn clockwise"],
      ]) {
        stub.invalidate.mockClear();
        fireEvent.click(screen.getByRole("button", { name }));
        expect(stub.invalidate).toHaveBeenCalledTimes(1);
        expect(camera.position.distanceTo(home)).toBeGreaterThan(0.1);
        fireEvent.click(screen.getByRole("button", { name: back }));
        expect(camera.position.distanceTo(home)).toBeLessThan(1e-9);
      }
    });

    it("each step as its key does, each turn arrow going the tablet's way", async () => {
      // Q turns the viewer left, so the tablet clockwise (plan 109).
      await drawn();
      const view3d = screen.getByRole("group", { name: props.label });
      const camera = stub.camera as PerspectiveCamera;
      for (const [name, code, key] of [
        ["Turn clockwise", "KeyQ", "q"],
        ["Turn anticlockwise", "KeyE", "e"],
        ["Zoom in", "Equal", "+"],
        ["Zoom out", "Minus", "-"],
      ]) {
        fireEvent.click(screen.getByRole("button", { name }));
        const byButton = camera.position.clone();
        fireEvent.keyDown(view3d, { key: "0" });
        fireEvent.keyDown(view3d, { code, key });
        fireEvent.keyUp(view3d, { code, key });
        expect(camera.position.distanceTo(byButton)).toBeLessThan(1e-9);
        fireEvent.keyDown(view3d, { key: "0" });
      }
      // Turning clockwise, seen from above, moves the near edge left: its
      // arrow runs with the clock, from 3 o'clock (a sweep of 1); the
      // anticlockwise arrow from 9 (a sweep of 0).
      const arrow = (name: string) =>
        screen
          .getByRole("button", { name })
          .querySelector("path")
          ?.getAttribute("d");
      expect(arrow("Turn clockwise")).toMatch(/^M19 13a7 7 0 1 1/);
      expect(arrow("Turn anticlockwise")).toMatch(/^M5 13a7 7 0 1 0/);
      fireEvent.click(screen.getByRole("button", { name: "Turn clockwise" }));
      const nearEdge = new Vector3(0, 0, 6.5).project(camera);
      expect(nearEdge.x).toBeLessThan(0);
    });

    it("sit in the full window's row above the tablet, its hint below, nothing over it", async () => {
      await drawn();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const window3d = screen.getByRole("dialog", { name: props.label });
      const view3d = within(window3d).getByRole("group", { name: props.label });
      expect(view3d.querySelector("canvas")).toBe(stub.canvas);
      // The tablet's box holds the canvas alone.
      expect(view3d.children).toHaveLength(1);
      const reset = within(window3d).getByRole("button", { name: "Reset" });
      const row = reset.parentElement as HTMLElement;
      pairs(row, english);
      // Reset and Close first, as Reset and Full screen are inline.
      expect(
        within(row)
          .getAllByRole("button")
          .slice(0, 2)
          .map((button) => button.textContent),
      ).toEqual(["Reset", "Close"]);
      const hint = within(window3d).getByText(
        "Drag to turn the tablet, Shift-drag or right-drag to move, and use the wheel to zoom.",
      );
      const before = Node.DOCUMENT_POSITION_PRECEDING;
      expect(view3d.compareDocumentPosition(row) & before).toBeTruthy();
      expect(hint.compareDocumentPosition(view3d) & before).toBeTruthy();
      expect(view3d.contains(hint)).toBe(false);
      // Its buttons step the view there too.
      const camera = stub.camera as PerspectiveCamera;
      const home = camera.position.clone();
      fireEvent.click(
        within(row).getByRole("button", { name: "Turn clockwise" }),
      );
      expect(camera.position.distanceTo(home)).toBeGreaterThan(0.1);
    });

    it("are named in Hebrew, the turn pair in the same order as in English", async () => {
      await drawn(
        <LocaleProvider locale="he" messages={hebrew}>
          <Tablet3D {...props} />
        </LocaleProvider>,
      );
      const row = screen.getByRole("button", { name: "איפוס" })
        .parentElement as HTMLElement;
      const [zoom, turn] = pairs(row, {
        זום: ["התרחקות", "התקרבות"],
        סיבוב: ["סיבוב נגד כיוון השעון", "סיבוב בכיוון השעון"],
      });
      // Right to left, the zoom pair follows the page; the turn pair
      // keeps its physical order, anticlockwise on the left.
      expect(zoom.hasAttribute("dir")).toBe(false);
      expect(turn.getAttribute("dir")).toBe("ltr");
    });
  });

  describe("moving across the tablet (plan 106)", () => {
    const props = {
      view: view("fire"),
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const drawn = async (ui: React.ReactElement = <Tablet3D {...props} />) => {
      stub.on = true;
      render(ui);
      await waitFor(() => expect(stub.invalidate).toHaveBeenCalled());
      return {
        view3d: screen.getAllByRole("group", { hidden: true })[0],
        canvas: stub.canvas as HTMLCanvasElement,
      };
    };
    const menu = (on: Element) => {
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
      });
      on.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const mouse = (canvas: Element, type: string, x: number, buttons = 2) =>
      fireEvent(
        canvas,
        new PointerEvent(type, {
          pointerType: "mouse",
          pointerId: 1,
          button: 2,
          buttons,
          bubbles: true,
          clientX: x,
          clientY: 100,
        }),
      );

    it("keeps a mouse's menu off the canvas, not the keyboard's on the view, and swallows a right-drag's once", async () => {
      const { view3d, canvas } = await drawn();
      view3d.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 200, height: 200 }) as DOMRect;
      mouse(canvas, "pointerdown", 100);
      expect(menu(canvas)).toBe(true);
      mouse(canvas, "pointerup", 100, 0);
      // The menu key or Shift+F10 opens it on the focused view itself.
      view3d.focus();
      expect(menu(view3d)).toBe(false);
      // A right-drag moves the view, and its release's menu is not shown.
      const camera = stub.camera as PerspectiveCamera;
      const before = camera.position.clone();
      mouse(canvas, "pointerdown", 100);
      mouse(canvas, "pointermove", 140);
      mouse(canvas, "pointerup", 140, 0);
      expect(camera.position.distanceTo(before)).toBeGreaterThan(0.1);
      expect(menu(document.body)).toBe(true);
      expect(menu(document.body)).toBe(false);
    });

    it("moves by the keys where W, A, S and D sit, says so, and leaves Ctrl with W to the browser", async () => {
      const { view3d } = await drawn();
      expect(
        document.getElementById(
          view3d.getAttribute("aria-describedby") as string,
        )?.textContent,
      ).toBe(
        "The keys where W, A, S and D sit on an English keyboard, or the arrows, move across the tablet; those where Q and E sit turn the view, and R and F tilt it; + and − zoom. Press a key for one step, or hold it to keep going. 0 resets the view, and in full screen Esc leaves it. Press ? to see the keys.",
      );
      const camera = stub.camera as PerspectiveCamera;
      const before = camera.position.clone();
      stub.invalidate.mockClear();
      // AZERTY's Z, where W sits.
      expect(fireEvent.keyDown(view3d, { code: "KeyW", key: "z" })).toBe(false);
      fireEvent.keyUp(view3d, { code: "KeyW", key: "z" });
      expect(stub.invalidate).toHaveBeenCalledTimes(1);
      expect(camera.position.z).toBeLessThan(before.z - 0.1);
      expect(
        fireEvent.keyDown(view3d, { code: "KeyW", key: "w", ctrlKey: true }),
      ).toBe(true);
      expect(stub.invalidate).toHaveBeenCalledTimes(1);
    });

    it("names the moving keys by where they sit in Hebrew, and the moving drag", async () => {
      const { view3d } = await drawn(
        <LocaleProvider locale="he" messages={hebrew}>
          <Tablet3D {...props} />
        </LocaleProvider>,
      );
      const keys = document.getElementById(
        view3d.getAttribute("aria-describedby") as string,
      )?.textContent;
      expect(keys).toContain("המקשים שבמקום W, A, S ו־D במקלדת אנגלית");
      expect(keys).toContain("מסובבים את המבט");
      expect(
        screen.getByText(/גררו עם Shift או בלחצן הימני כדי לנוע על פניו/),
      ).toBeTruthy();
    });
  });

  describe("held keys and buttons (plan 107)", () => {
    const props = {
      view: view("fire"),
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const drawn = async () => {
      stub.on = true;
      render(<Tablet3D {...props} />);
      await waitFor(() => expect(screen.queryByText(/…$/)).toBeNull());
      return screen.getByRole("group", { name: props.label });
    };
    /** Frames passing, as the viewer ticks them, for `seconds`. */
    const frames = (seconds: number) => {
      for (let frame = 0; frame < Math.round(seconds * 60); frame += 1)
        stub.tick?.(1 / 60);
    };
    const camera = () => (stub.camera as PerspectiveCamera).position.clone();
    const button = (name: string) => screen.getByRole("button", { name });
    const press = (on: Element, pointerType = "mouse") =>
      fireEvent.pointerDown(on, {
        pointerType,
        isPrimary: true,
        button: 0,
        pointerId: 1,
      });
    /** The camera after one tap's step of a button, from home. */
    const stepped = (name: string) => {
      fireEvent.keyDown(screen.getByRole("group", { name: props.label }), {
        key: "0",
      });
      fireEvent.click(button(name));
      const after = camera();
      fireEvent.keyDown(screen.getByRole("group", { name: props.label }), {
        key: "0",
      });
      return after;
    };

    it("steps a button's tap, glides its hold, and swallows the click its release brings", async () => {
      await drawn();
      const tap = stepped("Zoom in");
      const home = camera();
      // A tap: down, up and the click within the delay is the step.
      press(button("Zoom in"));
      expect(stub.animate).toHaveBeenCalled();
      frames(0.2);
      expect(camera().distanceTo(home)).toBeLessThan(1e-9);
      fireEvent.pointerUp(button("Zoom in"), { pointerId: 1 });
      fireEvent.click(button("Zoom in"));
      expect(camera().distanceTo(tap)).toBeLessThan(1e-9);
      // A hold glides on, and its click steps nothing.
      press(button("Zoom in"));
      frames(1);
      fireEvent.pointerUp(button("Zoom in"), { pointerId: 1 });
      frames(0.5);
      const glided = camera();
      expect(glided.distanceTo(home)).toBeGreaterThan(2 * tap.distanceTo(home));
      fireEvent.click(button("Zoom in"));
      expect(camera().distanceTo(glided)).toBeLessThan(1e-9);
      // The next click, a screen reader's with no press, steps.
      fireEvent.click(button("Zoom in"));
      expect(camera().distanceTo(glided)).toBeGreaterThan(0.01);
    });

    it("lets a held button go when its pointer is cancelled or leaves, and steps Enter's click after", async () => {
      await drawn();
      for (const end of ["pointerCancel", "pointerLeave"] as const) {
        fireEvent.keyDown(screen.getByRole("group", { name: props.label }), {
          key: "0",
        });
        press(button("Turn clockwise"), "touch");
        frames(1);
        fireEvent[end](button("Turn clockwise"), { pointerId: 1 });
        frames(0.5);
        const stopped = camera();
        frames(1);
        expect(camera().distanceTo(stopped), end).toBe(0);
        expect(stub.tick?.(1 / 60), end).toBe(false);
        // No click came; the keyboard's next one steps.
        fireEvent.keyDown(button("Turn clockwise"), { key: "Enter" });
        fireEvent.click(button("Turn clockwise"));
        expect(camera().distanceTo(stopped), end).toBeGreaterThan(0.01);
      }
    });

    it("glides a button pressed while another has the focus, whose blur comes after the press", async () => {
      await drawn();
      const home = camera();
      const tap = stepped("Zoom in");
      // Chromium's order: pointerdown on the new button, then the old
      // one's blur, then the new one's focus.
      button("Zoom out").focus();
      press(button("Zoom in"));
      fireEvent.blur(button("Zoom out"));
      button("Zoom in").focus();
      frames(1);
      // Further than a tap's step: it glided, though no click has come.
      expect(camera().distanceTo(home)).toBeGreaterThan(
        1.5 * tap.distanceTo(home),
      );
      fireEvent.pointerUp(button("Zoom in"), { pointerId: 1 });
      frames(0.5);
      const glided = camera();
      fireEvent.click(button("Zoom in"));
      expect(camera().distanceTo(glided)).toBeLessThan(1e-9);
    });

    it("swallows no click after a hold whose pointer left and came up elsewhere", async () => {
      await drawn();
      press(button("Zoom in"));
      frames(1);
      fireEvent.pointerLeave(button("Zoom in"), { pointerId: 1 });
      fireEvent.pointerUp(document.body, { pointerId: 1 });
      frames(0.5);
      const stopped = camera();
      // A screen reader's click, no press or key before it, steps.
      fireEvent.click(button("Zoom in"));
      expect(camera().distanceTo(stopped)).toBeGreaterThan(0.01);
    });

    it("keeps a touch's long press on the buttons from opening a menu, not a mouse's", async () => {
      await drawn();
      const menu = () => {
        const event = new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
        });
        button("Zoom out").dispatchEvent(event);
        return event.defaultPrevented;
      };
      press(button("Zoom out"), "touch");
      expect(menu()).toBe(true);
      fireEvent.pointerUp(button("Zoom out"), { pointerId: 1 });
      press(button("Zoom out"));
      expect(menu()).toBe(false);
    });

    it("stops a held key when ? opens the keys' dialog, whose keys do not reach the view (plan 110)", async () => {
      const view3d = await drawn();
      view3d.focus();
      const home = camera();
      fireEvent.keyDown(view3d, { code: "KeyW", key: "w" });
      frames(1);
      expect(camera().distanceTo(home)).toBeGreaterThan(3);
      fireEvent.keyDown(view3d, { code: "Slash", key: "?", shiftKey: true });
      const dialog = await screen.findByRole("dialog", { name: "Keys" });
      expect(dialog.contains(document.activeElement)).toBe(true);
      frames(0.5);
      const stopped = camera();
      frames(1);
      expect(camera().distanceTo(stopped)).toBe(0);
      // W, + and 0 typed in the dialog move nothing.
      for (const key of [
        { code: "KeyW", key: "w" },
        { code: "Equal", key: "+" },
        { code: "Digit0", key: "0" },
      ])
        fireEvent.keyDown(document.activeElement as Element, key);
      frames(1);
      expect(camera().distanceTo(stopped)).toBe(0);
    });

    it("glides a held key, and lets it go when the view loses the focus", async () => {
      const view3d = await drawn();
      view3d.focus();
      const home = camera();
      fireEvent.keyDown(view3d, { code: "KeyW", key: "w" });
      frames(1);
      const going = camera();
      expect(going.distanceTo(home)).toBeGreaterThan(3);
      fireEvent.blur(view3d);
      frames(0.5);
      const stopped = camera();
      frames(1);
      expect(camera().distanceTo(stopped)).toBe(0);
      // Its release, wherever it lands, is heard.
      fireEvent.keyDown(view3d, { code: "KeyA", key: "a" });
      frames(1);
      fireEvent.keyUp(document.body, { code: "KeyA", key: "a" });
      frames(0.5);
      const released = camera();
      frames(1);
      expect(camera().distanceTo(released)).toBe(0);
    });
  });

  describe("the keys' dialog (plan 110)", () => {
    // The full window's dialog code, fetched once, as above.
    beforeAll(async () => {
      render(
        <FullWindow open label="preload" onClose={() => {}}>
          <div />
        </FullWindow>,
      );
      await screen.findByRole("dialog", { name: "preload" });
      cleanup();
    });
    const props = {
      view: view("fire"),
      mirrorReversed: true,
      label: "The Fire tablet as pyramids, in 3D",
      unavailable: vi.fn(),
    };
    const drawn = async (ui = <Tablet3D {...props} />) => {
      stub.on = true;
      render(ui);
      await waitFor(() => expect(screen.queryByText(/…$/)).toBeNull());
      return screen.getByRole("group", { name: props.label });
    };
    const keys = (name = "Keys") => screen.queryByRole("dialog", { name });
    const opened = async (name = "Keys") =>
      screen.findByRole("dialog", { name });
    const windowed = () => screen.queryByRole("dialog", { name: props.label });
    const focused = () => document.activeElement as HTMLElement;
    /** "?" as US English and Hebrew type it (Shift with /), and German (Shift with ß). */
    const QUESTION = [
      { key: "?", code: "Slash", shiftKey: true },
      { key: "?", code: "Minus", shiftKey: true },
    ];
    /** The browser's full screen, as the full window's tests offer it. */
    let screenElement: Element | null = null;
    const offer = () => {
      Object.defineProperty(document, "fullscreenEnabled", {
        configurable: true,
        get: () => true,
      });
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => screenElement,
      });
      document.exitFullscreen = async () => {
        screenElement = null;
      };
      HTMLElement.prototype.requestFullscreen = async function (this: Element) {
        screenElement = this;
      };
    };
    afterEach(() => {
      window.history.replaceState(null, "", "/");
      screenElement = null;
      for (const name of [
        "fullscreenEnabled",
        "fullscreenElement",
        "exitFullscreen",
      ])
        Reflect.deleteProperty(document, name);
      Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
      document.documentElement.removeAttribute("dir");
      document.documentElement.removeAttribute("lang");
    });

    it("opens on ?, whichever key makes it, once however long it is held, and closes on ? again, the focus back on the view", async () => {
      const view3d = await drawn();
      for (const press of QUESTION) {
        view3d.focus();
        // A repeat alone, its press gone elsewhere, opens nothing.
        fireEvent.keyDown(view3d, { ...press, repeat: true });
        expect(keys()).toBeNull();
        expect(fireEvent.keyDown(view3d, press)).toBe(false);
        const dialog = await opened();
        expect(dialog.contains(focused())).toBe(true);
        // Held, its repeats come to the dialog and leave it open.
        fireEvent.keyDown(focused(), { ...press, repeat: true });
        expect(keys()).not.toBeNull();
        fireEvent.keyDown(focused(), press);
        await waitFor(() => expect(keys()).toBeNull());
        expect(focused()).toBe(view3d);
      }
      // Ctrl and ⌘ with it are the browser's.
      for (const modifier of ["ctrlKey", "metaKey"])
        expect(
          fireEvent.keyDown(view3d, { ...QUESTION[0], [modifier]: true }),
        ).toBe(true);
      await act(async () => {});
      expect(keys()).toBeNull();
    });

    it("closes on Esc and on Close, and opens from the hint's ? button, the focus going back to it", async () => {
      const view3d = await drawn();
      view3d.focus();
      fireEvent.keyDown(view3d, QUESTION[0]);
      fireEvent.keyDown(await opened(), { key: "Escape" });
      await waitFor(() => expect(keys()).toBeNull());
      expect(focused()).toBe(view3d);
      // A click that does not focus the button, as Safari's.
      const button = screen.getByRole("button", { name: "Show the keys (?)" });
      expect(button.textContent).toBe("?");
      expect(button.getAttribute("aria-haspopup")).toBe("dialog");
      expect(button.closest("p")?.textContent).toMatch(/ Keys: press \?$/);
      fireEvent.click(button);
      const dialog = await opened();
      fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(keys()).toBeNull());
      expect(focused()).toBe(button);
    });

    it("opens inside the full window, and Esc closes it alone, the focus back on the window's view", async () => {
      await drawn();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const back = vi
        .spyOn(window.history, "back")
        .mockImplementation(() => {});
      const window3d = windowed() as HTMLElement;
      const inside = within(window3d).getByRole("group", { name: props.label });
      expect(focused()).toBe(inside);
      fireEvent.keyDown(inside, QUESTION[0]);
      const dialog = await opened();
      // In the window's paper, which the browser's full screen shows.
      expect(window3d.contains(dialog)).toBe(true);
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(keys()).toBeNull());
      expect(windowed()).toBe(window3d);
      expect(back).not.toHaveBeenCalled();
      expect(focused()).toBe(inside);
      // The window's own hint has the button too.
      const button = within(window3d).getByRole("button", {
        name: "Show the keys (?)",
      });
      fireEvent.click(button);
      expect(window3d.contains(await opened())).toBe(true);
      fireEvent.click(
        within(keys() as HTMLElement).getByRole("button", { name: "Close" }),
      );
      await waitFor(() => expect(keys()).toBeNull());
      expect(focused()).toBe(button);
      expect(windowed()).toBe(window3d);
    });

    it("closes alone when the browser takes Esc to leave its full screen, or gives it the Esc too, the window staying", async () => {
      offer();
      await drawn();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const back = vi
        .spyOn(window.history, "back")
        .mockImplementation(() => {});
      const window3d = windowed() as HTMLElement;
      expect(screenElement).not.toBeNull();
      const inside = within(window3d).getByRole("group", { name: props.label });
      const leave = () =>
        act(async () => {
          screenElement = null;
          document.dispatchEvent(new Event("fullscreenchange"));
        });
      // The browser takes the Esc: only its leaving comes.
      fireEvent.keyDown(inside, QUESTION[0]);
      await opened();
      await leave();
      await waitFor(() => expect(keys()).toBeNull());
      expect(windowed()).toBe(window3d);
      expect(back).not.toHaveBeenCalled();
      expect(focused()).toBe(inside);
      // The browser gives the dialog the Esc and leaves after it.
      screenElement = window3d;
      fireEvent.keyDown(inside, QUESTION[0]);
      fireEvent.keyDown(await opened(), { key: "Escape" });
      await waitFor(() => expect(keys()).toBeNull());
      await leave();
      expect(windowed()).toBe(window3d);
      expect(back).not.toHaveBeenCalled();
      // A leaving later than a second after it closes the window again.
      screenElement = window3d;
      const now = performance.now();
      vi.spyOn(performance, "now").mockReturnValue(now + 1500);
      await leave();
      expect(back).toHaveBeenCalledTimes(1);
    });

    for (const [how, shut] of [
      ["?", (dialog: HTMLElement) => fireEvent.keyDown(dialog, QUESTION[0])],
      [
        "Close",
        (dialog: HTMLElement) =>
          fireEvent.click(
            within(dialog).getByRole("button", { name: "Close" }),
          ),
      ],
    ] as const)
      it(`closes the window for a leaving just after ${how} closed the dialog, as only Esc's is kept`, async () => {
        offer();
        await drawn();
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        const back = vi
          .spyOn(window.history, "back")
          .mockImplementation(() => {});
        const inside = within(windowed() as HTMLElement).getByRole("group", {
          name: props.label,
        });
        fireEvent.keyDown(inside, QUESTION[0]);
        shut(await opened());
        await waitFor(() => expect(keys()).toBeNull());
        // At once after: the reader's own Esc, leaving the full screen.
        await act(async () => {
          screenElement = null;
          document.dispatchEvent(new Event("fullscreenchange"));
        });
        expect(back).toHaveBeenCalledTimes(1);
      });

    it("goes with the window when Back closes it", async () => {
      await drawn();
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const inside = within(windowed() as HTMLElement).getByRole("group", {
        name: props.label,
      });
      fireEvent.keyDown(inside, QUESTION[0]);
      await opened();
      act(() => {
        window.history.replaceState({}, "", "/");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      await waitFor(() => expect(windowed()).toBeNull());
      expect(keys()).toBeNull();
      expect(focused()).toBe(
        screen.getByRole("button", { name: "Full screen" }),
      );
    });

    it("mentions ? after the hint, inline and in the window, left out by CSS where the only pointer is coarse", async () => {
      await drawn();
      const inline = screen.getByRole("button", { name: "Show the keys (?)" });
      const mention = inline.closest("span") as HTMLElement;
      expect(mention.textContent).toBe("Keys: press ?");
      // One line whatever the pointer: CSS leaves the mention out.
      const css = readFileSync(
        path.resolve("src/ui/view3d/view3d.module.css"),
        "utf8",
      );
      const name = mention.className.split(" ")[0];
      expect(name).toMatch(/view3dKeysHint/);
      expect(css).toContain(
        "@media (pointer: coarse) {\n  .view3dKeysHint {\n    display: none;\n  }\n}",
      );
      expect(css).toContain(
        "@media (pointer: coarse) and (any-pointer: fine) {\n  .view3dKeysHint {\n    display: inline;\n  }\n}",
      );
      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      const window3d = windowed() as HTMLElement;
      expect(
        within(window3d)
          .getByRole("button", { name: "Show the keys (?)" })
          .closest("span")?.textContent,
      ).toBe("Keys: press ?");
    });

    it("names in the view's description every letter key the view reads", async () => {
      const view3d = await drawn();
      const described = document.getElementById(
        view3d.getAttribute("aria-describedby") as string,
      )?.textContent as string;
      const letters = Object.keys(PLACES)
        .filter((code) => code.startsWith("Key"))
        .map((code) => code.slice(3));
      expect(letters.sort()).toEqual(["A", "D", "E", "F", "Q", "R", "S", "W"]);
      for (const letter of letters)
        expect(described, letter).toMatch(new RegExp(`\\b${letter}\\b`));
      for (const key of [
        ...Object.keys(ZOOMS).filter((k) => k !== "=" && k !== "-"),
        "0",
        "Esc",
        "arrows",
      ])
        expect(described, key).toContain(key);
    });

    it("is in Hebrew, its button and the view's description too", async () => {
      const view3d = await drawn(
        <LocaleProvider locale="he" messages={hebrew}>
          <Tablet3D {...props} />
        </LocaleProvider>,
      );
      expect(
        document.getElementById(
          view3d.getAttribute("aria-describedby") as string,
        )?.textContent,
      ).toMatch(/ הקישו \? כדי לראות את המקשים\.$/);
      const button = screen.getByRole("button", { name: "הצגת המקשים (?)" });
      expect(button.closest("p")?.textContent).toMatch(/מקשים: הקישו \?$/);
      view3d.focus();
      fireEvent.keyDown(view3d, QUESTION[0]);
      expect((await opened("מקשים")).textContent).toContain(
        "תנועה על פני הלוח",
      );
    });
  });
});
