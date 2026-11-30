# Closer, toward the pointer, and buttons — 29 November 2026

Status: **built**, 29 November 2026, on `gate/105-closer-and-controls`
(see "As built" at the end); **signed off** by Gadi, 29 November 2026
("Signed off, build both": this plan first, then 104), revised after a
fresh review the
same day (which measured the fit with the real `orbit()` and the
tablets' bounds; its scripts are in the session's scratch folder, not
the repository). Builds on plans 101 (the tablet in 3D), 102 (its look
and fit) and 103 (two-finger touch), and comes before plan 104 (the
pyramids' own page), whose stills take this view's box and framing.
Building on `gate/105-closer-and-controls`.

## Why

Gadi, 29 November 2026:

- "increase the allowed maximum zoom so people can zoom in even closer
  ... up to the point where a single pyramid takes up most of the
  screen". Zoom today always heads for the tablet's middle, so a deep
  zoom alone would only ever show the middle pyramids. He chose to pair
  it with zooming toward the pointer or the pinch.
- The box's ratio (plan 102's follow-up): at home the tablet fills the
  box's width and leaves a band above and below. He chose **about 1.6**,
  closing most of the bands with a little margin, from the side-by-side
  of today's 1.23 and 1.72 at 375 and 1,440 px.
- Zoom and turn buttons beside Reset and Full screen: **+, −, turn left
  and turn right**, as two joined pairs at the row's end (option B of
  the mock-up). They help mouse readers who never find Ctrl and the
  wheel, and give turning and zooming a single-pointer way without a
  path (WCAG 2.5.1).
- The full window crops the tablet top and bottom in a wide, short
  window (1,200 × 640, on the live site).

## What the review found

- **The crop is the fit working as designed.** Plan 102's fit leaves no
  margin: it puts the bounds exactly on the frame's edges along the axis
  that binds. Up to an aspect of about 1.72 (a Watchtower; 2.11 the
  Union) the width binds; beyond it the height does, and the plinth's
  near edge sits on the frame's bottom and the far corners on its top.
  At 1,200 × 640 (1.875) the vertical reach is exactly 1.000 of the
  half-frame; at 1,440 × 900 (1.6) it is 0.950. The full window's Reset
  and Close and its hint chip then sit on the tablet. The resize path is
  correct.
- **An offset added to plan 102's centre does not turn about the
  zoomed point.** The fitted centre is solved again for every
  direction and moves a long way (1.15 squares for a 15° turn, 1.64
  from home to straight down), so a turn would throw the zoomed pyramid
  out of the view.
- **The ratio's margin is not linear in the aspect** (perspective): a
  margin has to be measured from the fit, not divided out of it.

## The design

1. **A margin in the fit.** The fit keeps every bound within a share of
   the half-frame on both axes (`tan` shrunk in `fitting` and in the
   centring), about 0.93, so 3.5% of the frame each side, on every axis
   and at every aspect. This alone ends the crop.
2. **The full window's controls off the tablet.** The full window lays
   out its row (Reset, the buttons, Close) above the canvas and its hint
   below it, rather than over it, so nothing covers the tablet. Its row
   wraps at 320 px.
3. **The box's ratio** is the aspect at which, with the margin, both
   axes bind at home: about 1.56 for a Watchtower and 1.91 for the
   Union (the review's measurements at a reach of 0.93; "about 1.6"
   as Gadi chose). `Tablet3DLoader.test.tsx` derives them by running
   `orbit` on the real bounds, so they cannot drift from the fit. Where
   the inline `max-height` cap binds, the box is wider than the ratio
   and the fit's margin still holds.
4. **How close.** The least zoom (camera distance over the fitted one)
   becomes, for each tablet, the smaller of today's 0.25 and the zoom at
   which one square, across, spans about 80% of the view's shorter side
   at home. A Watchtower comes to about 0.13 (from 0.25). The Union,
   whose squares already fill most of the view at 0.25, keeps 0.25:
   nothing gets shallower. The camera's floor above the tops (plan 102)
   still holds, and `near` already follows the distance.
