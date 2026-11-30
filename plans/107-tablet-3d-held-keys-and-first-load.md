# Held keys and a lighter first load — 30 November 2026

Status: **built** on `gate/107-held-keys`, 30 November 2026 (see "As
built" at the end); **signed off** by Gadi the same day ("Signed off,
build it"), revised after a fresh review and his choices. The rates and
times await his feel. Builds on plans 101–106: the keys and buttons of
plans 101, 105 and 106 (each press one fixed step), the pyramids page of
plan 104 and its first load.

## Why

Gadi, 30 November 2026, after trying plan 106: "make the keys behave
more like a game vs current behaviour where each key just moves
whatever by a fixed amount … hold down the keys to continue moving
smoothly". Also plan 104's follow-up: the pyramids page's first load
(324 KB gzip against 273 KB for `/about`).

## What Gadi chose (30 November 2026)

1. **Every key glides while held**: W, A, S, D and Shift with the
   arrows move; the arrows turn and tilt; + and − zoom.
2. **The buttons glide while held too.**
3. **A tap is today's exact step, then a glide**: a press moves exactly
   one step at once, as now; still held after about 0.3 s, the motion
   glides on smoothly from rest. Predictable for keyboard, voice and
   screen-reader users, whose keys arrive as instant presses, and the
   same for keys and buttons (the review's recommendation; it is the
   system's own key repeat, made smooth).
4. **The light entry now** (about 9 KB off the first load), the bigger
   saving as a follow-up.
5. **A ceiling of 2,400** counted lines, raised to **2,650** after the
   build and its review (2,606; the review found 10–15 lines of honest
   simplification, done).
6. **The speeds as built**: "Feels right" (after trying the first build).

## What the review found (30 November 2026)

The core is sound: motion by rate composes exactly with plan 105's and
106's rules (180 small zoom frames ended where 3 in and 5 out steps did,
crossing zoom 1 after a move; a 45° turn in 90 frames matched three
steps, for the view and a moved point). It found: a timed "nudge" for a
tap would spread twentyfold with timing and give instant presses almost
nothing (so Gadi chose the exact step); held keys would fight a drag,
a grab, two fingers or a pinch, each of which recomputes the view from
its start; a key's release could be lost when the full window closes;
nothing runs once a frame yet; and the light entry saves about 9 KB,
not the whole gap, while moving `tabletQuery` would push the lazy code
over its ceiling.

## The design: held keys and buttons

1. **Step, then glide.** A keydown moves one exact step at once
   (instant under `prefers-reduced-motion`, otherwise eased over about
   0.1 s), as plans 101, 105 and 106 define it. If the key is still
   down after about 0.3 s, the motion glides from rest, easing in, at
   a rate a second: moving about half the view's width (at its middle),
   turning about 60°, tilting about 45°, zooming ×2. On release it
   eases out over about 0.1 s. The rates and times are constants, set
   by Gadi's feel on a first build.
2. **Several at once.** Held motions combine (W with D moves
   diagonally at one key's speed; an arrow while moving turns while
   moving); opposite keys cancel. One orbit API, `hold(source, motion,
   on)`, serves keys and buttons, so "never faster than one" lives in
   one place.
3. **Keys by code.** A held key is tracked by `code` (falling back to
   `key` where `code` is empty) and its meaning fixed at keydown, so
   letting go of Shift does not turn a held move into a tilt, and `+`
   becoming `=` does not lose its release. Repeated keydowns
   (`event.repeat`) step nothing but are still claimed (the page does
   not scroll), and re-arm a key let go while still physically held.
4. **Letting go everywhere.** Keyups are heard on the document (capture
   phase), not only on the view. All held motion stops on the view's
   blur, the window's blur, a hidden page, a modifier (Ctrl, ⌘, Alt,
   AltGraph) going down, a context menu, the full window opening or
   closing, and dispose. Reset also stops any ease-out, so it lands
   exactly on home.
5. **Not against a drag.** While a mouse drag or grab, two fingers or a
   pinch is under way, held motion pauses (the keys stay held) and
   resumes when it ends, since those recompute the view from their own
   start.
