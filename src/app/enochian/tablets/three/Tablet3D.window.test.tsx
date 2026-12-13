// @vitest-environment jsdom
/**
 * The full window while its dialog's code is still on its way (plan 104):
 * in a file of its own, so that the lazy dialog starts unloaded, and its
 * chunk is held, failed or let through as each test asks.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import enochianTablets, { tabletVersion } from "magick-data/enochian/tablets";
import type { PerspectiveCamera, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pyramidSides } from "../pyramidSides";
import { MARKS_SHEET_ENOCHIAN_LAYER } from "./marksSheet.generated";

// The dialog's chunk: held until a test lets it through, or failing as
// many times as asked; each import of it is counted.
const chunk = vi.hoisted(() => ({
  imports: 0,
  failures: 0,
  held: Promise.resolve() as Promise<unknown>,
}));
// The keys' dialog's chunk (plan 110): counted, and failing as asked.
const keysChunk = vi.hoisted(() => ({
  imports: 0,
  failures: 0,
  held: Promise.resolve() as Promise<unknown>,
}));
vi.mock("@/ui/view3d/fullWindowDialog", async (original) => {
  const { importDialog, importKeys } =
    await original<typeof import("@/ui/view3d/fullWindowDialog")>();
  return {
    importKeys: async () => {
      keysChunk.imports += 1;
      await keysChunk.held;
      if (keysChunk.failures > 0) {
        keysChunk.failures -= 1;
        throw new Error("Loading chunk failed");
      }
      return importKeys();
    },
    importDialog: async () => {
      chunk.imports += 1;
      await chunk.held;
      if (chunk.failures > 0) {
        chunk.failures -= 1;
        throw new Error("Loading chunk failed");
      }
      return importDialog();
    },
  };
});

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
  dispose: vi.fn(),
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
      return {
        renderer: stub.renderer,
        frames: 0,
        invalidate: () => {
          stub.invalidate();
          if (stub.drawsOnInvalidate) setTimeout(stub.frame);
        },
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

const props = {
  mirrorReversed: true,
  label: "The Fire tablet as pyramids, in 3D",
  unavailable: () => {},
};
const fullButton = () =>
  screen.getByRole("button", { name: "Full screen", hidden: true });
const dialog = () => screen.queryByRole("dialog", { name: props.label });
const entries = () => Boolean(window.history.state?.tablet3dFull);
/**
 * Drawn, its dialog's chunk held until `release()`: the view and its
 * window's module loaded afresh, so that no earlier test's dialog has come.
 */
async function drawnWithHeldChunk() {
  vi.resetModules();
  const { default: Tablet3D } = await import("./Tablet3D");
  let release = () => {};
  chunk.held = new Promise<void>((resolve) => {
    release = resolve;
  });
  stub.on = true;
  render(
    <Tablet3D
      view={view("fire")}
      sides={pyramidSides(view("fire"))}
      {...props}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Loading the 3D view…")).toBeNull(),
  );
  return () => act(async () => release());
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  stub.on = false;
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "fullscreenEnabled");
  Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
});