5. **The point looked at is a point on the ground.** It no longer
   follows plan 102's per-direction centre while zoomed in:
   - **Turning and tilting keep it where it is**, so the pyramid zoomed
     into stays in the middle while the reader turns about it.
   - **It stays within an allowed region** that grows as the reader
     zooms in: with F the rectangle through the centres of the
     outermost squares, T0 plan 102's centre for the current direction,
     and s(z) = clamp((1 − z) / (1 − least), 0, 1) for the zoom shown
     z, the point lies in T0 + s(z)·(F − T0). At the least zoom the
     whole of F is reachable (a corner pyramid can be centred); at zoom
     1 or more the region is T0 alone, so zooming back out always ends
     at plan 102's centred framing.
   - **Reset** sets it to T0, as does any zoom of 1 or more.
6. **Toward the pointer.** A zoom toward a ground point P moves the
   point looked at to P + k·(target − P), k the zoom after over the zoom
   before (after the limits and the floor), so the point under the
   cursor stays under it: exactly, for the whole line of sight, since
   zooming does not turn the camera. Zooming in keeps the point inside
   the allowed region by convexity; zooming out at the same point
   retraces; zooming out elsewhere is clamped toward T0. A step that
   crosses zoom 1 from below is split at 1.
   - **Which inputs:** Ctrl or ⌘ with the wheel (and the full window's
     plain wheel) toward the cursor; Safari's trackpad pinch toward its
     `clientX`/`clientY`; two fingers toward their midpoint, stepped per
     event (turn first, about the kept point, then zoom). The keys and
     the + and − buttons zoom toward the middle of the view, which
     leaves the point where it is.
   - **A cursor off the tablet** (the ground beyond it, or in front of
     the plinth) zooms toward the nearest point of F; above the horizon
     (below about 15° of tilt), toward the middle.
7. **A new tablet, or a resize, while zoomed.** `fit` clamps the zoom
   to the new tablet's range and projects the point into its region (a
   Watchtower's corner does not lie on the Union).
