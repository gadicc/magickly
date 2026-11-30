# Held keys and a lighter first load — 30 November 2026

Status: **signed off** by Gadi, 30 November 2026 ("Signed off, build
it"), revised after a fresh review and his choices the same day; building
on `gate/107-held-keys`. Builds on plans 101–106: the keys and
buttons of plans 101, 105 and 106 (each press one fixed step), the
pyramids page of plan 104 and its first load. Nothing is built yet.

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
5. **A ceiling of 2,400** counted lines.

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
before landing.

## Not in this plan

Mouse-look or a first-person mode, gamepads, gliding to a square, the
pyramids' sides built on the server (item 12).
