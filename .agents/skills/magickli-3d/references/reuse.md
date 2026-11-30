# What is general, and what is not yet

Move, don't copy, when a second 3D view comes (the reuse rule in
SKILL.md). As of plan 110:

## Already general (`src/three/`)

- `viewer.ts`: no React, no tablet. Takes a scene, a camera, an
  environment and callbacks.
- `glide.ts`: pure; units are the view's.
- `orbit.ts`: knows a flat scene on the ground (y = 0) seen from above,
  its `bounds`, an `area` the point looked at may roam, a `detail` size
  for the closest zoom, and a `home` view. Its comments speak of
  tablets and squares, but its code takes these as options. A scene
  that is not a flat board (a figure to walk round, a hall) would need
  new modes, not new copies.

## General in effect, still under `tablets/`

- `FullWindow.tsx`, `fullWindowDialog.ts`: nothing tablet-specific; move
  to a shared folder (keep them outside `three/` so their chunks stay
  out of the lazy 3D JS).
- `View3DControls.tsx`: the row, the step buttons' hold, Full screen,
  the hint with "?", `isKeysKey`, `useMac`. Tablet-bound only in the
  hints' wording ("turn the tablet") and its CSS in
  `tablets.module.css`.
- `KeysWindow.tsx`, `KeysDialog.tsx`, `KeysDrawing.tsx`: the dialog for
  the shared key set. The drawing and table say "move across the
  tablet"; parameterise the words if a scene is not a tablet.
- `view3dBox.ts`: the box's colours and corners; the ratio function is
  the tablets'.
- The shell inside `three/Tablet3D.tsx`: the full window's history and
  focus, the cover, the keys dialog wiring, the hidden description.
  That is the part to lift into a shared `View3D` component when a
  second view comes; it is a good part of the file.

## Tablet-bound

`three/model.ts`, `three/pyramidGeometry.ts`, `three/tabletObject.ts`,
`three/highlights.ts`, `three/look.ts`, `three/marksSheet.generated.ts`
and `scripts/tablet3d/sheet.mts`, `stills/`, `pyramidSides*.ts`,
`PyramidsView.tsx`, `pyramidsPageData.ts`, `pyramidsStart.ts`, and the
3D switch in `tablets.tsx`. `look.ts`'s lighting and finish could become
a shared look if Gadi wants the same feel elsewhere.

## When moving

- Update `THREE_MODULES` in `scripts/threeChunks.ts` for a new 3D
  folder, and `lightImports.test.ts`'s paths.
- Recount the lines (the count's folders are `src/three/`,
  `tablets/three/` and `scripts/tablet3d/`; a shared 3D folder should
  join it).
- Run the probes; they find the view by `aria-roledescription="3D
  view"` and its React hooks by shape, so keep `Tablet3D`'s
  `live` ref and `{ scene, camera }` state or update `FIBER` in
  `scripts/three-probes/lib.mjs`.
