# What is general, and what is not yet

Move, don't copy, when a second 3D view comes (the reuse rule in
SKILL.md). Where something is tablet-bound by a constant, a second view
needs that constant turned into an option, or moved to where each view
can set it. As of plan 110:

## Already general (`src/three/`)

- `viewer.ts`: no React, no tablet. Takes a scene, a camera, an
  environment and callbacks.
- `glide.ts`: pure; units are the view's. Its `STEP` (a press's step)
  and `HOLD` (delay, eases, rates) are module constants, the same for
  every view.
- `orbit.ts`: a camera about a flat scene on the ground (y = 0) seen
  from above. Only `home`, `bounds`, `area` and `detail` (and the
  callbacks) are options. Module constants decide the rest for every
  view: the tilt's range `ELEVATION` (12° to 89.5°), the zoom's range
  `ZOOM` (0.25 to 2.5), the fit's margin `FIT_REACH` (0.93) and
  `DETAIL_SPAN` (0.8 of the shorter side at the closest zoom), with the
  key tables `PLACES` and `ZOOMS`. Its comments speak of tablets and
  squares. A scene that is not a flat board (a figure to walk round, a
  hall) would need new modes, not copies.

## General in effect, still under `tablets/`

- `FullWindow.tsx`, `fullWindowDialog.ts`: nothing tablet-specific; move
  to a shared folder (keep them outside `three/` so their chunks stay
  out of the lazy 3D JS). Their failure boundary, `NotLoaded`, is shared
  already: `src/ui/NotLoaded.tsx` since plan 112, which the dictionary's
  entry popup uses too.
- `View3DControls.tsx`: the row, the step buttons' hold, Full screen,
  the hint with "?", `isKeysKey`, `useMac`. Tablet-bound in the hints'
  wording ("turn the tablet", "a click chooses a square", "tap a square
  to choose it") and its CSS in `tablets.module.css`.
- `KeysWindow.tsx`, `KeysDialog.tsx`, `KeysDrawing.tsx`: the dialog for
  the shared key set. Only the table's first row says "move across the
  tablet"; the drawing's labels are general.
- `view3dBox.ts`: the box's colours and corners; `tablet3DRatio` is the
  tablets'.
- The shell inside `three/Tablet3D.tsx`: the full window's history and
  focus, the cover, the keys dialog wiring, the hidden description.
  That is the part to lift into a shared `View3D` component when a
  second view comes; it is a good part of the file. Tablet-bound in it:
  the history state's key `FULL = "tablet3dFull"`, the cover's "Use two
  fingers to turn the tablet.", the hidden description's "move across
  the tablet", and the click that picks a square through the page's
  highlights.

## Tablet-bound

`three/model.ts`, `three/pyramidGeometry.ts`, `three/tabletObject.ts`,
`three/highlights.ts`, `three/look.ts`, `three/marksSheet.generated.ts`
and `scripts/tablet3d/sheet.mts`; the stills pipeline (`stills/`,
`stills/fingerprint.ts`, the `tablet-stills` shot in
`scripts/docs-screenshots/`); `pyramidSides*.ts`, `PyramidsView.tsx`,
`PyramidsParts.tsx`, `PyramidsText.tsx`, `pyramidsPageData.ts`,
`pyramidsStart.ts`, and the 3D switch in `tablets.tsx` and `urlState.ts`.
`look.ts`'s lighting and finish could become a shared look if Gadi
wants the same feel elsewhere.

## When moving

- Update `THREE_MODULES` in `scripts/threeChunks.ts` for a new 3D
  folder, and `lightImports.test.ts`'s paths.
- **The lazy JS's 200 KB ceiling is one total for all 3D code**
  (`LAZY_JS_CEILING` in `scripts/checkThreeBuild.mts`), with about
  10 KB left after plan 110. A second view's own code counts against
  the same figure; raising or splitting it per page is Gadi's call.
- `checkThreeBuild`'s page checks are the pyramids page's
  (`PYRAMIDS_CHUNK`, and failing without its prerendered HTML,
  `PYRAMIDS_HTML`): a new 3D page needs its own if its first load must
  be kept light, and a move of the pyramids page needs them updated.
- Recount the lines (`node scripts/three-probes/count-lines.mjs`; a
  shared 3D folder should join its `FOLDERS`).
- Run the probes. They find the view by `[aria-roledescription="3D
  view"]` (the English interface) and its React hooks by shape: a ref
  whose `current` holds `viewer` and `orbit`, and the state holding
  `scene` and `camera`. Keep those, or update `FIBER` in
  `scripts/three-probes/lib.mjs`.
