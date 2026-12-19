# What is general, and what is not yet

The tablet and hall share the following code as of plan 118.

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
  squares. The walk adapter delegates eye-level motion, reset and lens
  to the hall, keeping all input handling shared.
- `View3D.tsx` owns canvas placement, dialog state, history and focus.
  Pass the history key, description, hints and mode controls per view.

## Shared UI (`src/ui/view3d/`)

- `FullWindow.tsx`, `fullWindowDialog.ts` and `KeysWindow.tsx` load
  dialogs on demand with the shared `NotLoaded` fallback.
- `View3DControls.tsx`, `GestureCover.tsx` and `KeysDialog.tsx` accept
  mode-specific wording. Defaults describe the tablet.
- `view3dBox.ts` owns colours, corners and the tablet aspect ratios.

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
- Plans 118 and 119 set 200 KiB for tablets and 173 KiB + 32 bytes for halls gzipped.
  Keep shared dependencies in each total. Changes need owner approval.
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