6. **One loop.** The viewer gains a `tick(time)` called each frame
   before drawing, which says whether to go on; elapsed time comes from
   the frame timestamps, capped at 0.1 s; easing uses time constants
   (`1 − e^(−dt/τ)`); a frame draws only when the camera changed (a held
   key against a limit keeps ticking without drawing); the loop stops
   when nothing moves, on dispose and on context loss.
7. **The buttons.** A tap is a click and steps, as now. Held by the
   primary pointer past about 0.3 s, a button glides as its key does;
   the click that follows a hold steps nothing (a flag set by the hold,
   not `detail`). No pointer capture: the hold stops on `pointerup`,
   `pointercancel`, `pointerleave`, `lostpointercapture`, blur and a
   hidden page. The steps group has `user-select: none` and
   `-webkit-touch-callout: none`, and blocks a touch's context menu, so
   a long press on a phone glides rather than selecting. Enter on a
   focused button repeats its steps at the system's rate, and Space
   steps once, as now.
8. **Copy.** The keys' hidden description gains "hold to keep going";
   the hints are unchanged.

## The design: a lighter first load

9. **A light entry in `magick-components`**, constants only: the pyramid
   colours (with their Regardie p.294 citation), the top's proportions
   and the highlight colours, at a path whose name will stay true
   (`magick-components/enochian/tabletStyle`); `tabletSvg.tsx` imports
   them from there and `enochian/Tablet` re-exports them unchanged.
   Additive: a minor release, 0.10.0, with a release note and a README
   row as 0.9.0 had for its new entry; added to both `exports` and
   `publishConfig.exports`. Publishing stays Gadi's.
10. **Imports.** `PyramidKey.tsx` and the 3D code (`model.ts`,
    `pyramidGeometry.ts`, `highlights.ts`, its types by `import type`)
    take the constants from the light entry; `PyramidDrawing.tsx` too,
    for consistency. `tabletQuery` stays where it is.
11. **Measured** with a webpack production build: the aim is about 9 KB
    off the pyramids page's first load and the lazy 3D code at about
    193 KB or less, recorded in plan 104's follow-up.
12. **The follow-up**, recorded for later: build the pyramids' sides on
    the server into the views the page already passes down, the lever
    for the rest of the gap.

## Invariants

1. A tap of a key or a button moves exactly one step, as before.
2. Nothing moves once every key and button is let go (after the
   ease-out), whatever focus or window does meanwhile.
3. Holding two keys never moves faster than one.
4. The view draws only while something moves.
5. The meanings of keys, buttons, drags and fingers are as now.
6. `magick-components`' existing exports are unchanged.

## Tests

- The held motion as a pure function of (state, elapsed time), tested
  without a fake animation frame: rates after the ease-in, the
  ease-out, combination at one speed, opposite keys, the cap on a long
  frame.
- `orbit.test.ts`: keydown and keyup in the same tick move exactly one
  step (the 29 existing key tests unchanged); held past 0.3 s glides;
  `event.repeat` claimed and stepping nothing; meaning fixed at
  keydown across Shift; the document's keyup, blur, hidden page,
  modifier, context menu, full window and dispose all let go; held
  motion pauses during a drag, a grab, two fingers and a pinch; the
  share rules after held moves and turns; draws only when the camera
  changed.
- `Tablet3D.test.tsx` and the controls: a button tap steps, a hold
  glides and its click steps nothing, Enter repeats, `pointercancel`
  and leaving let go; a screen reader's click (no pointerdown) steps.
- `magick-components`: the new entry's constants are the same objects
  `enochian/Tablet` exports; a static guard that `tablets/three/**`,
  `PyramidKey` and `PyramidsView` import no values from
  `enochian/Tablet`.
- **In the browser** (the CDP probes): hold W for a second and measure
  the distance against the rate; hold an arrow and measure the turn; a
  tap of each key equals its step; hold a button by mouse and by touch;
  close the full window with W held; the first load and lazy JS from a
  webpack build.

## Size

2,274 counted lines now; the ceiling is **2,400** (Gadi, 30 November
2026), recounted after the build. The buttons' hold lives in
`View3DControls.tsx`, outside the count; the light entry is in the
package.

