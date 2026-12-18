# src/three

Shared by the Enochian tablets, halls, officer studies and VR gateway

- `viewer.ts`: one WebGL 2 renderer in a box, drawing only when asked,
  ticking while something moves, moved between boxes, kept through a
  lost context. Draw every frame during a WebXR session.
- `orbit.ts`: the camera control for a flat scene seen from above:
  turn, tilt, zoom toward a point, move across the ground, the keys by
  position (`PLACES`, `ZOOMS`), touch, the wheel, clicks, the full
  window. The optional walk adapter takes over lens and ground motion.
- `glide.ts`: held keys and buttons as a pure function of time.
  Keydown arms movement. Keyup before 150 ms makes one step. A longer
  hold glides from rest without a step at either end. Buttons keep their
  300 ms threshold. Cancel pending taps on blur or a change of mode.

- `View3D.tsx` connects the viewer to shared controls, gesture cover,
  full window and keys dialog in `src/ui/view3d/`.

The hall uses `src/app/gd/halls/scenePlan.ts` and `_three/` beside it
(plan 118). The tablets' own 3D code is under `src/app/enochian/tablets/three/` and beside it in
`src/app/enochian/tablets/`.

**VR discovery.** [Plan 119](../../plans/119-vr-gateway.md) tracks
the public WebXR destinations for `/vr`. Update it when a headset
experience changes. Update [the directory](../app/vr/Launcher.tsx),
[spatial picker](../app/vr/_three/gateway.ts) and tests in the same
change. Use the public catalogue in order and preserve the veil until
explicit entry. Include the way in and the on-screen alternative.
Individual hall pages and the editor still use
[`Hall3D`](../app/gd/halls/_three/Hall3D.tsx), the session in
[`visit.ts`](../app/gd/halls/_three/visit.ts).

**Reuse rule.** Keep shared behaviour here or in the shared UI folder alongside its tests. Everything
here is loaded lazily and counted against the 3D view's size limits
(`scripts/threeChunks.ts`, `scripts/checkThreeBuild.mts`).

The map, the UX contract, the limits, what is general and what is not
yet, and how to check a change in a browser are in the `magickli-3d`
skill (`.agents/skills/magickli-3d/`), and the probes in
`scripts/three-probes/`.
