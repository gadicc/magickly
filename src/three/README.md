# src/three

The site's general 3D code, with no tablet in it:

- `viewer.ts`: one WebGL 2 renderer in a box, drawing only when asked,
  ticking while something moves, moved between boxes, kept through a
  lost context.
- `orbit.ts`: the camera control for a flat scene seen from above:
  turn, tilt, zoom toward a point, move across the ground, the keys by
  position (`PLACES`, `ZOOMS`), touch, the wheel, clicks, the full
  window.
- `glide.ts`: held keys and buttons as a pure function of time.

The Enochian tablets' own 3D code (the model, the mesh and its look,
the view component and its controls, the full window, the keys dialog,
the stills) is under `src/app/enochian/tablets/three/` and beside it in
`src/app/enochian/tablets/`.

**Reuse rule.** When a second 3D view comes, move what it shares into
this folder (pure code) or a shared component folder, with its tests,
rather than copying it, and keep every view to the same UX. Everything
here is loaded lazily and counted against the 3D view's size limits
(`scripts/threeChunks.ts`, `scripts/checkThreeBuild.mts`).

The map, the UX contract, the limits, what is general and what is not
yet, and how to check a change in a browser are in the `magickli-3d`
skill (`.agents/skills/magickli-3d/`), and the probes in
`scripts/three-probes/`.
