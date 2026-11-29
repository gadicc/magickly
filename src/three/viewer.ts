/**
 * A three.js scene drawn into a box on the page, on demand (plan 101):
 * one `WebGLRenderer` (WebGL 2), a frame only when something asks for one,
 * sized by a `ResizeObserver` at a pixel density of at most 2, kept
 * through a lost and restored context, and disposed of as a whole. No
 * React and nothing of the tablets here.
 */
import {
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
    let pending = false;
    let lost = false;
    // One frame through the animation loop, which is cleared as it runs, so
    // that nothing is drawn while idle; the loop is what WebXR drives.
    const draw = () => {
      renderer.setAnimationLoop(null);
      pending = false;
      renderer.render(scene, camera);
      frames += 1;
      drawn?.();
    };
    const invalidate = () => {
      if (pending || lost) return;
      pending = true;
      renderer.setAnimationLoop(draw);
    };

    const resize = () => {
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
      pending = false;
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