8. **The buttons.** Two joined pairs at the inline row's end: zoom out
   and zoom in, then turn left and turn right, each pair a named group
   ("Zoom", "Turn"), each button named and titled ("Zoom in", "Turn
   left"…), with `touch-action: manipulation`. They call an explicit
   `step()` of the orbit, as the keys do: a 15° turn, a zoom by 1.25
   toward the middle. At a limit a button does nothing, as the keys.
   - **Right to left:** the turn pair keeps its physical order (left
     then right, `dir="ltr"`) and its icons are not mirrored, so "turn
     left" is on the left in Hebrew too.
   - **No tooltips from MUI** unless measured within the lazy budget:
     `aria-label` and `title` otherwise.
   - **Tilting** keeps no single-pointer way (the drag, two fingers and
     the arrow keys tilt): the gap is recorded, not closed, by Gadi's
     choice of four buttons.
   - The row's height on a phone (`--view3d-row`) allows for its second
     line.

## Invariants

1. Zooming back out to the fitted zoom always ends at plan 102's
   centred framing, from any point zoomed toward.
2. The point looked at stays on the tablet (within F); at home, every
   bound lies within the fit's margin.
3. The point under the cursor or the fingers stays under it while
   zooming in below the fitted zoom (above it the region is T0 alone,
   so a zoom there heads for the middle; As built).
4. One finger on the inline view still scrolls the page (plan 103).
5. The keys, two fingers and the full window behave as now, besides
   zooming toward the pointer, the deeper limit, the margin and the
   full window's controls moving off the tablet.

## What Gadi chose (29 November 2026)

- **The full window's controls in a row above the tablet and its hint
  below**, nothing over the tablet (design 2).
- **Four buttons, no tilt buttons**; the tilt gap is recorded (design 8).
- **The ceiling raised to 2,200** counted lines, recounted after the
  build.
- **Signed off**, built before plan 104.

## Size ceiling

1,982 counted lines now, ceiling 2,000. The margin, the ground point
and its region, zooming toward a point from four inputs, the buttons and
the full window's layout come to perhaps 150–200. The ceiling is
**2,200** (Gadi, 29 November 2026), recounted after the build. The lazy
JS stays under 200 KB gzip (187.7 KB; the icons are four small SVG
paths).

## Tests

- `orbit.test.ts`:
  - the margin: at home every bound within 0.93 of the half-frame at
    aspects 0.46, 1.0, 1.6, 1.875, 2.2 and 812 × 375;
  - the least zoom: a Watchtower's square spans about 80% of the shorter
    side; the Union keeps 0.25;
  - zooming in toward random points of F leaves no drift of the point
    under the cursor; in and out at the same point retraces; out
    elsewhere ends exactly at T0 at zoom 1; a corner pyramid can be
    centred at the least zoom;
  - at the least zoom, a 15° turn and a tilt from 12° to 89.5° keep the
    pyramid looked at in the middle;
  - a cursor beyond the tablet, in front of the plinth, and above the
    horizon; Safari's pinch toward the pointer; two fingers toward
    their midpoint with a turn;
  - switching from a Watchtower zoomed into a corner to the Union;
  - the near plane, the floor and the far plane at the new least zoom
    with the point at F's corners;
  - `step()` for each button.
- `Tablet3D.test.tsx`: the four buttons and their groups, named (Hebrew
  too), inline and in the full window; the turn pair's physical order
  right to left; the full window's row and hint outside the canvas.
- `Tablet3DLoader.test.tsx`: the ratios derived from `orbit`.
- **In the browser** (plan 103's CDP script, extended): zooming toward
  a corner pyramid by wheel and by pinch until it fills the view, then
  turning about it, then back out to the home framing; the buttons by
  mouse and by tap; the full window at 1,200 × 640, 1,440 × 900, 800 ×
  1,000 and 812 × 375 with nothing over the tablet; 320, 375, 768 and
  1,440 px, light and dark, and the Hebrew interface.
- The lazy JS measured after the build.

## Mock-up

The row at 320, 375 and 1,440 px, light and dark (29 November 2026):
A, each icon its own button after Reset and Full screen, which on a
phone leaves one stranded on a line of its own; B, two joined pairs at
the row's end. Gadi chose B.

## What plan 104 takes from this

The box's ratios (and so each still's size and a picker's change of
height between Fire and the Union), the home framing with its margin,
the four buttons in the row under the view, and `Tablet3D.tsx` changes:
plan 104 is built, and its stills captured, after this lands. A
1,200 × 630 card needs the margin first.

## Risks

- **The home picture gets a little smaller** everywhere, by the margin
  (about 7% of the frame across both edges).
- **The full window's look changes**: its controls move from over the
  tablet to a row above and a hint below.
- **Zooming toward a point at a low tilt**, near the far edge, moves the
  view a lot per step; the region bounds it.

## Not in this plan

Panning without zooming, gliding to a square, tilt buttons, the camera
path and video, WebXR.

## As built (29 November 2026)

As designed, with these departures and details the design left open or
the code showed. The numbers were measured by running the real `orbit()`
under Node on the tablets' bounds (`tabletExtent`), as the review did.

- **The box's ratios are 1.67 and 2.06, not 1.56 and 1.91.** Design 3
  defines the ratio as the aspect at which, with the margin, both axes
  bind at home; measured with the built fit that is 1.6728 for a
  Watchtower and 2.0584 for the Union. The review's 1.56 and 1.91 were
  the aspects at which the old fit, with no margin, reached 0.93 of the
  half-frame up while the width bound at 1.0; with the margin in the fit
  those aspects reach 0.93 across and only 0.88 up, a band of about 6%
  of the frame above and below on top of the margin. `tablet3DRatio` is
  1.67 and 2.06, which leaves the fit's 3.5% margin on all four sides
  and no band, and `Tablet3DLoader.test.tsx` derives both by halving on
  the real orbit (within 0.005). If Gadi prefers the slightly taller
  1.56 box, it is that one line and the test's definition. Plan 104's
  stills take whichever lands.
- **The margin** shrinks `tan` in `fitting` only (`FIT_REACH`, 0.93).
  The centring balances the bounds' angles at the fitted distance and
  uses no `tan`, so it needed no change; on the axis that binds it
  lands on 0.93 exactly (tested at every aspect the plan lists, on both
  tablets).
- **The Union comes closer than 0.25 in a squarish or tall window.** The
  rule, the smaller of 0.25 and the zoom at which a square spans 80% of
  the shorter side, gives the Union 0.25 at any aspect over 1.35, so in
  its own box, but less in a square or portrait full window (0.192 at
  1.0, 0.205 at 0.46), where a square is otherwise small. The rule is
  kept as written; the plan's "the Union keeps 0.25" holds inline.
  Noted for Gadi: only a square or portrait full window takes the Union
  closer than 0.25.
- **The region's F takes in T0.** For the region to grow with the zoom
  (each region holding those further out, which is what keeps a zoom in
  toward a point of F exact), T0 must lie in F. It does not always: the
  Union, seen from some sides in its own box, is centred over its outer
  rows, up to 1.24 of F's half-size (a Watchtower stays within 0.82 at
  its box). F is grown to the rectangle of F and T0, so invariant 2
  reads "on the tablet" there rather than strictly within F.
