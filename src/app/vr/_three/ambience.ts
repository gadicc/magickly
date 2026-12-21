import type { Study } from "./squares";

// One loop of filtered noise. Two slow, independent modulations keep the
// wind and surf from repeating on the loop boundary. No audio downloads.
export function soundscape(ctx: BaseAudioContext, letter: Study["letter"]) {
  const surf = letter === "x",
    wind = letter === "C";
  const noise = ctx.createBuffer(1, 96000, 24000);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = wind ? 455 : surf ? 1120 : 2450;
  low.Q.value = wind ? 2 : -3;
  const swell = ctx.createGain();
  swell.gain.value = 0.57;
  function modulate(param: AudioParam, hz: number, depth: number) {
    const phase = ctx.createOscillator(),
      amount = ctx.createGain();
    phase.frequency.value = hz;
    amount.gain.value = depth;
    phase.connect(amount).connect(param);
    phase.start();
  }
  modulate(low.frequency, wind ? 0.124 : 0.157, wind ? 184 : surf ? 760 : 320);
  modulate(swell.gain, surf ? 0.151 : 0.087, surf ? 0.38 : wind ? 0.24 : 0.055);
  const output = ctx.createGain();
  output.gain.value = 0;
  source.connect(low).connect(swell).connect(output).connect(ctx.destination);
  source.start();
  return output.gain;
}

/** One opt-in sound per visit to a square. The chamber muffles it.
 * Losing XR focus or hiding the page silences it even when frames stop. */
export function ambience(letter: Study["letter"], session: XRSession | null) {
  let audio: AudioContext | undefined, level: AudioParam | undefined;
  let muted = true,
    outside = false,
    failed = false;
  function volume() {
    if (!audio || !level) return;
    const quiet =
      muted ||
      document.hidden ||
      (session && session.visibilityState !== "visible");
    level.setTargetAtTime(
      quiet ? 0 : outside ? 0.21 : 0.052,
      audio.currentTime,
      quiet ? 0.04 : 0.42,
    );
  }
  function unavailable() {
    failed = true;
    muted = true;
    volume();
  }
  document.addEventListener("visibilitychange", volume);
  session?.addEventListener("visibilitychange", volume);
  return {
    get muted() {
      return muted || audio?.state !== "running";
    },
    get failed() {
      return failed;
    },
    toggle(refresh: () => void) {
      if (failed) return;
      try {
        if (!audio) {
          audio = new AudioContext();
          level = soundscape(audio, letter);
          audio.onstatechange = refresh;
        }
        muted = !muted && audio.state === "running";
        if (!muted)
          void audio.resume().catch(() => {
            if (audio) {
              unavailable();
              refresh();
            }
          });
        volume();
      } catch {
        unavailable();
      }
      refresh();
    },
    setOutside(value: boolean) {
      outside = value;
      volume();
    },
    dispose() {
      document.removeEventListener("visibilitychange", volume);
      session?.removeEventListener("visibilitychange", volume);
      if (audio) {
        audio.onstatechange = null;
        void audio.close().catch(() => {});
      }
      audio = undefined;
    },
  };
}
