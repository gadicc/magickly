// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { ambience } from "./ambience";

afterEach(() => vi.unstubAllGlobals());

it("opens audio on request, muffles the chamber and silences an interrupted headset", () => {
  const change = vi.fn(),
    resume = vi.fn(async () => {}),
    close = vi.fn(async () => {});
  const gain = { value: 0, setTargetAtTime: change };
  const node = {
    gain,
    frequency: { value: 0 },
    Q: { value: 0 },
    start() {},
    connect() {
      return node;
    },
  };
  const created = vi.fn();
  let state = "running";
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor() {
        created();
      }
      currentTime = 10;
      get state() {
        return state;
      }
      createBuffer() {
        return {
          getChannelData() {
            return new Float32Array(10);
          },
        };
      }
      createBufferSource = () => node;
      createBiquadFilter = () => node;
      createGain = () => node;
      createOscillator = () => node;
      resume = resume;
      close = close;
    },
  );
  const session = Object.assign(new EventTarget(), {
    visibilityState: "visible",
  });
  const sound = ambience("C", session as XRSession);
  expect(sound.muted).toBe(true);
  expect(created).not.toHaveBeenCalled();
  const refresh = vi.fn();
  sound.toggle(refresh);
  expect(resume).toHaveBeenCalledOnce();
  expect(sound.muted).toBe(false);
  state = "suspended";
  expect(sound.muted).toBe(true);
  sound.toggle(refresh);
  expect(resume).toHaveBeenCalledTimes(2);
  state = "running";
  expect(sound.muted).toBe(false);
  const volume = () => change.mock.calls.at(-1)?.[0];
  const chamber = volume();
  expect(chamber).toBeGreaterThan(0);
  sound.setOutside(true);
  expect(volume()).toBeGreaterThan(chamber);
  session.visibilityState = "visible-blurred";
  session.dispatchEvent(new Event("visibilitychange"));
  expect(volume()).toBe(0);
  sound.toggle(refresh);
  session.visibilityState = "visible";
  session.dispatchEvent(new Event("visibilitychange"));
  expect(volume()).toBe(0);
  sound.dispose();
  expect(close).toHaveBeenCalledOnce();
});

it("leaves the visual journey available without Web Audio", () => {
  vi.stubGlobal("AudioContext", undefined);
  const sound = ambience("A", null);
  sound.toggle(vi.fn());
  expect(sound.failed).toBe(true);
  expect(sound.muted).toBe(true);
  sound.dispose();
});