- **The region's share is the orbit's own state** (after the review,
  findings M1 and M2), not s(z) worked out again from the zoom and the
  least zoom on every move. Only zooming changes it. A zoom in by k
  toward a point of F makes it the larger of k·s + 1 − k (which holds
  the point the zoom moves to, so zooming in never moves it again) and
  (1 − z) / (1 − least) (so it reaches 1 at the least zoom); a zoom out
  shrinks it in proportion to the way left to 1, where it is 0, so
  invariant 1 holds. Turning and tilting leave it alone, so tilting
  down to the floor moves nothing, and a small step out from a view the
  floor holds back moves the point a little, not a third of a square
  (M1: one ×1.01 tick on the Union tilted to 12° had jumped 28 px).
  A resize keeps the share and maps the zoom from the old range to the
  new (the least zoom to the least, 1 to 1, evenly in the logarithm),
  so a pyramid brought to the middle stays there through the full
  window and back (M2: it had been pulled 0.3 squares inward for good).
  A new tablet takes the zoom into its range and the share down to what
  its zoom allows, as before.
- **Above the fitted zoom** the region is T0 alone, so a zoom toward
  the pointer there heads for the middle; invariant 3 holds below it.
  (Plan 106 changes this: a move across the tablet opens the whole of F
  at any zoom, `confine` uses the share alone, and at or above 1 a zoom
  in keeps the share while a zoom out shrinks it to 0 at the farthest
  zoom, 2.5. Below 1 these rules stand, so zooming out to 1 still ends
  at T0. Just after a move, while the share is 1, a zoom toward the
  pointer above 1 keeps the point under it; once a zoom out has eased the
  share, it heads partly for the middle (a zoom crossing 1 toward a far
  corner drifted 6.7 px in plan 106's review). A turn or a tilt, and a
  resize, now raise the share as far as keeps a moved point where it
  is, below 1 too; a point brought there by zooming alone still turns
  with its region as described here, so from the sides where the
  Union's T0 lies past F (by 0.35 at 205°, tilted to 12°) a zoom toward
  the middle and a turn move it, as they always did. Plan 106's As
  built has the reasons.)
- **A step across 1 is split both ways**, not only from below: zooming
  in from above 1 is where it matters (the part below 1 then starts
  from T0, as a zoom from 1 does, and finds the ground under the cursor
  again from there); zooming out ends at T0 either way.
- **The browser's drift: whole pixels.** In Chromium a wheel event's
  `clientX` and `clientY` are whole pixels (CDP's fractional cursor is
  truncated: 260.99 arrives as 260), and Safari's gesture events are the
  same. A zoom keeps the ground under the point it is given, so a cursor
  a pixel off is magnified into a drift of a pixel for every 1×: 8.2 px
  at the least zoom in the coordinator's probe. Pointer events carry the
  fraction, so the orbit keeps the mouse's last place from them and
  takes it for a wheel or a gesture within a pixel of it. A real mouse
  always moves before it wheels; with the probe's cursor moved there
  first the drift is 0.00 px at every step. The probe as written, which
  sends wheel events alone at a fractional point the page is never told
  of, still shows 8.2 px: no fix in the page can see that fraction.
- **Above the horizon** is a ray through the cursor that does not
  descend; it zooms toward the middle. A ray meeting the ground beyond
  the tablet or in front of the plinth zooms toward the nearest point
  of F.
- **Two fingers step per pointer event.** Each finger's move is its own
  event, so the midpoint and the spread waver by a step between them;
  over a pinch the point between the fingers stays within a pixel of
  them (in a 167 px box), and a two-finger turn at the least zoom moves
  the point looked at by under a fiftieth of a square (both tested).
- **The turn buttons** are named and drawn by how the tablet turns
  seen from above: on the left "Turn anticlockwise" (↺, the right arrow
  key's step), on the right "Turn clockwise" (↻, the left arrow key's
  step and a drag to the left). The review (M3) found the first build's
  arrows running against their turns; built with each arrow following
  its turn ("Turn left" as ↻), Gadi chose the mock-up's order instead,
  ↺ on the left (29 November 2026), and the buttons were renamed so
  that neither the name nor the arrow says otherwise than the turn.
- **The full window's row** is Reset, Close, then the pairs, so at
  320 px the pairs share the second line as they do inline; a hovered
  or focused button of a pair is raised over its neighbour so their
  shared border shows.
- **`step()`** takes `"left"`, `"right"`, `"up"`, `"down"`, `"in"` or
  `"out"`; the keys go through it too, so a key and a button are one
  code path. The buttons are MUI `Button`s already on the page (no
  `ButtonGroup`, no `Tooltip`), named by `aria-label` and titled by
  `title`, with four small SVG paths drawn for them; the pairs are
  `role="group"` divs joined by CSS.
- **`tabletExtent(columns, rows)`** in `tabletObject.ts` gives a
  tablet's bounds and its area (the outermost squares' centres), for the
  view and for the ratio's test.
