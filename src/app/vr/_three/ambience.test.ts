// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { ambience } from "./ambience";

afterEach(() => vi.unstubAllGlobals());

it.each(["C", "a"] as const)(
  "opens %s audio on request, muffles the chamber and silences an interrupted headset",
  (letter) => {
    const buffers: Float32Array[] = [];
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
        createBuffer(_: number, length: number) {
          const data = new Float32Array(length);
          buffers.push(data);
          return {
            getChannelData() {
              return data;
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
    const sound = ambience(letter, session as XRSession);
    expect(sound.muted).toBe(true);
    expect(created).not.toHaveBeenCalled();
    const refresh = vi.fn();
    sound.toggle(refresh);
    expect(resume).toHaveBeenCalledOnce();
    if (letter === "a") {
      const drops = buffers[1];
      expect(drops.some((sample) => Math.abs(sample) > 0.1)).toBe(true);
      expect(drops.every((sample) => Math.abs(sample) < 1)).toBe(true);
      expect(drops.at(-1)).toBe(0);
    }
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
  },
);

it("leaves the visual journey available without Web Audio", () => {
  vi.stubGlobal("AudioContext", undefined);
  const sound = ambience("A", null);
  sound.toggle(vi.fn());
  expect(sound.failed).toBe(true);
  expect(sound.muted).toBe(true);
  sound.dispose();
});