## Feel

A mock-up cannot show motion: the first build is opened in the browser
pane for Gadi to try, and the rates and times are tuned to his feel
before landing. He tried it on 30 November 2026: "Feels right", so the
first values stand (`HOLD` in `src/three/glide.ts`).

## Not in this plan

Mouse-look or a first-person mode, gamepads, gliding to a square, the
pyramids' sides built on the server (item 12).

## As built (30 November 2026)

As designed, with these details the design left open or the code
showed.

- **The motion is `src/three/glide.ts`**, pure: `toward` combines what
  is held (directions added, so opposites cancel; turn, tilt and zoom
  each within ±1; the move along the ground at most 1 in length, so W
  with D goes diagonally at W's speed, and a key and a button held for
  one motion go at one speed); `glide` eases each axis' speed toward it
  by `1 − e^(−dt/τ)` and moves by the speed's exact integral over the
  frame; a hold joins the glide at the moment within a frame that it
  reaches the delay, and an ease in is never rounded, so the way a held
  key goes does not depend on the frames (after the review, M1);
  `settle`
  lands a press's step, the same share of what is left each frame and
  the rest at once at 0.1 s, so a press moves exactly its step. Its
  units are the view's: widths of the view at its middle along the
  ground, radians round and up, the logarithm of the zoom.
- **The constants**, all in `HOLD` in `glide.ts` for tuning to Gadi's
  feel: the delay **0.3 s**; the glide's ease in **τ 0.1 s** and ease
  out **τ 0.035 s** (95% in about 0.1 s; easing out, a speed under 1%
  of the rate is taken as stopped, so an ease out ends within about
  0.16 s);
  a step's ease **τ 0.025 s**, landed by **0.1 s**; the rates a second
  **0.5 of the view's width** across and ahead, **60°** round, **45°**
  up and down, **×2** zoom. The viewer's longest frame counted is
  `LONGEST_FRAME`, **0.1 s**, in `viewer.ts`.
- **One step.** A press's step is `glide.ts`'s `STEP`, a tenth of the
  view's width, 15° or ×1.25, whether it lands at once or eased: the
  old table of steps in `orbit.ts` is gone and an instant step goes
  through the same `apply` as a glide's frame. The 29 key tests and the
  rest of `orbit.test.ts` pass unchanged. A zoom within 10⁻⁹ of 1 is
  taken as 1 (`zoomAt`), so a zoom eased or held in parts back to the
  fitted zoom leaves the share at 0 exactly, as a step does.
- **Eased steps only where motion is welcome.** The page passes
  `smooth`, true where `(prefers-reduced-motion: no-preference)`
  matches, so a step lands at once under reduced motion and wherever
  the browser cannot say (jsdom among them, which keeps the existing
  tests' instant steps). The glide itself runs under reduced motion
  too: it moves only while the reader holds a key or a button.
- **`hold(source, motion, on)`** keeps each hold by its source, a key's
  `code` (its `key` where `code` is empty) or a button's
  `button:<kind>`, with its meaning fixed when it began. Let go of by
  `letGo` (below), a hold is marked stopped rather than forgotten, until
  its key's or button's own release: a key's next repeat takes it up
  again with its meaning, gliding at once from rest, and a button's
  release still says it glided, so that its click is swallowed after a
  window's blur too. The page's listeners below are attached only while
  some hold is not let go of (after the review, L2).
  `hold(…, false)` answers whether that source glided.
- **Letting go.** While anything is held, the orbit listens on the
  document (capture) for keyups and for a modifier going down (Ctrl, ⌘,
  Alt by their flags or key, AltGraph by its key or
  `getModifierState`), for the page hidden, and on the window for its
  blur and for a menu. **A menu lets go only if it will show:** one the
  view keeps off (a mouse's on the canvas, the menu swallowed after a
  right-drag, a touch's long press on the step buttons) has its default
  prevented by then and changes nothing, so the listener is on the
  window in the bubble phase. **The view's blur lets go of the keys
  only** (`letGo("keys")`): a press on a step button takes the focus
  from the view, and must not stop its own hold. The full window
  opening or closing lets go of everything at once, with no ease out
  into the new box. Reset stops every ease and lands exactly home; a
  key still held glides again from rest. **A mouse press on a step
  button takes the focus**, so it lets go of a key held on the view: W
  held with a step button pressed by the mouse stops W in Chromium
  (the orbit test of W with a button models a state the page reaches
  only by touch, which does not move the focus). **A menu whose event's
  propagation is stopped before the window** shows without letting go
  (L4 and L5 of the review, recorded).
- **Paused** (design 5) while a mouse is pressed on the view (from the
  press, not only once it drags, since a drag works out from the view
  at its press), a finger turns in the full window, two fingers are
  down, or Safari's pinch is on (`gesturestart` to the new
  `gestureend`): speed 0 and a step's rest kept, frames still asked
  for while a key is held. A pinch whose `gestureend` is lost pauses
  until the next press on the view or the last finger up (L8).
- **The loop.** The viewer gains `tick` (an option) and `animate()`:
  each frame calls `tick(dt)`, `dt` from the frames' times (the first
  from when the loop was asked for) and at most 0.1 s, then draws only
  if a frame was asked for (`invalidate`) or the camera's matrices
  changed; it stops when `tick` says so and no frame was asked for
  during the last (L6), on a lost context and on dispose. A press's step and a button's hold ask for frames by
  `animate`, so a key held against a limit ticks without drawing.
