# Pitfalls met while building the 3D view

- **No GPU, no pane.** The probes and the stills use headless Chromium
  with SwiftShader (`--use-angle=swiftshader`), which draws WebGL on
  the CPU; nothing needs the browser pane.
- **Stale service worker.** Builds are webpack with Serwist. A browser
  profile that visited the same origin before can run an old build's
  service worker; the probes start a fresh profile each run, serve on
  127.0.0.1 and clear the origin's storage.
- **`.env.local` reaches `next build` and `next start` by itself.** Build
  and serve for checks with the gate's environment (`.env.ci` only, as
  `scripts/three-probes/run.mjs` and `scripts/gate.mjs` do), in a
  checkout with no other `.env*`.
- **CPU slots.** `pnpm build` and `pnpm test` wait for CPUs in `loom
  slots`; a quiet "waiting" is a queue, not a hang.
- **Measuring JS.** `checkThreeBuild`'s lazy figure is the one to
  compare; the JS a page fetches after its first load also moves with
  Next's prefetching from run to run.
- **Tests of lazy chunks.** React waits about 300 ms before showing a
  suspended tree's error, so a test of a failed lazy load waits for the
  error boundary (its `console.error`), not a tick. Opening the lazy
  dialog in a test needs `findByRole`.
- **Focus traps.** MUI's dialog takes focus back while open; give the
  focus elsewhere only once it has closed (a microtask later), as the
  Back path in `Tablet3D.tsx` does.
- **jsdom has no layout or full screen.** CSS-only behaviour (the hint's
  mention, the table's wrap) is checked by reading the CSS in tests and
  by the probes; full screen is mocked as `Tablet3D.test.tsx` does.
- **Stills.** Changing the look, the home view, the box, the model or
  the shader moves a still's fingerprint; `stills.test.ts` then fails
  until the `tablet-stills` shot is captured again.
- **three is pinned exactly** (`0.187.0` in `package.json`); minor
  releases often break things, so upgrade on purpose and check the
  stills and the probes after (plan 101).
- **`router.refresh()` replaces the history entry's state**, and so can
  wipe the full window's key (`tablet3dFull`): the window then stays
  open until Close, and one extra Back is spent (plan 101, a known risk
  rather than a fix).
