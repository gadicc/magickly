# The 3D view's browser probes

Checks of the tablets, hall, officers and VR gateway (plans 103 to 110, 118 and 119) in a real browser on
a production build: headless Chromium, drawing WebGL with SwiftShader so
no GPU is needed, driven over the DevTools protocol. They are not part
of `pnpm gate` or CI, which have no browser to draw in; run them when a
change touches the 3D view, its controls or its pages, and before
landing such a change. The `magickli-3d` skill says when.

## Running

From the repository's top, under Node 24, in a checkout with no `.env*`
but `.env.ci` (a worktree):

```sh
node scripts/three-probes/run.mjs                  # build, serve, run all
node scripts/three-probes/run.mjs --no-build       # serve the .next there is
node scripts/three-probes/run.mjs --only keys-dialog,held-keys
node scripts/three-probes/run.mjs --url http://127.0.0.1:3500   # a running site
```

The runner builds with `pnpm build` and serves with `next start` on
127.0.0.1 and a free port (or `--port`), both with the gate's
environment: only basic variables from the shell and `.env.ci`'s
placeholders (`gateEnv` in `scripts/gate.mjs`). Next reads `.env.local`
by itself, so the runner refuses to build or serve beside one. It runs
each probe in turn, prints `pass` or `FAIL` with its tally and any
failed checks, stops the server it started and exits 1 if any probe
failed. Each probe's log and screenshots are under
`output/three-probes/` (ignored by git). It runs under Node 24 only, as
the gate does, refuses an unknown flag or a flag without its value, and
with `--no-build` stops at once if `.next` holds no build. Stopped by
Ctrl-C, SIGTERM or SIGHUP (an agent's timeout, a closed terminal), it
stops its server's process group and the probe running, whose browser
and its helpers are killed and whose profile is removed.

A probe can run alone against a server:

```sh
PROBE_URL=http://127.0.0.1:3500 node scripts/three-probes/held-keys.mjs
```

`PROBE_URL` is the origin (default `http://127.0.0.1:3500`; use
127.0.0.1, not localhost, whose cookies other checkouts share),
`PROBE_OUT` the screenshot folder (default `output/three-probes`),
`PROBE_NEXT` the served build's `.next` (`keys-dialog` reads its chunk
sizes from it; the runner keeps one already set, which `--url` needs
when the site is served from another checkout, and otherwise sets this
checkout's), and `CHROMIUM` the browser (default `chromium` on the
PATH). Each run uses a fresh browser profile in the system's temp
folder, removed when the probe exits, so no service worker or storage
from an earlier build is left.

## The probes

| Probe | Checks | Passing (30 Nov 2026) |
| --- | --- | --- |
| `gateway` | Launch on demand, wrap at Neophyte, browse without revealing panels, visit two halls in one canvas, return focus, and check the controls in both languages, four widths and two themes. | 26 checks |
| `hall` | All 14 hall pages, matching editor scenes for Neophyte and Zelator 2, on-demand local artwork, tablet cog, relief and lettering, Shewbread inlay, Eden boards, Portal badges, walk and tap, altar and officer close-ups, lights, full screen, Back, idle drawing, phone camera and options rows, and four widths in light and dark. | 85 checks |
| `officers` | Eleven profiles, regalia inspection, idle drawing, walking, sitting, pause, full screen and single camera rows at four widths in English and Hebrew, light and dark. | 56 checks |
| `held-keys` | Each key of plan 109 tapped is exactly its step, eased over frames, and the taps undo each other; W and E held glide at their rates; Zoom in held by mouse and by touch glides and its click steps nothing; a touch's long press shows no menu; R held at the highest tilt ticks without drawing; the full window takes the focus, and closed with W held nothing goes on moving; no frame while nothing moves; reduced motion steps at once. 1,440 px. | 36/36 |
| `move-across` | Right-drag and Shift-drag keep the grabbed ground under the cursor; the canvas shows no menu, the page's text still does after a right-drag; W, A, S, D and ↑ (with Shift too) move and undo; R and F tilt a step and back; a turn after a move keeps the point; zooming out eases back to the home framing; a Shift-press keeps the page's selection and focuses the view. 1,440 px. | 17/17 |
| `zoom-toward` | A single wheel notch magnifies by about 10%. Ctrl and the wheel zoom toward a corner that stays under the cursor; a turn button turns about it; zooming out ends centred; Reset and the zoom buttons; a pinch zooms toward the fingers; buttons 24 px with a mouse and 44 px on touch; single inline and full-window rows at 320 px dark, no sideways scroll; the full window at four shapes with nothing over the tablet. | 17 checks |
| `touch-phone` | Phone emulation with real touch events: one finger scrolls the page and shows the cover, which goes by itself; a pinch and a two-finger drag zoom, turn and tilt without moving the page, with cancelable touchmoves; the finger left after two does nothing; a tap picks with no cover; a pinch off the view, or on it once the page is zoomed, is the page's. Width, scheme and `rtl` as arguments (the runner uses 375 light). | 20/20 |
| `pyramids-page` | `/enochian/tablets/pyramids` at eight sizes, light and dark: no sideways scroll, the still in the server HTML and gone after the first frame, the view sticking beside the text with its controls on screen from 1,280 px, the tablet picker and its URL, an unknown tablet falling back to Fire, a click naming the square with its link. | 24/24 |
| `keys-dialog` | Plan 110's "?" dialog: "?", Esc, Close and the hint's button open and close it, inline and in the full window (which stays after Esc), focus returning; a held "?" not toggling; its chunk fetched only when asked; no sideways scroll at 1,440 and 768 px light and dark and at 320 and 375 px with touch, Close 44 px there; the mention hidden on a touch screen. | 23/23 |
| `names-popup` | Not 3D: plan 112's names' books and dictionary popup on the tool's Names tab, in `../names-probes/` (its README). | see there |

The live view's camera and orbit are read through React's fiber on the
view's box (`FIBER` in `lib.mjs`), by the shapes of `Tablet3D`'s hooks;
if those change, change `FIBER` with them.

## Adding a probe

1. Copy the shape of an existing one: `setup("<name>")` from `lib.mjs`
   for the origin and screenshot folder, `launch()` for the browser,
   a `check(name, ok, detail)` that pushes to `results`, everything in
   `try`/`catch` (a thrown error is a failed check) with the browser
   closed in `finally`, then `report(results)`.
2. Name it by what it checks, add it to `PROBES` in `run.mjs`, and a row
   above with its passing tally.
3. Run it against a fresh build and against the change it guards (it
   should fail without the change), then `pnpm exec biome check
   scripts/three-probes`.

Plan 107's own held-key probe, whose arrows turned and tilted, was
superseded by `held-keys` when plan 109 changed the arrows; plan 106's
"pan with waits" probe had become identical to `move-across`.

## Counting the 3D code's lines

`node scripts/three-probes/count-lines.mjs [rev]` counts the lines plans
101 to 110 count against Gadi's ceiling of 2,650 (2,624 after plan
110): `.ts`, `.tsx` and `.mts` under `src/three/`,
`src/app/enochian/tablets/three/` and `scripts/tablet3d/`, no tests and
nothing generated, not counting blank or comment lines. It is counted
by hand at review; nothing enforces it.

Plan 118 counts `src/app/gd/halls/_three/` and `scenePlan.ts` separately,
with the same exclusions and a ceiling of 2,688 lines (plan 119).
The officer viewer in `src/app/gd/officers/_three/` has its own ceiling
of 475 lines. Plan 119 reports the VR gateway's `src/app/vr/_three/`
separately. Count the shared layers once, and charge shared modules to
every production group that loads them.
