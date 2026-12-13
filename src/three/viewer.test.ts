// @vitest-environment jsdom
import {
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createViewer,
  LONGEST_FRAME,
  MAX_PIXEL_RATIO,
  roomEnvironment,
} from "./viewer";

// No GPU here: the environment's prefiltering is replaced, and the rest
// runs against a stub renderer.
const pmrem = vi.hoisted(() => ({ made: 0, disposed: 0 }));
vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  class PMREMGenerator {
    constructor() {
      pmrem.made += 1;
    }
    fromScene() {
      return new three.WebGLRenderTarget();
    }
    dispose() {
      pmrem.disposed += 1;
    }
  }
  return { ...three, PMREMGenerator };
});

/** A `ResizeObserver` for jsdom, which has none, that a test can fire. */
class Observer {
  static all: Observer[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(readonly callback: () => void) {
    Observer.all.push(this);
  }
  unobserved: Element[] = [];
  observe(element: Element) {
    this.observed.push(element);
  }
  unobserve(element: Element) {
    this.unobserved.push(element);
  }
  disconnect() {
    this.disconnected = true;
  }
  fire() {
    this.callback();
  }
}

/**
 * A renderer that records its calls; `tick` runs the animation loop once,
 * at a frame's time in milliseconds where it is given one.
 */
function stubRenderer() {
  let loop: ((time?: number, frame?: XRFrame) => void) | null = null;
  const renderer = {
    domElement: document.createElement("canvas"),
    setClearColor: vi.fn(),
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
    setAnimationLoop: vi.fn(
      (callback: ((time?: number, frame?: XRFrame) => void) | null) => {
        loop = callback;
      },
    ),
  };
  return {
    renderer,
    make: () => renderer as unknown as WebGLRenderer,
    tick: (time?: number, frame?: XRFrame) => loop?.(time, frame),
    get looping() {
      return loop !== null;
    },
  };
}

function setUp(tick?: (dt: number) => boolean) {
  const box = document.createElement("div");
  document.body.append(box);
  box.getBoundingClientRect = () => ({ width: 300, height: 200 }) as DOMRect;
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const stub = stubRenderer();
  const targets: WebGLRenderTarget[] = [];
  const environment = vi.fn(() => {
    const target = new WebGLRenderTarget();
    targets.push(target);
    return target;
  });
  const resized = vi.fn();
  const drawn = vi.fn();
  const viewer = createViewer(box, {
    scene,
    camera,
    environment,
    resized,
    drawn,
    tick,
    renderer: stub.make,
  });
  return {
    box,
    scene,
    camera,
    stub,
    targets,
    environment,
    resized,
    drawn,
    viewer,
  };
}

beforeEach(() => {
  Observer.all = [];
  vi.stubGlobal("ResizeObserver", Observer);
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the viewer (plan 101, invariant 5)", () => {
  it("puts a transparent, full-size canvas in its box", () => {
    const { box, stub } = setUp();
    const canvas = stub.renderer.domElement;
    expect(canvas.parentElement).toBe(box);
    expect(canvas.style.width).toBe("100%");
    expect(canvas.style.height).toBe("100%");
    expect(stub.renderer.setClearColor).toHaveBeenCalledWith(0x000000, 0);
  });

  it("renders every headset frame even when the previous camera matrix is unchanged", () => {
    const { stub, viewer } = setUp();
    viewer.animate();
    stub.tick(10, {} as XRFrame);
    stub.tick(21, {} as XRFrame);
    expect(stub.looping).toBe(true);
    expect(viewer.frames).toBe(2);
    stub.tick(32);
    expect(stub.looping).toBe(false);
  });

  it("draws nothing until it is asked", () => {
    const { stub, viewer } = setUp();
    expect(stub.renderer.setAnimationLoop).not.toHaveBeenCalled();
    stub.tick();
    expect(stub.renderer.render).not.toHaveBeenCalled();
    expect(viewer.frames).toBe(0);
  });

  it("draws one frame for asks before it, and clears the loop", () => {
    const { stub, viewer, scene, camera, drawn } = setUp();
    viewer.invalidate();
    viewer.invalidate();
    viewer.invalidate();
    expect(stub.renderer.setAnimationLoop).toHaveBeenCalledTimes(1);
    expect(drawn).not.toHaveBeenCalled();
    stub.tick();
    expect(stub.renderer.render).toHaveBeenCalledTimes(1);
    // Told after the frame is drawn (plan 104), once a frame.
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(stub.renderer.render).toHaveBeenCalledWith(scene, camera);
    expect(stub.looping).toBe(false);
    expect(viewer.frames).toBe(1);
    // Idle again: the loop runs no more.
    stub.tick();
    expect(viewer.frames).toBe(1);
    viewer.invalidate();
    stub.tick();
    expect(viewer.frames).toBe(2);
  });

  it("ticks each frame while something moves, drawing only frames whose camera moved (plan 107)", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    let going = true;
    const tick = vi.fn((_dt: number) => going);
    const { stub, viewer, camera } = setUp(tick);
    // The first frame, asked for, is drawn.
    viewer.invalidate();
    stub.tick(1016);
    expect(viewer.frames).toBe(1);
    // Ticking on: frames whose camera stayed are not drawn.
    viewer.animate();
    stub.tick(1033);
    stub.tick(1050);
    expect(viewer.frames).toBe(1);
    expect(stub.looping).toBe(true);
    camera.position.x += 1;
    camera.updateMatrixWorld();
    stub.tick(1066);
    expect(viewer.frames).toBe(2);
    stub.tick(1083);
    expect(viewer.frames).toBe(2);
    // The time since the last frame, in seconds, and no more than a tenth
    // of a second after a stall.
    expect(tick.mock.calls.map(([dt]) => Math.round(dt * 1000))).toEqual([
      16, 17, 17, 16, 17,
    ]);
    stub.tick(3000);
    expect(tick).toHaveBeenLastCalledWith(LONGEST_FRAME);
    expect(LONGEST_FRAME).toBe(0.1);
    // Told to stop, the loop is cleared; asked again, it starts again,
    // counting its first frame from then.
    going = false;
    stub.tick(3016);
    expect(stub.looping).toBe(false);
    vi.spyOn(performance, "now").mockReturnValue(5000);
    going = true;
    viewer.animate();
    viewer.animate();
    expect(stub.renderer.setAnimationLoop).toHaveBeenCalledTimes(2 + 1);
    stub.tick(5010);
    expect(tick).toHaveBeenLastCalledWith(0.01);
    // A lost context stops it, and nothing ticks it until restored.
    const canvas = stub.renderer.domElement;
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(stub.looping).toBe(false);
    viewer.animate();
    expect(stub.looping).toBe(false);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(stub.looping).toBe(true);
    // Disposed, it stops.
    viewer.dispose();
    expect(stub.looping).toBe(false);
  });

  it("draws a frame asked for while the last was drawn, though nothing ticks on", () => {
    const { stub, viewer, drawn } = setUp(() => false);
    // As the page asks again when it hears a frame drawn.
    drawn.mockImplementationOnce(() => viewer.invalidate());
    viewer.invalidate();
    stub.tick(16);
    expect(viewer.frames).toBe(1);
    expect(stub.looping).toBe(true);
    stub.tick(33);
    expect(viewer.frames).toBe(2);
    expect(stub.looping).toBe(false);
  });

  it("sizes the canvas from its box at a density of at most 2, and draws once", () => {
    vi.stubGlobal("devicePixelRatio", 3);
    const { stub, viewer, camera, resized, box } = setUp();
    const [observer] = Observer.all;
    expect(observer.observed).toEqual([box]);
    observer.fire();
    expect(stub.renderer.setPixelRatio).toHaveBeenCalledWith(MAX_PIXEL_RATIO);
    expect(stub.renderer.setSize).toHaveBeenCalledWith(300, 200, false);
    expect(camera.aspect).toBe(1.5);
    expect(resized).toHaveBeenCalledTimes(1);
    stub.tick();
    expect(viewer.frames).toBe(1);
    // A box with no size yet draws nothing.
    box.getBoundingClientRect = () => ({ width: 0, height: 0 }) as DOMRect;
    observer.fire();
    stub.tick();
    expect(viewer.frames).toBe(1);
  });

  it("draws again at a new density without a resize", () => {
    const queries: { media: string; listeners: Set<() => void> }[] = [];
    vi.stubGlobal("matchMedia", (media: string) => {
      const query = { media, listeners: new Set<() => void>() };
      queries.push(query);
      return {
        addEventListener: (_: string, run: () => void) =>
          query.listeners.add(run),
        removeEventListener: (_: string, run: () => void) =>
          query.listeners.delete(run),
      };
    });
    vi.stubGlobal("devicePixelRatio", 1);
    const { stub, viewer } = setUp();
    expect(queries.map(({ media }) => media)).toEqual(["(resolution: 1dppx)"]);
    vi.stubGlobal("devicePixelRatio", 1.5);
    for (const run of queries[0].listeners) run();
    expect(stub.renderer.setPixelRatio).toHaveBeenLastCalledWith(1.5);
    stub.tick();
    expect(viewer.frames).toBe(1);
    // Watching the new density, no longer the old.
    expect(queries[0].listeners.size).toBe(0);
    expect(queries[1].media).toBe("(resolution: 1.5dppx)");
    expect(queries[1].listeners.size).toBe(1);
    viewer.dispose();
    expect(queries[1].listeners.size).toBe(0);
  });

  it("moves its one canvas into another box, and sizes it there", () => {
    const { stub, viewer, box, camera } = setUp();
    const other = document.createElement("div");
    other.getBoundingClientRect = () =>
      ({ width: 400, height: 100 }) as DOMRect;
    viewer.moveTo(other);
    expect(stub.renderer.domElement.parentElement).toBe(other);
    expect(box.querySelector("canvas")).toBeNull();
    expect(Observer.all[0].observed).toEqual([box, other]);
    expect(Observer.all[0].unobserved).toEqual([box]);
    expect(stub.renderer.setSize).toHaveBeenLastCalledWith(400, 100, false);
    expect(camera.aspect).toBe(4);
    stub.tick();
    expect(viewer.frames).toBe(1);
  });

  it("keeps its state through a lost context and draws once restored", () => {
    const { stub, viewer, scene, environment, targets } = setUp();
    expect(environment).toHaveBeenCalledTimes(1);
    expect(scene.environment).toBe(targets[0].texture);
    const canvas = stub.renderer.domElement;
    viewer.invalidate();
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(stub.looping).toBe(false);
    // Nothing is drawn while the context is lost.
    viewer.invalidate();
    stub.tick();
    expect(viewer.frames).toBe(0);
    // Its render target, not only its texture.
    const old = vi.spyOn(targets[0], "dispose");
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    // The environment map's render target came back empty: made again.
    expect(environment).toHaveBeenCalledTimes(2);
    expect(old).toHaveBeenCalled();
    expect(scene.environment).toBe(targets[1].texture);
    stub.tick();
    expect(viewer.frames).toBe(1);
    stub.tick();
    expect(viewer.frames).toBe(1);
  });

  it("releases what it made when disposed", () => {
    const { stub, viewer, scene, targets, environment: made } = setUp();
    const environment = vi.spyOn(targets[0], "dispose");
    viewer.invalidate();
    viewer.dispose();
    expect(Observer.all[0].disconnected).toBe(true);
    expect(stub.looping).toBe(false);
    expect(environment).toHaveBeenCalled();
    expect(scene.environment).toBeNull();
    expect(stub.renderer.dispose).toHaveBeenCalled();
    // The context goes too, after the renderer, browsers allowing few.
    expect(stub.renderer.forceContextLoss).toHaveBeenCalledTimes(1);
    expect(
      stub.renderer.forceContextLoss.mock.invocationCallOrder[0],
    ).toBeGreaterThan(stub.renderer.dispose.mock.invocationCallOrder[0]);
    expect(stub.renderer.domElement.isConnected).toBe(false);
    // Its loss, and any restore, are no longer heard.
    stub.renderer.domElement.dispatchEvent(new Event("webglcontextlost"));
    stub.renderer.domElement.dispatchEvent(new Event("webglcontextrestored"));
    stub.tick();
    expect(viewer.frames).toBe(0);
    expect(made).toHaveBeenCalledTimes(1);
  });

  it("needs no environment map", () => {
    const box = document.createElement("div");
    const scene = new Scene();
    const stub = stubRenderer();
    createViewer(box, {
      scene,
      camera: new PerspectiveCamera(),
      renderer: stub.make,
    });
    stub.renderer.domElement.dispatchEvent(new Event("webglcontextrestored"));
    expect(scene.environment).toBeNull();
  });

  it("lets go of a renderer, context and all, when setting it up throws", () => {
    const box = document.createElement("div");
    const stub = stubRenderer();
    expect(() =>
      createViewer(box, {
        scene: new Scene(),
        camera: new PerspectiveCamera(),
        environment: () => {
          throw new Error("no environment");
        },
        renderer: stub.make,
      }),
    ).toThrow("no environment");
    expect(stub.renderer.dispose).toHaveBeenCalled();
    expect(stub.renderer.forceContextLoss).toHaveBeenCalled();
    expect(box.querySelector("canvas")).toBeNull();
  });

  it("throws as three does where WebGL 2 cannot be made", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      createViewer(document.createElement("div"), {
        scene: new Scene(),
        camera: new PerspectiveCamera(),
      }),
    ).toThrow();
  });
});

describe("the room environment", () => {
  it("prefilters three's RoomEnvironment and lets the generator go", () => {
    const [made, disposed] = [pmrem.made, pmrem.disposed];
    const target = roomEnvironment({} as WebGLRenderer);
    expect(target).toBeInstanceOf(WebGLRenderTarget);
    expect(pmrem.made).toBe(made + 1);
    expect(pmrem.disposed).toBe(disposed + 1);
  });
});