- **The buttons** (`View3DControls.tsx`): the main pointer's press
  holds `button:<kind>`; `pointerup`, `pointercancel`, `pointerleave`,
  `lostpointercapture` and that button's own blur let it go. Only the
  button held is let go by a blur: in Chromium, and Firefox on Windows
  and Linux, a press on one button while another has the focus comes
  before the other's blur, which had ended the new hold at once (the
  review's H1). A hold that glided and came up on its button
  (`pointerup`, the only release a click follows) swallows a click on
  that button within a second (`SWALLOW_MS`); the button's next press
  or key clears it, so Enter and Space step as before, and a hold whose
  pointer left and came up elsewhere swallows nothing (L1). The steps
  group has `user-select: none` and `-webkit-touch-callout: none`, and
  prevents a menu whose `pointerType`, or failing that the last press
  on the group, is a touch.
- **Copy.** The keys' description reads "…and + and − zoom. Press a
  key for one step, or hold it to keep going. 0 resets the view, and in
  full screen Esc leaves it." (Hebrew "…ו־+ ו־− מקרבים ומרחיקים. לחיצה
  על מקש מזיזה צעד אחד, והחזקתו ממשיכה הלאה. 0 מאפס את התצוגה,
  ובמסך מלא Esc יוצא ממנו."; L9). The hints are unchanged.
