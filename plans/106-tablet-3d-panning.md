# Moving across the 3D tablet — 29 November 2026

Status: **signed off** by Gadi, 29 November 2026, revised after a fresh
review the same day; built after plan 104 lands. Builds on plans
101–103 and 105 (the point looked at is a ground point within a region,
and zooming heads for the pointer). Nothing is built yet.

## Why

Gadi, 29 November 2026: besides turning and tilting, "actually move
forward/backwards or left/right (i.e. the viewer, not the graphic)",
by mouse and keyboard, "for someone trying to explore the tablet
intimately, also as a potential target for scrying". Plan 105 left
"panning without zooming" out; zooming toward a pyramid already
carries the reader there, but cannot slide along a row.

The common way for an object is Sketchfab's and Google Earth's: the
plain drag turns, another drag moves across, and a set of keys moves
too. A first-person "fly" mode (WASD with mouse-look) suits a walk
through a temple, later, not one tablet.

## What the review found (29 November 2026)

A fresh review ran the real `orbit()` on a Watchtower's extent. The
grab is exact: the camera's distance depends only on the direction and
the zoom, never on the point looked at, so a pan moves the camera
rigidly, and "the point looked at moves by the ground under the press
less the ground under the cursor now" keeps the grabbed point under the
cursor (4e-15 squares over 40 moves). Three things in the first draft
were wrong:

- **A turn after a pan would drag the point.** Plan 105's region is
  T0 + s·(F − T0), with T0 worked out again for every direction; a share
  only just big enough for the panned point leaves it on the region's
  edge, and a 15° turn then moved it up to 0.7 of a square.
