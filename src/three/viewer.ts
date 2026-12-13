/**
 * A three.js scene drawn into a box on the page, on demand (plan 101):
 * one `WebGLRenderer` (WebGL 2), a frame only when something asks for one,
 * sized by a `ResizeObserver` at a pixel density of at most 2, kept
 * through a lost and restored context, and disposed of as a whole. No
 * React and nothing of the tablets here. While something moves by itself
 * (plan 107: a held key, a step easing), it ticks once a frame and draws
 * only the frames whose camera moved.
 */
import {
  Matrix4,
  NeutralToneMapping,
  type PerspectiveCamera,
  PMREMGenerator,
  type Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** The highest pixel density drawn: past 2 the canvas costs memory unseen. */
export const MAX_PIXEL_RATIO = 2;

/** The renderer's context: antialiased, and transparent over its box. */
export const RENDERER_OPTIONS = { antialias: true, alpha: true } as const;

/**
 * The longest time between two frames that a tick is told of, in
 * seconds: after a stall (a busy page, a tab brought back), a held key
 * goes on from where it was rather than leaping.
 */
export const LONGEST_FRAME = 0.1;

/** The renderer's tone mapping and output colour space. */
export const TONE_MAPPING = NeutralToneMapping;
export const OUTPUT_COLOR_SPACE = SRGBColorSpace;

export interface ViewerOptions {
  scene: Scene;
  camera: PerspectiveCamera;
  /**
   * The scene's environment map's render target, made at the start and
   * again after a restored context, when it comes back empty.
   */
  environment?: (renderer: WebGLRenderer) => WebGLRenderTarget;
  /** After a resize, before its frame: refit the camera. */
  resized?: () => void;
  /** After each frame is drawn. */
  drawn?: () => void;
  /**
   * Each frame while ticking (`animate`), before it is drawn, with the
   * seconds since the last: whether to go on.
   */
  tick?: (dt: number) => boolean;
  /** Makes the renderer; a stub in tests. */
  renderer?: () => WebGLRenderer;
}

export interface Viewer {
  readonly renderer: WebGLRenderer;
  /** Frames drawn so far. */
  readonly frames: number;
  /** Draws one frame soon; asks before it is drawn share it. */
  invalidate(): void;
  /**
   * Ticks each frame until `tick` says to stop, drawing a frame only when
   * the camera moved or one was asked for.
   */
  animate(): void;
  /**
   * Moves the canvas, its context and all, into another box (the full
   * window and back), and sizes it there.
   */
  moveTo(box: HTMLElement): void;
  /** Stops drawing and releases the renderer, the canvas and the map. */
  dispose(): void;
}

/** three's `RoomEnvironment`, prefiltered for soft reflections. */
export function roomEnvironment(renderer: WebGLRenderer): WebGLRenderTarget {
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  return target;
}

/**
 * A viewer in `box`, whose canvas it appends. Throws as `WebGLRenderer`
 * does when the browser cannot make a WebGL 2 context.
 */
export function createViewer(
  first: HTMLElement,
  {
    scene,
    camera,
    environment,
    resized,
    drawn,
    tick,
    renderer: make = () => new WebGLRenderer({ ...RENDERER_OPTIONS }),
  }: ViewerOptions,
): Viewer {
  const renderer = make();
  try {
    return start(renderer);
  } catch (error) {
    // Made but not started: its context goes, as dispose() lets it go.
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    throw error;
  }

  function start(renderer: WebGLRenderer): Viewer {
    renderer.outputColorSpace = OUTPUT_COLOR_SPACE;
    renderer.toneMapping = TONE_MAPPING;
    // Transparent: the box's own background shows, and follows the theme.
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    let box = first;
    box.append(canvas);

    let map: WebGLRenderTarget | undefined;
    const makeEnvironment = () => {
      if (!environment) return;
      map?.dispose();
      map = environment(renderer);
      scene.environment = map.texture;
    };
    makeEnvironment();

    let frames = 0;
    // A frame asked for, the loop running, and the context lost.
    let pending = false;
    let running = false;
    let lost = false;
    // The last frame's time, and the camera's matrices it was drawn with.
    let last = 0;
    const [world, projection] = [new Matrix4(), new Matrix4()];
    const cameraMoved = () => {
      if (
        world.equals(camera.matrixWorld) &&
        projection.equals(camera.projectionMatrix)
      )
        return false;
      world.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      return true;
    };
    // The animation loop, which is cleared once nothing goes on, so that
    // nothing is drawn while idle; the loop is what WebXR drives. Its time
    // is the frame's, in milliseconds.
    const frame = (time?: number, xrFrame?: XRFrame) => {
      const now = Number.isFinite(time) ? (time as number) : last;
      const dt = Math.min(LONGEST_FRAME, Math.max(0, (now - last) / 1000));
      last = now;
      const going = tick?.(dt) ?? false;
      if (xrFrame || cameraMoved() || pending) {
        pending = false;
        renderer.render(scene, camera);
        frames += 1;
        drawn?.();
      }
      // A frame asked for during this one (as the page hears it drawn) is
      // drawn by the next.
      if (!xrFrame && !going && !pending) {
        running = false;
        renderer.setAnimationLoop(null);
      }
    };
    const animate = () => {
      if (running || lost) return;
      running = true;
      // The first frame counts from now, not from the loop's last run.
      last = performance.now();
      renderer.setAnimationLoop(frame);
    };
    const invalidate = () => {
      if (lost) return;
      pending = true;
      animate();
    };

    const resize = () => {
      if (renderer.xr?.isPresenting) return;
      const { width, height } = box.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
      );
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      resized?.();
      invalidate();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    // A change of density without a resize (a window moved to another
    // screen, or the page zoomed): its query matches only the old density.
    let density: MediaQueryList | undefined;
    const watchDensity = () => {
      density?.removeEventListener("change", onDensity);
      density = window.matchMedia?.(
        `(resolution: ${window.devicePixelRatio}dppx)`,
      );
      density?.addEventListener("change", onDensity);
    };
    const onDensity = () => {
      watchDensity();
      resize();
    };
    watchDensity();

    // three re-uploads buffers and textures by itself after a restore.
    const onLost = () => {
      lost = true;
      pending = running = false;
      renderer.setAnimationLoop(null);
    };
    const onRestored = () => {
      lost = false;
      makeEnvironment();
      invalidate();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    return {
      renderer,
      get frames() {
        return frames;
      },
      invalidate,
      animate,
      moveTo(next) {
        observer.unobserve(box);
        box = next;
        box.append(canvas);
        observer.observe(box);
        resize();
      },
      dispose() {
        observer.disconnect();
        density?.removeEventListener("change", onDensity);
        renderer.setAnimationLoop(null);
        canvas.removeEventListener("webglcontextlost", onLost);
        canvas.removeEventListener("webglcontextrestored", onRestored);
        map?.dispose();
        scene.environment = null;
        renderer.dispose();
        // dispose() keeps the context, and a browser allows few: let it go,
        // the listeners gone so that its loss restores nothing.
        renderer.forceContextLoss();
        canvas.remove();
      },
    };
  }
}