- **Two quick opposite presses.** A press the other way while a step
  still eases first lands what is left of the earlier one, so at a
  limit (the closest zoom, the highest tilt, the tablet's edge) + then
  − within 0.1 s steps out once rather than cancelling (L3).
- **The light entry** `magick-components/enochian/tabletStyle`
  (`tabletStyle.ts`, constants only: `PYRAMID_COLOURS` with its p.294
  citation, `PYRAMID_TOP`, `PYRAMID_TOP_SYMBOLS` and the three highlight
  colours), in `exports`, `publishConfig.exports` and the build's
  files; `tabletSvg.tsx` imports them and `enochian/Tablet` re-exports
  them, the same objects. The package is **0.10.0**, with its Versions
  note and an entry row in its README; publishing stays Gadi's. Its
  README's Provenance must name every entry (a test holds it), so the
  entry joins the tablets' row, whose facts it carries unchanged, with
  a note that its addition awaits Gadi's sign-off and the row's date is
  the earlier one, as the symbols' facing correction did.
  `PyramidKey.tsx`, `PyramidDrawing.tsx`, `model.ts`,
  `pyramidGeometry.ts` and `highlights.ts` (its types still by `import
  type` from `enochian/Tablet`) import the light entry. `tabletQuery`
  stays where it is.

**Tests.** `glide.test.ts` (new): rates after the ease in on every
axis, the ease out within about 0.1 s and stopping, the same way at
1/120, 1/30, 0.1 and 0.2 s frames, combination at one speed and
opposites, a step landed exactly at any frame rate. `orbit.test.ts`
(10 new): a tap moves exactly one step for each key, at once and eased,
over regular, irregular and single long frames and held just under the
delay; the glide's rates for ←, W, + and ↑ and its ease out; W with D,
W with a button, W with S, an arrow while moving; repeats claimed and
stepping nothing, and a key taken up again by its repeat; meaning fixed
across Shift, + let go of as =, a key with no code; letting go by the
document's keyup, the view's blur, the window's, a hidden page, Ctrl,
⌘, Alt and AltGraph, a menu shown, the full window both ways, and
dispose (its listeners removed), but not by a menu kept off, Shift, or
the view's blur for a button; paused during a mouse's press, a grab,
two fingers and Safari's pinch, resuming from rest; the share rules
after a held move, turn and zoom out (a moved point kept through a held
turn; at 2.5 and above 1 the centred framing, as a fresh view from that
side has it); Reset cutting an ease out short; a button's hold.
`viewer.test.ts`: ticks with the frames' times capped at 0.1 s, frames
drawn only when the camera moved, the loop stopped and restarted, a lost
context and dispose. `Tablet3D.test.tsx` (4 new): a button's tap steps,
its hold glides and the click after steps nothing, a screen reader's
click steps; `pointercancel` and `pointerleave` let go and Enter's click
then steps; a touch's menu on the buttons prevented and a mouse's not;
a held key let go on the view's blur, and a release heard on the page.
`tabletStyle.test.ts` (package): the entry's values are the very objects
`enochian/Tablet` exports. `lightImports.test.ts`: `tablets/three/**`
(tests aside), `PyramidKey` and `PyramidsView` import nothing but types
from `enochian/Tablet`.

**Measured** on a production build (`next build --webpack`, the
coordinator's scripts), first-load JS gzipped from each page's script
tags, against plan 104's figures: **this page 319.0 KB** (from 324.1,
**5.1 KB less**, not the review's 9; the flat drawing is no longer in
any of its scripts), the hub 417.1 KB (416.6), the Fire tablet's page
283.2 KB (283.1), `/about` 273.4 KB (unchanged). **The lazy JS is 194.1
KB** gzip (from 192.5, over the plan's aim of about 193 KB by the held
motion's code, under the 200 KB ceiling).

**Size: 2,606 counted lines**, within the ceiling of **2,650** Gadi set
on 30 November 2026 after the first build (2,400 before), from
2,274: `glide.ts` 119 (new), `orbit.ts` 626 to 789, `viewer.ts` 157 to
191, `Tablet3D.tsx` 402 to 416, `highlights.ts` 60 to 62 (2,583 at the
first build; the review's fixes added 23, its suggested simplifications
included). The motion
is kept a readable pure function rather than compressed to fit; Gadi's
call whether to raise the ceiling or trim. The buttons' hold (in
`View3DControls.tsx`) and the light entry (in the package) are outside
the count.

**Checked in Chromium** (headless, SwiftShader, a production build on
127.0.0.1:3490), a new probe (`held.mjs` in the session's scratch
folder), 30 of 30 at 1,440 × 900: a tap of each of W, A, S, D, the four
arrows, + and − moved exactly its step (to 10⁻¹⁵), eased over five or
six frames (49%, 74%, 86%, 93%, 98% of ←'s step), and they undid each
other; W held 1.03 s moved 0.434 of the view's width (the rates give
0.422 for the 1.02 s the page's frames counted), ← held 1.03 s turned
55.1° (54.6°), each with system repeats from 0.5 s; nothing moved and
nothing was drawn after release; Zoom in held by the mouse ×2^0.636
(×2^0.621) and by a touch ×2^0.669 (×2^0.658), with no step from the
click after either, and the touch's long press showed no menu and
selected nothing; ↓ held at the highest tilt ticked 72 times and drew
no frame; W held in the full window, closed by Esc with W never let go
and its repeats still coming, then moved nothing and drew nothing; no
frame drawn in 1.5 s still; under reduced motion a tap landed at once;
no sideways scroll. SwiftShader's frames came 17 to 100 ms apart. The
earlier probes on the same build: plan 105's `zoom-moved` 14 of 14,
plan 103's touch probe at 375 px light 20 of 20, plan 104's page probe
24 of 24; plan 106's pan probe 12 of 15 as written, since it reads the
view 80 ms after each key tap, before an eased step has landed (S and
A undoing W and D, Shift with ↑ as W, and the turn after a move, all
read mid-step), and 15 of 15 with that wait 400 ms (W and D 1.657
squares each, undone to 10⁻¹⁶, the turn leaving the point to 0).

These browser checks are of the first build (`5c4f7c84`). The review's
fixes below are held by tests and not yet checked in a browser: the
build serving Gadi's trial was left alone.

### After the review (30 November 2026)

A fresh review found the glide's maths, the viewer's loop, the share
rules and the light entry sound (the flat drawing's chunk is off the
pyramids page's first load and its lazy chunks), with one high and one
medium bug and some lows; each is fixed or recorded above.

- **H1:** a step button pressed while another had the focus never
  glided (the other's blur, which comes after the press, ended it).
  Each button's blur now lets go only of its own hold. Tested in that
  order; the test fails with the old blur.
- **M1:** the glide began up to a frame early, so a key held a second
  went 1.7397 squares at 1/240 s frames and 1.9381 at 0.1 s. A hold now
  joins the glide where within the frame it reaches the delay, and an
  ease in is no longer rounded to full speed (which made the way depend
  on the frames by about 10⁻⁴ of the view). Tested: W held a second at
  1/240, 1/60, 0.05, 0.1 and 0.125 s frames ends within 10⁻⁶ of a
  square, at the rates' value to 10⁻⁹. The probe's figures above were
  taken before this, with the glide early by up to a frame.
- **L1–L3, L6, L8, L9** as above. **L7:** the static guard walks every
  module the pyramids page reaches from its route, through static and
  dynamic imports (the lazy 3D view's too), types aside, instead of a
  fixed list; with `PyramidKey` set back to `enochian/Tablet` it fails.
- **Simplifications:** `MOTIONS` as an axis and a sign, the viewer
  comparing two kept `Matrix4`s, no `OrbitMotion` alias, and the full
  window stopping the glide itself rather than through a flag of
  `letGo`.
- **Tests added:** the frames test (M1), two quick opposite taps at
  the zoom limit, the tilt limit and the tablet's edge, and two the
  same way adding up (L3), the page's listeners removed once every hold
  is let go and back for a repeat that keeps its meaning (L2), a lost
  pinch end cleared by a press or the last finger up (L8) in
  `orbit.test.ts`; a frame asked for while one is drawn (L6) in
  `viewer.test.ts`; the press on a button while another has the focus
  (H1) and no click swallowed after a hold that left its button (L1)
  in `Tablet3D.test.tsx`; `opposed` in `glide.test.ts`.

**Not checked:** Gadi's feel (the constants are untuned), Safari
(gesture events, a long press's callout), Firefox, Windows (AltGr,
its key repeat), a Mac's keyboard, a real phone, the Hebrew interface
on this page, and a screen reader.

## After landing (30 November 2026)

Gadi, trying it: the left and right arrows turned the tablet the
opposite way to the turn buttons above them, since plan 105's flip put
the anticlockwise button on the left while the arrows kept plan 101's
"as a drag that way" (the left arrow clockwise). The arrows now follow
the buttons: the left arrow turns the tablet anticlockwise seen from
above, the right arrow clockwise. A drag keeps its way (left, the near
edge going left), and Shift with the arrows still moves left and right.

**Superseded by [plan 109](109-tablet-3d-strategy-keys.md)** (30
November 2026): the arrows now move as W, A, S and D do, Q and E turn
(Q the tablet clockwise, as the right-hand button), R and F or Page Up
and Page Down tilt. Where this plan's As built names ← or ↑ and ↓ (the
probe's held turn, its tilt at the limit), plan 109's keys E, R and F
now do the same, through the same holds.