- **The grab cannot use `under()`**, which clamps the ground to F (the
  outermost squares' centres): a press on an edge square's outer half or
  on the plinth would stick.
- **Panning at the fitted zoom would do nothing**: `confine` ignores the
  share at a zoom of 1 or more, and any zoom ending at 1 or more sets it
  to nothing, zooming in included.

## The design

1. **Grab the ground.** Right-drag, Shift with the drag, or on a Mac
   Ctrl with the drag (its right-click), decided at the press, moves the
   view across the tablet so that the ground under the cursor stays
   under it: the point looked at moves by the ground under the press
   less the ground under the cursor now, worked out per event through
   the moved camera. It uses the ground hit unclamped (`under()` keeps
   its clamp for zooming; one helper with a flag); the point looked at
   is then kept on the tablet, axis by axis, so the view slides along an
   edge. The plain drag still turns. A right press without a drag
   chooses nothing.
   - **The sky and the horizon.** A press whose ray does not come down
     to the ground starts no grab; the hit is capped at the far plane; a
     move with no ground leaves the view as it is.
2. **Keys.** W, A, S and D by position (`KeyboardEvent.code`: Z, Q, S,
   D on AZERTY; the keys where W, A, S and D sit, on a Hebrew keyboard),
   and Shift with the arrow keys, move forward, left, back and right
   along the ground the way the reader faces (from the azimuth), a tenth
   of the view's width at its middle a press. The plain arrow keys still
   turn and tilt; Shift with "+" still zooms; Ctrl, ⌘ or Alt with a
   letter is left to the browser; a key during an IME composition does
   nothing. At a low tilt a forward step looks shorter than a sideways
   one; that is accepted.
3. **How far.** A pan opens the whole tablet: it sets the region's share
   to 1, so the point may be anywhere on F whatever the direction, and a
   turn never moves it. `confine` uses the share alone (no longer
   nothing at a zoom of 1 or more).
   - **Below the fitted zoom**, zooming works as plan 105's: zooming in
     keeps the point exactly; zooming out shrinks the share to nothing
     at the fitted zoom, ending at plan 102's centred framing.
   - **At or above the fitted zoom**, a zoom out shrinks the share
     smoothly, to nothing at the farthest zoom (2.5), rather than
     snapping to the centre; a zoom in keeps it. So a pan at the
     starting zoom stays until the reader zooms out, and the view eases
     back to the centre as they go.
   - **Reset** recentres at once.
4. **A new script, version or mirroring** (the same tablet's area) keeps
   the share and the point; **a new tablet** keeps the share and brings
   the point onto the new tablet; a resize keeps both.
5. **Turning** goes about the moved point.
6. **Touch** gains nothing: two fingers turn and pinch (plan 103), a
   pinch toward a spot moves there (plan 105), and one finger still
   scrolls the page inline. Android's long-press menu is left alone.
7. **The context menu.** Only a mouse's menu on the canvas is
   suppressed, so the keyboard's menu key and Shift+F10 on the view
   still open it; after a right-drag that moved, the next `contextmenu`
   on the document is swallowed once (Windows opens the menu on release,
   which may land off the canvas; to be checked there). Firefox's Shift
   with right-click, and its setting that keeps the menu, are left as
   they are: there, Shift-drag pans.
8. **No stray selection.** The canvas has `user-select: none` at all
   times, so a Shift-press does not extend the page's selection; the
   press itself is not cancelled, so it still focuses the view.
9. **The hints.** The mouse's hint gains moving ("Shift-drag or
   right-drag to move"; on a Mac, Shift-drag first); the keys' hidden
   description gains the moving keys, named by position in Hebrew. Both
   checked to wrap at 320 px in English and Hebrew.

10. **Plan 104's follow-ups**, from its last review, in the same files:
    after a preload, the first open draws the full window at once (the
    loaded dialog chosen at render time, not a lazy instance made before
    the preload), so the browser's full screen is asked for inside the
    click; a polite "Opening the full screen…" status while it loads,
    since `aria-busy` on a button is silent for most screen readers; the
    preload on `pointerdown` rather than `pointerenter`, so a scroll that
    starts on the button fetches nothing; and the busy button marked
    `aria-disabled` to match how it looks.

## Invariants

1. Zooming out to the fitted zoom after zooming in (plan 105), to the
   farthest zoom after a pan, or Reset, ends at plan 102's centred
   framing.
2. The point looked at stays on the tablet, and a turn or tilt never
   moves it.
3. The point under the cursor stays under it while grabbing.
4. The plain drag, the plain arrow keys, two fingers and one finger
   behave as now.

## Size ceiling

2,200 counted lines now (plan 104 at the ceiling). The grab, the keys,
the share rules, the sky, the context menu and the same-area rule come
to about 100. The ceiling is **2,300** (Gadi, 29 November 2026): it is
tight, so the count is taken before building, and if honest code goes
over, the number goes to Gadi rather than squeezed code.

## Tests

- `orbit.test.ts`: a right-drag, a Shift-drag and a Mac Ctrl-drag keep
  the grabbed ground under the cursor (zero drift, random directions and
  zooms, both tablets), presses on the plinth and beyond included; a pan
  at the fitted zoom moves the point, then turns of ±15° and ±45° and
  tilts from 12° to 89.5° leave it; a zoom in above 1 after a pan keeps
  it, a zoom out eases it to the centre at 2.5, a zoom out from below 1
  ends centred at 1, Reset at once; a press in the sky, and a drag up
  into it, near the horizon at 12°; a script toggle keeps the point, a
  tablet switch brings it onto the new tablet; the keys by code (AZERTY),
  along the facing, Shift with the arrows, Shift with "+" zooming, Ctrl
  with W left alone, a key mid-composition ignored; a right press
  without a drag choosing nothing.
- `Tablet3D.test.tsx`: the mouse's context menu suppressed on the
  canvas, the keyboard's menu not; the swallowed menu after a right-drag;
  the hints.
- **In the browser** (the CDP probes): a right-drag across the tablet at
  1,440 px, WASD, a turn after a pan, then a zoom out to the home
  framing; a Shift-press with text selected elsewhere.

## What Gadi chose (29 November 2026)

1. **Panning at any zoom**, the starting one included (design 3).
2. **Keys and the drag only**, no move buttons: the row is full on a
   phone, and a pinch already moves there.
3. **The ceiling raised to 2,300** counted lines, recounted before the
   build.
4. **Signed off**, to build after plan 104 lands, after a fresh review
   (done; this revision follows it).

## Not in this plan

A first-person fly mode, gliding to a square, the camera path and
video, WebXR.