describe("the full window before its code has come (plan 104)", () => {
  it("adds one entry for any number of presses, says it is busy, and asks for the full screen once its box is there", async () => {
    const release = await drawnWithHeldChunk();
    const request = vi.fn(async () => {});
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      get: () => true,
    });
    HTMLElement.prototype.requestFullscreen = request;
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(fullButton());
    fireEvent.click(fullButton());
    expect(push).toHaveBeenCalledTimes(1);
    expect(entries()).toBe(true);
    expect(fullButton().getAttribute("aria-busy")).toBe("true");
    expect(dialog()).toBeNull();
    expect(request).not.toHaveBeenCalled();
    await release();
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(request).toHaveBeenCalledTimes(1);
    expect(fullButton().getAttribute("aria-busy")).toBe("false");
    // Asked for once: Back and Forward to the window ask for no more.
    act(() => {
      window.history.replaceState({}, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(dialog()).toBeNull());
    act(() => {
      window.history.replaceState({ tablet3dFull: true }, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("stays closed if Back lands while its code is coming", async () => {
    const release = await drawnWithHeldChunk();
    fireEvent.click(fullButton());
    act(() => {
      window.history.replaceState({}, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await release();
    await act(async () => {});
    expect(dialog()).toBeNull();
    expect(fullButton().getAttribute("aria-busy")).toBe("false");
  });

  it("closes if its code fails, and fetches it again on the next press", async () => {
    const release = await drawnWithHeldChunk();
    chunk.failures = 1;
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Back lands on the page's entry, as the browser's would.
    vi.spyOn(window.history, "back").mockImplementation(() => {
      window.history.replaceState({}, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const before = chunk.imports;
    fireEvent.click(fullButton());
    await release();
    await waitFor(() => expect(entries()).toBe(false));
    expect(dialog()).toBeNull();
    expect(fullButton().getAttribute("aria-busy")).toBe("false");
    fireEvent.click(fullButton());
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(chunk.imports).toBe(before + 2);
  });
});

describe("Full screen while its window's code comes (plan 106, design 10)", () => {
  it("fetches the code on a press, not as the pointer passes, and draws the window at once in the click after", async () => {
    const release = await drawnWithHeldChunk();
    const before = chunk.imports;
    fireEvent.pointerEnter(fullButton());
    fireEvent.pointerOver(fullButton());
    expect(chunk.imports).toBe(before);
    fireEvent.pointerDown(fullButton());
    expect(chunk.imports).toBe(before + 1);
    await release();
    const request = vi.fn(async () => {});
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      get: () => true,
    });
    HTMLElement.prototype.requestFullscreen = request;
    // The loaded dialog, chosen as the window opens: drawn in the click
    // itself, and the browser's full screen asked for there.
    fireEvent.click(fullButton());
    expect(dialog()).not.toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(chunk.imports).toBe(before + 1);
  });

  it("says politely that it is opening, and is marked disabled, while the code comes", async () => {
    const release = await drawnWithHeldChunk();
    const status = screen.getByRole("status", { hidden: true });
    expect(status.textContent).toBe("");
    expect(fullButton().hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(fullButton());
    expect(status.textContent).toBe("Opening the full screen…");
    expect(fullButton().getAttribute("aria-disabled")).toBe("true");
    await release();
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(status.textContent).toBe("");
    expect(fullButton().hasAttribute("aria-disabled")).toBe(false);
  });
});

describe("the keys' dialog's code (plan 110)", () => {
  it("is fetched as its button is pressed, not as the pointer passes, and again after a failure", async () => {
    const release = await drawnWithHeldChunk();
    await release();
    const before = keysChunk.imports;
    const button = screen.getByRole("button", { name: "Show the keys (?)" });
    fireEvent.pointerOver(button);
    expect(keysChunk.imports).toBe(before);
    // The press's fetch and the click's fail.
    keysChunk.failures = 2;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fireEvent.pointerDown(button);
    expect(keysChunk.imports).toBe(before + 1);
    // The dialog closes again, and the next click fetches afresh.
    fireEvent.click(button);
    await waitFor(() => expect(keysChunk.imports).toBe(before + 2));
    // Its failure lands after React's pause for a suspended tree.
    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole("dialog", { name: "Keys" })).not.toBeNull();
    // The focus given back to the button fetched once more, then the click.
    expect(keysChunk.imports).toBe(before + 4);
  });
});

describe("the keys' dialog while its code comes (plan 110)", () => {
  it("takes a second ? as nothing more, and gives the focus to the window's view if the window opened meanwhile", async () => {
    const release = await drawnWithHeldChunk();
    await release();
    let arrive = () => {};
    keysChunk.held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const before = keysChunk.imports;
    const inline = screen.getByRole("group", { name: props.label });
    inline.focus();
    const question = { key: "?", code: "Slash", shiftKey: true };
    fireEvent.keyDown(inline, question);
    fireEvent.keyDown(inline, question);
    await act(async () => {});
    expect(keysChunk.imports).toBe(before + 1);
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    // The full window opens before the dialog's code comes.
    fireEvent.click(fullButton());
    await waitFor(() => expect(dialog()).not.toBeNull());
    const window3d = dialog() as HTMLElement;
    const inside = within(window3d).getByRole("group", { name: props.label });
    await act(async () => arrive());
    const keys = await screen.findByRole("dialog", { name: "Keys" });
    expect(window3d.contains(keys)).toBe(true);
    expect(keysChunk.imports).toBe(before + 1);
    fireEvent.click(within(keys).getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull(),
    );
    expect(document.activeElement).toBe(inside);
    keysChunk.held = Promise.resolve();
  });
});
