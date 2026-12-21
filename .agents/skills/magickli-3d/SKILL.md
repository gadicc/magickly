---
name: magickli-3d
description: Use for any VR, WebXR, 3D, three.js, WebGL, camera, orbit, viewer, full-screen viewer, Tablet3D, src/three, keys dialog or pyramids-in-3D work anywhere on magick.ly (the Enochian tablets' 3D view and anything new in 3D). It maps the code, the UX every 3D view must keep, the loading and size contract, the reuse rule, how to verify, and plans 101 to 110, 118 and 119.
---

# 3D on magick.ly

The site has fourteen Golden Dawn halls (plan 118, `src/app/gd/halls/_three/`) and the Enochian tablets as pyramids
(plans 101 to 110), in the tablets tool (`/enochian/tablets?…&3d=1`)
and on `/enochian/tablets/pyramids`. Anything new in 3D should reuse
it and behave the same way. Read this, then the plan that matches the
area you touch.

For WebXR work, read [plan 119](../../../plans/119-vr-gateway.md).
When adding, changing or retiring a public headset experience, update
its inventory, the `/vr` picker, directory and tests together. See
`src/app/vr/Launcher.tsx`, `useGateway.ts`, `plans.ts`, `_three/gateway.ts`,
`_three/tabletSpace.ts` and
`scripts/three-probes/gateway.mjs`. Keep hall order from `GD_HALLS`
and keep only Neophyte live before entry. Later halls use amber stills
(plan 119, generated with the Neophyte stills). Include entry requirements and the
on-screen alternative. Keep private layouts and screen-only 3D out
of the VR list.

## The map

General, no tablet knowledge (`src/three/`, see its README):

- `orbit.ts`: the camera control (ours, not three's `OrbitControls`,
  which traps a phone's scroll): turn, tilt, zoom toward a point, move
  across the ground (y = 0), keys (`PLACES`, `ZOOMS`), held motion,
  touch, the wheel, clicks, full-window mode.
- `glide.ts`: held keys and buttons as a pure function of time (`HOLD`
  holds the delays and rates, `STEP` a press's step).
- `viewer.ts`: one WebGL 2 renderer in a box, drawing only when asked,
  surviving a lost context, moving between boxes (`moveTo`).

- `View3D.tsx` holds the inline and full-window shell shared by both scenes.

Tablet-specific (`src/app/enochian/tablets/`):

- `three/Tablet3D.tsx`: the view component; wires viewer, orbit,
  model, full window, keys dialog, cover and hints. Default export, lazy.
- `three/model.ts`, `three/pyramidGeometry.ts`, `three/tabletObject.ts`,
  `three/highlights.ts`, `three/look.ts`: the tablet's data, mesh,
  material, lights, tints and look. `three/marksSheet.generated.ts` is
  written by `pnpm tablet3d:sheet` (`scripts/tablet3d/sheet.mts`).
- `Tablet3DLoader.tsx`: `next/dynamic` (`ssr: false`) loader on the
  first load, with a stand-in that keeps the layout.

Shared UI (`src/ui/view3d/`, including `GestureCover.tsx` and `view3d.module.css`):

- `View3DControls.tsx`: `ViewRow` (Reset, Full screen or Close, zoom
  and turn pairs that glide when held), `FullScreenButton`, `ViewHint`
  (with "Keys: press ?"), `useViewHint`, `useMac`, `isKeysKey`,
  `View3DStandIn`.
- `FullWindow.tsx` + `fullWindowDialog.ts`: MUI's full-screen `Dialog`,
  lazily loaded, retried after a failed load (`NotLoaded`, shared
  from `src/ui/NotLoaded.tsx` since plan 112).
- `KeysWindow.tsx` (`useKeys`, lazy loader), `KeysDialog.tsx`,
  `KeysDrawing.tsx`, `keysDialog.module.css`: the "?" dialog with the
  keyboard drawing and the keys table (plan 110).
- `view3dBox.ts`: the box's ratio and colours (also read by the stills).

In the tablets folder:

- `stills/`: one still a tablet, the pyramids page's poster and the
  tablets' pages' images; `stills.test.ts` fails when one is stale.
- `pyramidSides.ts` works the sides out from the Golden Dawn's rules
  (on the pyramids page's server, in the tool's client, whose first
  load has the rules anyway, in scripts and tests); never in the 3D
  view or the pyramids page's client. `pyramidSidesData.ts` is the
  plain data the view reads (plan 108).
- The pyramids page: the route
  `src/app/(public)/enochian/tablets/pyramids/page.tsx`,
  `PyramidsView.tsx`, `PyramidsParts.tsx`, `PyramidsText.tsx`,
  `pyramidsPageData.ts`, `pyramidsStart.ts`.
- The tool's *In 3D* switch: `threeD` in `tablets.tsx`, `3d=1` in
  `urlState.ts`; tested by `threeDSwitch.test.tsx` and `threeD.test.tsx`
  (three.js never imported by the flat page).


## Contracts

Every 3D view keeps the UX in
[references/ux-contract.md](references/ux-contract.md): mouse, touch,
keys, tap and hold, buttons, hints, the "?" dialog, the full window,
screen readers, drawing on change, Hebrew, phone-first layout.

Loading and size, checked at build and in tests:

- three.js and every module under `src/three/` or
  `src/app/enochian/tablets/three/` or `src/app/gd/halls/_three/`, `src/app/gd/officers/_three/` or `src/app/vr/_three/` (`THREE_MODULES` in
  `scripts/threeChunks.ts`) load lazily, never on a first load or in
  the service worker's precache. `scripts/checkThreeBuild.mts` fails the
  build otherwise.
- The owner approved separate limits in plan 118. Each lazy group pays
  for shared chunks. Tablets get 200 KiB gzipped, halls 173.75 KiB and officer studies 175 KiB.
  Plan 119 counts the gateway separately, at 187.25 KiB.
  A new 3D folder must join `THREE_MODULES`. Budget changes are Gadi's.
- `checkThreeBuild` also checks the pyramids page by name (its
  prerendered HTML and `PYRAMIDS_CHUNK`) and the pyramids' rules
  (`RULES_NAMES`); `lightImports.test.ts` keeps the rules off the
  pyramids page's first load and out of the 3D view. Work data out on
  the server and send it compact, as plan 108 does.
- Dialogs and their content load on demand outside `three/`
  (`fullWindowDialog.ts`), so they are in neither the first load nor
  the lazy total.
- A still stands in until the first frame; a page with a view keeps no
  layout shift as it arrives.

Counted by hand at review, **not enforced** by any test or build: the
3D code's lines, against Gadi's ceiling of 2,650 (2,624 after plan
110). The rule: TS and TSX (and `.mts`) under `src/three/`,
`src/app/enochian/tablets/three/` and `scripts/tablet3d/`, no tests
and nothing generated, not counting blank lines or comment lines.
The hall gets 2,793 lines in `src/app/gd/halls/_three/` and `scenePlan.ts`
under the same rules (plans 118 and 119). The separate officer viewer and motion
study get 475 lines in `src/app/gd/officers/_three/` (plan 118).
`node scripts/three-probes/count-lines.mjs` counts them. Not counted:
the 3D UI outside those folders (`View3DControls.tsx`,
`FullWindow.tsx`, `fullWindowDialog.ts`, `Keys*.tsx`,
`Tablet3DLoader.tsx`, `view3dBox.ts`), the build checks and the
probes. Raising the ceiling is Gadi's call.

## Reuse rule

For another view, move what it shares out of
`tablets/three/` and `tablets/` into `src/three/` (pure code) or a
shared component folder, with its tests, rather than copying. Where a
piece is tablet-bound by a constant, add an option rather than a copy.
Keep `THREE_MODULES`, the line count and `lightImports.test.ts` honest
as files move. What is general already, and what is not, is in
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

The trail, one line a plan, with Gadi's answers on plan 110, is in
[references/plans.md](references/plans.md). Open questions sit at the
end of each plan's As built and as TODOs in
`plans/000-current-status.md`.

## Pitfalls

See [references/pitfalls.md](references/pitfalls.md).
