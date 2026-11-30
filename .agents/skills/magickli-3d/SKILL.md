---
name: magickli-3d
description: Use for any 3D, three.js, WebGL, camera, orbit, viewer, full-screen viewer or pyramids-in-3D work anywhere on magick.ly (the Enochian tablets' 3D view and anything new in 3D). It maps the code, the UX every 3D view must keep, the loading and size contract, the reuse rule, how to verify, and plans 101 to 110.
---

# 3D on magick.ly

The site has one 3D view so far: the Enochian tablets as pyramids
(plans 101 to 110), in the tablets tool (`/enochian/tablets?…&3d=1`)
and on `/enochian/tablets/pyramids`. Anything new in 3D should reuse
it and behave the same way. Read this, then the plan that matches the
area you touch.

## The map

General, no tablet knowledge (`src/three/`, see its README):

- `orbit.ts`: the camera control (ours, not three's `OrbitControls`,
  which traps a phone's scroll): turn, tilt, zoom toward a point, move
  across the ground (y = 0), keys (`PLACES`, `ZOOMS`), held motion,
  touch, the wheel, clicks, full-window mode.
- `glide.ts`: held keys and buttons as a pure function of time (`HOLD`
  holds the delays and rates).
- `viewer.ts`: one WebGL 2 renderer in a box, drawing only when asked,
  surviving a lost context, moving between boxes (`moveTo`).

Tablet-specific (`src/app/enochian/tablets/`):

- `three/Tablet3D.tsx`: the view component; wires viewer, orbit,
  model, full window, keys dialog, cover and hints. Default export, lazy.
- `three/model.ts`, `three/pyramidGeometry.ts`, `three/tabletObject.ts`,
  `three/highlights.ts`, `three/look.ts`, `three/marksSheet.generated.ts`
  (from `scripts/tablet3d/sheet.mts`): the tablet's data, mesh,
  material, lights, tints and look.
- `Tablet3DLoader.tsx`: `next/dynamic` (`ssr: false`) loader on the
  first load, with a stand-in that keeps the layout.
- `View3DControls.tsx`: `ViewRow` (Reset, Full screen or Close, zoom
  and turn pairs that glide when held), `FullScreenButton`, `ViewHint`
  (with "Keys: press ?"), `useViewHint`, `useMac`, `isKeysKey`,
  `View3DStandIn`.
- `FullWindow.tsx` + `fullWindowDialog.ts`: MUI's full-screen `Dialog`,
  lazily loaded, retried after a failed load (`NotLoaded`).
- `KeysWindow.tsx` (`useKeys`, lazy loader), `KeysDialog.tsx`,
  `KeysDrawing.tsx`, `keysDialog.module.css`: the "?" dialog with the
  keyboard drawing and the keys table (plan 110).
- `view3dBox.ts`: the box's ratio and colours (also read by the stills).
- `stills/`: one still a tablet, the pyramids page's poster and the
  tablets' pages' images; `stills.test.ts` fails when one is stale.
- `pyramidSides.ts` (server, has the rules) and `pyramidSidesData.ts`
  (plain data the view reads): sides worked out ahead (plan 108).
- `PyramidsView.tsx`, `pyramidsPageData.ts`, `pyramidsStart.ts`: the
  pyramids page. The tool's *In 3D* switch is in `tablets.tsx`
  (`threeD`), tested by `threeDSwitch.test.tsx`.
- CSS: `.view3d*` in `tablets.module.css`.

## Contracts

Every 3D view keeps the UX in
[references/ux-contract.md](references/ux-contract.md): mouse, touch,
keys, tap and hold, buttons, hints, the "?" dialog, the full window,
screen readers, drawing on change, Hebrew, phone-first layout.

Loading and size, checked at build and in tests:

- three.js and every module under `src/three/` or
  `src/app/enochian/tablets/three/` (`THREE_MODULES` in
  `scripts/threeChunks.ts`) load lazily, never on a first load or in
  the service worker's precache. `scripts/checkThreeBuild.mts` fails the
  build otherwise, or when the lazy JS passes 200 KB gzipped (189.9 KB
  after plan 110). A new 3D folder must join `THREE_MODULES`.
- Dialogs and their content load on demand outside `three/`
  (`fullWindowDialog.ts`), so they are in neither count.
- The pyramids' rules stay out of the lazy JS and the pyramids page's
  first load (`RULES_NAMES`, `lightImports.test.ts`): work data out on
  the server and send it compact, as plan 108 does.
- Counted lines (TS/TSX under `src/three/`, `tablets/three/`,
  `scripts/tablet3d/`; no tests, nothing generated; non-blank,
  non-comment): 2,624 of Gadi's ceiling of 2,650. Raising it is his
  call.
- A still stands in until the first frame; a page with a view keeps no
  layout shift as it arrives.

## Reuse rule

When a second 3D thing comes, move what it shares out of
`tablets/three/` and `tablets/` into `src/three/` (pure code) or a
shared component folder, with its tests, rather than copying. Keep
`THREE_MODULES`, the line count and `lightImports.test.ts` honest as
files move. What is general already and what is not is in
[references/reuse.md](references/reuse.md).

## Verify

- `pnpm test src/three src/app/enochian/tablets scripts` (compiles
  catalogs first; don't call vitest directly), `pnpm gate:quick`, and
  `pnpm gate` before landing. Heavy steps queue in `loom slots`.
- The browser probes: `node scripts/three-probes/run.mjs` builds with
  `.env.ci` only, serves on 127.0.0.1 and runs every probe in headless
  Chromium (SwiftShader, no GPU); see its README. Add a probe for new
  behaviour.
- If a still's fingerprint moves, recapture with the `tablet-stills`
  shot (`scripts/docs-screenshots/README.md`). If a screen the help
  pages show changes, regenerate those shots too (AGENTS.md).
- Still unchecked by us, so say so: a real phone, Safari, Firefox,
  Windows, a Mac keyboard, AZERTY and Hebrew keyboards, screen readers
  (whose browse mode takes the letter keys before the view, plan 109),
  each browser's Esc in a real full screen (plan 110).

## Decisions and open questions

The trail, one line a plan, is in
[references/plans.md](references/plans.md). Open questions sit at the
end of each plan's As built and as TODOs in
`plans/000-current-status.md`. Settled for plan 110 (Gadi, 30 November
2026): "tilt the view up, down" for R, F and the Page keys; the body
font for the drawing's Hebrew; the tilt colour `warning.dark`; no "?"
in page text beyond the hint. Still open: whether the full window
stays when the browser's Esc leaves the full screen under the dialog.

## Pitfalls

See [references/pitfalls.md](references/pitfalls.md).
