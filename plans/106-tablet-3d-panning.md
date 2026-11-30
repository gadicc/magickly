# Moving across the 3D tablet — 29 November 2026

Status: **built**, 30 November 2026, on `gate/106-panning` (see "As
built" at the end); **signed off** by Gadi, 29 November 2026, revised
after a fresh review the same day. Builds on plans 101–103 and 105 (the
point looked at is a ground point within a region, and zooming heads for
the pointer).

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
   framing. (As built: a move made at the farthest zoom has no zoom out
   left to ease it; Reset, or a zoom in and back out, recentres.)
2. The point looked at stays on the tablet, and a turn or tilt never
   moves a moved point (one the grab or the keys took there). (As built,
   after the second review: a point brought there by zooming alone turns
   with its region as plan 105's did.)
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

## As built (30 November 2026)

As designed, with these details the design left open or the code showed.

- **One move, three ways.** `slide()` in `orbit.ts` moves the point
  looked at, sets the share to 1 and places the camera; the grab
  (`grab()`, the ground under the press less the ground under the cursor
  now, through the camera as the last move left it) and the keys
  (`stepAcross()`) both go through it. `confine` uses the share alone.
  The grab uses `under(x, y, true)`: the ground unclamped and, for the
  grab only, held at the far distance (the hit is taken no further along
  the ray than `camera.far`, a sphere about the camera rather than the
  far plane itself, then set down on the ground), so zooming's `under()`
  is exactly plan 105's. A move keeps the point on F itself, not on F
  grown to T0 (after the review, L1, below).
- **The share rules** are `rescale`'s: below 1 plan 105's; at or above
  1 a zoom in returns at once and a zoom out multiplies the share by
  (2.5 − to) / (2.5 − from). `zoomAt` already splits a step at 1 both
  ways, so the two never mix. Measured in the browser: a move at zoom
  1 and Ctrl with the wheel out over the middle went 2.95, 0.80, then 0
  squares from the centre at 2.5, and back at zoom 1 the camera was
  where it is at home.
- **`fit()` needs no test for the same area.** Plan 105 lowered the
  share for a new tablet to what its zoom allowed; that line is gone, so
  every fit keeps the share, and `place()` brings the point into the new
  region. The same tablet in another script, version or mirroring has
  the same area, T0 and share, so its point is kept exactly (tested); a
  new tablet's point is taken onto its area, grown to T0 as plan 105's
  is.
- **Ctrl with the main button grabs on every platform,** not only on a
  Mac: it has no other meaning on the view, and `orbit.ts` knows nothing
  of platforms. The hint names only Shift and the right button.
- **Any grab's press chooses nothing,** Shift and Ctrl presses included,
  not only the right button's: the choice is made at the press, and a
  Shift-click that chose a square would surprise. A grab pressed above
  the horizon neither moves nor turns.
- **The keys:** W, A, S and D by `code` with or without Shift; Shift
  with an arrow by `key`; any other key as before. A step is a tenth of
  2·d·tan(fov/2)·aspect, d the camera's distance to the point looked
  at, which is the view's width at its middle on the ground since the
  screen's across is level. In the browser W and D each moved 1.657
  squares at home, S and A undid them exactly.
- **The menu.** `contextmenu` on the canvas is suppressed when its
  `pointerType` (Chromium's) is `mouse`, or, where the event does not
  say (Safari, a `MouseEvent`), when the last press on the view was a
  mouse's. After a right-drag that moved, a capture listener on the
  document swallows the next `contextmenu`, and is removed by it or by
  the next `pointerdown` or `keydown` anywhere: left armed until a menu
  came, it would have eaten the reader's next right-click on the page
  minutes later on Linux and macOS, which open the menu on the press.
  Windows itself is not checked.
- **Full screen** moved into `View3DControls.tsx` as `FullScreenButton`,
  which the stand-in also draws (disabled), with its polite status
  ("Opening the full screen…", Hebrew "המסך המלא נפתח…") in a
  visually hidden `role="status"` beside it. `FullWindow` picks the
  dialog when the window is first asked for in each attempt (a `useMemo`
  on `asked` and the attempt), so after a preload the first open draws
  the dialog in the click and asks for the browser's full screen there;
  a test holds it, and fails with the old memo. **On `pointerdown`:** a
  touch that starts a scroll on the button still sends `pointerdown`,
  so it still fetches; what the change stops is the fetch when a mouse
  merely passes over the button, or the page scrolls under a resting
  one.
- **`user-select: none`** is on `.view3d > canvas` always. In Chromium
  the probe's Shift-press kept the page's selection, but a control run
  with `user-select: text` put back on the canvas kept it too: Chromium
  does not extend a selection into a canvas either way, so the rule's
  effect is unproven there; Firefox and Safari are not checked.
- **Messages:** the three mouse hints gain "Shift-drag or right-drag to
  move" (Hebrew "גררו עם Shift או בלחצן הימני כדי לנוע על פניו"), the
  same order on a Mac; the keys' description gains "W, A, S and D or
  Shift and the arrows move across it" (Hebrew "המקשים שבמקום W, A, S
  ו־D באנגלית, או Shift עם החיצים, נעים על פניו"). At 320 px with a
  mouse each hint takes three lines, inline and in the full window, in
  English and with the Hebrew set in right to left (this page has no
  Hebrew edition, so the Hebrew was set into the page's hint by the
  probe).
- **Tests.** `orbit.test.ts`: the grab's zero drift by all three ways on
  both tablets from random sides and zooms (0.1 to 2.5) with presses on
  squares, on edge squares' outer halves and the plinth, and beyond
  (296 checks within 1e-6 px where the point was not held at an edge);
  a move at zoom 1, then turns of ±15° and ±45° and tilts from 12° to
  89.5°; zoom in above 1 keeping the point, toward the cursor too, out
  easing to the centre at 2.5 and the same camera as from home; out from
  0.5 ending centred at 1; Reset; the sky and a drag up into it at 12°;
  another script and a new tablet; the keys by code, AZERTY, a Hebrew
  layout's letter, Shift with the arrows and with +, Ctrl and ⌘ with W,
  composing; a grab's press without a drag; the menu rules. Tablet3D's:
  the canvas's menu, the focused view's, the swallowed one; a key
  through the view; the hints; Hebrew. The window's: the press preload
  and the first open drawn in the click; the status and
  `aria-disabled`.

- **The stills.** The fingerprint (plan 104) runs `orbit()` under Node,
  where there is no `document`, and disposes it; `dispose()` first
  failed there, so the menu's document listener is now added and
  removed only on a change (`awaiting`). The home camera is unchanged,
  so no fingerprint moved and no still was captured again. This guard
  came after the browser build below; in a browser it changes nothing,
  since adding a listener twice or removing one never added does
  nothing there either.

### After the review (30 November 2026)

A fresh review (Node probes on the real `orbit()`, in the session's
scratch folder) found no critical or high defect and these; each is
fixed or recorded here.

- **M1, a turn after a step out moved the point.** After a move (share
  1) any zoom out lowers the share, and T0, which moves with the
  direction, then carried the region past the point: a grab to a corner
  at 1.5, a zoom to 1.9 and a 45° turn moved it 1.50 squares; a move at
  1, one step out and a 15° turn, 0.10; the same from 0.6, 0.24. Plan
  105 had the same effect below 1. Now a turn or a tilt (`update`, when
  the azimuth or the elevation changes) raises the share, before
  `confine`, to the least that holds the point in the new region: along
  each axis the way off T0 over the way to that side's edge at a share
  of 1, the larger of the two, never over 1 (`hold`). Zooming out still
  brings it to 0 at 1 from below and at 2.5 from above, so invariant 1
  holds. At a share of exactly 0 (home, after Reset, after zooming all
  the way out) nothing is raised and a turn keeps plan 102's centring,
  as it must. Tested: a move at 1, 1.5 and 0.6, each followed by one
  step out, then turns of ±15° and ±45° and tilts from 12° to 89.5°, on
  both tablets, the point kept to 1e-9 and the zoom out then still
  ending at the centre; the test fails without the raise. The review's
  probes after the fix: 0.0000 squares for its cases B and d (from
  1.50, 0.10 and 0.24).
- **L1, the Union's T0 outside F.** From some sides the Union's T0 lies
  past F (by 0.352 of a square at 205°, tilted to 12°), and a moved
  point in that strip was pulled up to 0.35 by a −15° turn. A move now
  clamps the point onto F itself (`slide`), so a move from such a view
  shifts it once by up to 0.35, the lesser evil, and a turn never
  moves it after; tested at 205° and 12°, failing without the clamp.
- **L2, a move at the farthest zoom** cannot be eased back by zooming
  out, as there is no zoom out left: Reset, or a zoom in and back out,
  recentres (noted under invariant 1).
- **L3, a known asymmetry for Gadi.** A move made at a zoom of 1 or more
  is lost after a zoom in below 1 and back out to 1: below 1 plan 105's
  rule shrinks the share to 0 at 1, wherever it came from. Kept, as the
  plan's design 3 says; changing it would need a share that remembers
  where it was opened.
- **L4.** The menu's pointer is `pointerType || pressedBy`, so an empty
  `pointerType` falls back to the last press; tested, as is a menu named
  `mouse` after a touch's press (suppressed).
- **L5.** The grab's cap is the far distance along the ray, a sphere,
  not the far plane: the comment and this record say so.
- **L6.** Plan 105's As built note on zooming toward the pointer above 1
  after a move is reworded: exact while the share is 1, partly toward
  the middle once a zoom out has eased it (6.7 px for a zoom crossing 1
  toward a far corner, in the review's probe e, unchanged by M1's raise,
  which acts on turns only).
- **L7, Windows' chorded buttons.** A press decides the gesture, and a
  second button pressed during it changes nothing. The gap is the
  menu: on Windows, releasing the right button while the main one is
  still held opens the menu then, and the swallow is armed only when
  a right-button press ends a right-drag, so that menu shows if it
  lands off the canvas (on the canvas the mouse's menu is suppressed
  as always). Not fixed; recorded.
- **L8.** A grab pressed above the horizon now cancels any press left
  over (`cancel()`) before it returns.

### After the second review (30 November 2026)

A re-review of the fixes found them clean (in its randomised walks,
3,235 turns moved no held point, invariant 1 held exactly, and the
grab's drift stayed at 1e-12 px), with one behaviour to refine and
three lows.

- **Only a moved point is held** (the coordinator's decision, for Gadi
  to confirm). Holding every point at a share over 0 had moved the jump
  from the turn to the next zoom: one Ctrl-wheel tick in (to about
  0.905), a 45° turn and one tick out moved the point 0 then 2.09
  squares at once (2.12 at 90°), where plan 105's code had moved it
  1.20 then 1.00. `orbit()` now keeps a `moved` flag, set by a move and
  cleared when the share comes back to 0 (zooming all the way out, or
  Reset); `hold` acts only while it is set. A point brought there by
  zooming alone turns with its region exactly as plan 105's did: the
  review's probe g gives the same numbers on this code as on plan
  105's (1.20 and 1.00 at 45°; 1.15 and 0.99 at 90°). The coordinator
  proposed comparing the share with what a zoom alone gives
  (`byLeast(zoom)`); the flag says the same where they agree and is
  exact where they do not: a resize maps the zoom in its logarithm and
  leaves the share, so after a trip to the full window a zoom-only
  share and `byLeast` part, and their floating-point equality is
  fragile. Tested: a tick in toward the middle and turns of 45° and
  90°, and a zoom in toward a corner, a step out and turns of −45° and
  15°, on both tablets, each landing exactly where plan 105's rule puts
  it and some moving more than 0.3 squares; the test fails if every
  share over 0 is held. Invariant 2 now says "a moved point".
- **A resize holds a moved point too.** `fit()` for the same scene (a
  new box) runs `place` with the hold, as a turn does, since the new
  box moves T0. Tested: a move at 1 and at 0.6, a step out, then the
  full window at aspects 1, 0.8, 0.46 and 2.2 and back each time: the
  point kept to 1e-9 throughout and the camera back where it was; the
  test fails without it.
- **The Union's zoom path is recorded, not clamped.** From 205° at 12°
  one zoom step in toward the middle keeps the point at T0, which lies
  past F, and a −15° turn then pulls it 0.352. With the decision above
  that is plan 105's way for a point brought there by zooming alone, in
  which every turn carries the point with its region (up to 2.99
  squares in the review's probe f), so it is no longer an exception.
  Clamping onto F in the zoom path would have cost plan 105's
  exactness instead: a zoom toward the pointer from such a view would
  shift the picture by up to 0.35 under the cursor.
- **L7** is reworded above: the gap is the menu from a right button
  released while the main one is held.

**Size: 2,274 counted lines** (ceiling 2,300), from 2,172: `orbit.ts`
524 to 626 (604 before the first review's fixes, 622 before the
second's); `Tablet3D.tsx` stays at 402 (the button went to
`View3DControls.tsx`, outside the count). The lazy JS is **192.5 KB**
gzip (from 191.9; 192.4 before the review's fixes).

**Checked in Chromium** (headless, SwiftShader, a production build on
127.0.0.1:3486, the coordinator's CDP probes): the new pan probe 15 of
15 at 1,440 × 900 (a right-drag and a Shift-drag across the tablet with
the mouse moved there first, the grabbed ground's worst drift 0.0000
px; the right button's menu on the canvas suppressed and a right-click
on the page's text after it not; W, A, S, D and Shift with ↑; the 15°
turn button after a move leaving the point to 0; Ctrl and the wheel out
to 2.5 back to the centre and the home framing at 1; a Shift-press on
the view keeping the page's selection and focusing the view; no
sideways scroll); plan 105's `zoom-moved` 14 of 14; plan 103's touch
probe at 375 px light 20 of 20; plan 104's page probe 24 of 24; the
hints at 320 px, 6 of 6. After the review's fixes, on a new build
(lazy JS **192.5 KB** gzip) on 127.0.0.1:3488: the pan probe 15 of 15
(drift again 0.0000 px), `zoom-moved` 14 of 14, the touch probe at
375 px light 20 of 20, the page probe 24 of 24; after the second
review's, on another build (192.5 KB) on 127.0.0.1:3489, the same four
again: 15 of 15 (drift 0.0000 px), 14 of 14, 20 of 20 and 24 of 24.
**Not checked:** Windows (the menu on the
release), a Mac's Ctrl-click and trackpad, Firefox's Shift with the
right button, Safari, Gadi's phone, and the Hebrew interface on this
page, which has no Hebrew edition.