- **The row's allowance** (`--view3d-row`) is 76 px under 480 px with a
  mouse and 104 px with a touch screen (two lines), else 40 px and 52 px
  as before.
- **Messages:** "Zoom", "Turn", "Turn anticlockwise" and "Turn
  clockwise" are new (Hebrew "זום", "סיבוב", "סיבוב נגד כיוון השעון",
  "סיבוב בכיוון השעון"); "Zoom in" and
  "Zoom out" are shared with the hall's pan and zoom ("התקרבות",
  "התרחקות").

Measured (home, 45°):

| Tablet | Ratio (both axes bind) | Least zoom in its box | At 1.0 | At 0.46 |
| --- | --- | --- | --- | --- |
| Watchtower | 1.6728 (1.67) | 0.126 | 0.081 | 0.087 |
| Union | 2.0584 (2.06) | 0.25 | 0.192 | 0.205 |

**Size: 2,188 counted lines** (ceiling 2,200), from 1,982: `orbit.ts`
365 to 524, `Tablet3D.tsx` 397 to 437, `tabletObject.ts` 365 to 372
(2,157 at the first build; the review's fixes added 31). The lazy JS is
188.8 KB gzip.

**Checked in Chromium** (headless, SwiftShader, a production build,
the coordinator's CDP probes): zooming toward a pyramid by the wheel
keeps it under the cursor to 0.00 px when the mouse has moved there;
the corner, the turn button about it, back out to the centred framing,
Reset, the zoom buttons, a pinch toward the fingers, 44 px and 24 px
targets, no sideways scroll at 320 px and nothing over the tablet in
the full window at 1,200 × 640, 1,440 × 900, 800 × 1,000 and 812 ×
375 (14 of 14 with the mouse moved first; the corner check fails at
8.4 px with wheel events alone, as above); plan 103's touch probe at
320, 375 (dark), 768 and 375 right to left, 20 of 20 each; the full
window's row at 320 px. **Not checked:** Gadi's phone, Safari, and
the look in light and dark beyond the probes' shots.
