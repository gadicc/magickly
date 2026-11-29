# Turning the 3D tablet with two fingers — 29 November 2026

Status: **built** on `gate/103-two-finger-touch`, 29 November 2026,
after Gadi's sign-off the same day ("Signed off, build it") following a
fresh review and his choices. Builds on plan 101 (the tablet in 3D) and
plan 102 (its look); changes only how the view is turned and zoomed on a
touch screen and how the plain wheel is answered. Gadi's choices are
recorded near the end, and what was built under "As built". Checked in
Chromium with mobile emulation; not yet on Gadi's phone.

## Why

Gadi, 29 November 2026: phones can turn the tablet only in the full
screen, and "not everyone is going to notice the hint that we need full
screen to rotate". He asked for the Google Maps way: one finger still
scrolls the page, and a tinted cover over the view says to use two
fingers.

Plan 101 left this as a follow-up ("turning inline on a touch screen:
if readers ask for it after the full window ships"; never copied into
`plans/000-current-status.md`) and chose then to leave one finger to the
page inline, for one gesture grammar per place and less Safari risk.
This plan keeps one finger the page's and adds two.

## The pattern

Google Maps' embedded maps call it *cooperative gestures* (Maps
JavaScript API `gestureHandling: "cooperative"`); MapLibre and Mapbox GL
(`cooperativeGestures`) and Leaflet's GestureHandling plugin do the
same. On a touch screen one finger scrolls the page and, over the map,
shows "Use two fingers to move the map"; two fingers pan, and a pinch
zooms. With a mouse the plain wheel scrolls the page and shows "Use
ctrl + scroll to zoom the map" (⌘ on a Mac); "scroll events with a ctrl
key or ⌘ key pressed zoom the map" (Maps' reference, `gestureHandling`).
Readers have met it on every page with an embedded map, which is the
case for it over anything cleverer.

MapLibre's source is the model for the mechanism below: `touch-action`
that leaves panning to the browser on the canvas, and `preventDefault()`
on `touchmove` only while a two-finger gesture runs
(`src/ui/handler/touch_pan.ts`, `cooperative_gestures.ts`).

The other common pattern, a tap that wakes the view so that one finger
then turns it (Sketchfab's embeds work much like that), would take the
tap that chooses a square, and needs a way back out; it is not taken.

## The design

1. **One finger, inline, as now.** It scrolls the page; a tap chooses a
   square. A pen does the same, takes no part in the two-finger
   gesture, and shows no cover.
2. **Two fingers turn and zoom, inline and in the full window.** Their
   midpoint turns the tablet by the mouse's scale (the box's width half
   round, its height a quarter), after a dead zone of about 10 px from
   where the gesture began, so that a pinch's drift does not turn it;
   their spread zooms as the full window's pinch does now. A twist does
   nothing. The midpoint and spread are measured again whenever the
   number of fingers changes (three to two, one to two). Only
   `pointerType === "touch"` counts. Nothing is picked by it. **In the
   full window one finger still turns**; two fingers there now turn as
   well as zoom, so the gesture means the same in both places (the
   review's choice, which changes plan 101's full window: see
   Invariants).
3. **How the page lets go of two fingers.**
   - The box keeps `touch-action: pan-y`, dropping `pinch-zoom`, so the
     browser does not zoom the page from a pinch that starts on the
     view (both engines honour this for a pinch; Chrome also refuses a
     two-finger pan under `pan-y`, WebKit does not, WebKit bug 238543).
   - A non-passive `touchmove` listener on the box calls
     `preventDefault()` once two touches that started on the view are
     down (`targetTouches.length >= 2`), and **keeps cancelling for
     the rest of that touch sequence, until no touch is left**, so the
     finger left when one lifts does not start a scroll mid-gesture.
     That leftover finger neither turns, nor taps, nor shows the cover.
     The browser fires `pointercancel` only when it starts panning, so
     a cancelled `touchmove` keeps the pointer events coming.
   - On WebKit this cancel is the only guard against the page panning,
     and it works on an element's own non-passive listener (Chrome's
     passive default covers only `window`, `document` and `body`).
   - Safari's `gesturestart` and `gesturechange`: **while any touch is
     down on the view** (known from the first `touchstart`, which comes
     before them), they are cancelled and never zoom; the trackpad's
     pinch (`pointer: fine`, no touch down) zooms as now. This does not
     depend on whether `gesturestart` comes before or after the second
     finger's `pointerdown`, which Apple does not document, and stops
     an iPad with a trackpad zooming twice from one pinch.
   - The `fingers` map is cleared when a `touchend` leaves no touch on
     the view, so a lost `pointerup` cannot leave one finger turning.
   - **The limit, as in Maps:** a browser that has already started
     scrolling for the first finger sends no cancelable `touchmove`
     afterwards, so a second finger put down mid-scroll does nothing
     until both lift. Two fingers put down together, as a reader means
     to, are ours.
   - The non-passive listener makes the start of each one-finger scroll
     over the view wait for the main thread, which is idle there.
4. **A page the reader has zoomed.** While `visualViewport.scale > 1`
   (watched by its `resize` event), the box takes `touch-action: pan-x
   pan-y pinch-zoom` and leaves two fingers to the browser: no cancel,
   no turn, no cover. Otherwise a reader who zoomed in, on a view that
   then fills the screen, could not pinch back out over it (plan 101,
   invariant 4: never a trap). At scale 1 it is `pan-y` again; a
   `touch-action` change applies from the next gesture, which is when
   it matters.
5. **The cover.** A tint over the view's box with one line in the
   middle, *aria-hidden* and taking no pointer events, so the scroll
   and the tap carry on under it. Its look is option C of the
   mock-ups, Gadi's choice: a light tint (black at 18%) and the line in
   a dark chip (near-black at 92%, white text, rounded), in both
   schemes, readable over any part of the tablet and hiding least.
   - **Touch:** "Use two fingers to turn the tablet." Shown from the
     new `touchmove` listener when one touch is on the view and it has
     moved more than a touch's slop (about 16 px, Chromium's 15) from
     its `touchstart`, and on a `pointercancel` of a one-finger press
     inline (the browser took it for a scroll). Kept up by later
     `touchmove`s, which Chromium goes on sending while it scrolls,
     uncancelable. A tap, which may move up to the slop, never shows
     it.
   - **Wheel:** "Use Ctrl and the wheel to zoom." (on a Mac, "Use ⌘
     and the wheel to zoom."), for the plain wheel over the view, which
     scrolls the page past it, as Maps does.
   - It goes about 1.5 s after the last event, without a fade under
     `prefers-reduced-motion`, and **at once** when a two-finger gesture
     or a Ctrl or ⌘ zoom starts. Never in the full window.
   - Not announced: it repeats the hint under the view, and with
     VoiceOver or TalkBack on, the screen reader takes the gestures
     anyway.
   - Its state lives in a small child of the view, set only when it
     goes from hidden to shown; later events only restart its timer,
     so the wheel's stream of events does not re-render the view.
6. **The wheel.** Ctrl **or ⌘** with the wheel zooms, on every
   platform, as Maps' reference has it (and so `orbit.ts` needs no
   platform check); only the view's words name ⌘ on a Mac.
7. **The hints under the view.** Touch, inline: "Turn the tablet with
   two fingers, pinch to zoom, and tap a square to choose it." Touch,
   full window: "One finger or two turn the tablet, and a pinch
   zooms." The mouse, inline: unchanged, with a Mac form naming ⌘. The
   full screen button stays, for a bigger view.

### What changes where

- `src/three/orbit.ts`: the two-finger gesture in both places, the
  `touchstart`, `touchmove` and `touchend` listeners and the gesture
  cancelling, `touch-action` by `visualViewport.scale`, Ctrl or ⌘ with
  the wheel, and a `nudged(kind)` callback, `"touch"` or `"wheel"`, and
  `settled()` for a gesture that should hide the cover. It still knows
  the page only through its element and `window`'s viewport.
- `src/app/enochian/tablets/three/Tablet3D.tsx` and
  `tablets.module.css`: the cover, in its own small component, and the
  hints.
- Messages: five new or changed (the touch cover, the wheel cover with
  Ctrl and with ⌘, the touch hints, the mouse hint's Mac form), whole
  sentences each, with Hebrew.

## Invariants

1. One finger on the inline view never turns it, and the page scrolls
   as it does today.
2. A tap still chooses a square; a two-finger gesture, or the finger
   left after one, never does.
3. The full window behaves as now **except that two fingers turn as
   well as zoom** there (design 2).
4. The mouse and keys behave as now, besides ⌘ with the wheel and the
   wheel's cover.
5. A reader who has zoomed the page can always pinch it back out over
   the view.

## Size ceiling

Plan 102 set the ceiling at 1,750 counted lines (counted as in 101:
non-blank, non-comment lines of `src/three`, the tablet's `three/` and
`scripts/tablet3d`, tests and generated files left out), "not for a
further feature". It is **already crossed: 1,810 lines** on 29
November 2026, from 1,704 as plan 102 landed. The script switch of 28
November (the Enochian layer and the textures a script) added about
106 lines, most of them in `scripts/tablet3d/sheet.mts` (250), and was
landed without being measured against it. This plan adds about 100
more now that the review's points are in.

The ceiling was set at **1,950** (Gadi, 29 November 2026), recording
both changes, and raised to **2,000** the same day once the review's
fixes came to 1,982 (As built). The lazy JS stays under its 200 KB gzip
(187.7 KB as built, from 186.7).

## Tests

jsdom has `TouchEvent` but no `Touch`: the tests give `touches` and
`targetTouches` by `Object.defineProperty`.

- `orbit.test.ts`:
  - two touches, inline and in the full window, turn by the midpoint
    past the dead zone and zoom by the spread; a symmetric pinch and a
    5 px drift do not turn; the baselines are taken again when the
    number of fingers changes;
  - one touch inline does not turn and is still the page's; a pen with
    a finger is not a two-finger gesture;
  - `touchmove` is cancelled with two target touches, and **after one
    of the two lifts, for the rest of the sequence** (no turn, no tap,
    no nudge); with one touch from the start, it is not;
  - `gesturestart` and `gesturechange` are cancelled while any touch is
    down and never zoom then; with no touch, the trackpad's pinch zooms;
  - `nudged("touch")` fires past 16 px of one touch, and on a
    `pointercancel` of a one-finger inline press, and keeps firing for
    uncancelable `touchmove`s; an 8 px tap does not fire it;
    `nudged("wheel")` fires for the plain wheel inline; neither fires in
    the full window or for Ctrl or ⌘ with the wheel; `settled` fires
    when a two-finger gesture or a wheel zoom starts;
  - Ctrl and ⌘ with the wheel both zoom;
  - at `visualViewport.scale > 1`, `touch-action` includes
    `pinch-zoom` and two touches are left alone; at 1, `pan-y`;
  - a stale finger cleared by a `touchend` with no touches left.
- `Tablet3D.test.tsx`: the cover shows on `nudged` with the line for
  the kind (⌘ on a Mac), restarts its timer on more, goes after its
  time and at once on `settled`, never in the full window, and is
  aria-hidden; the hints per pointer and place.
- **In the browser:** a production build under `.env.ci`'s placeholders
  in Chromium with **mobile emulation**
  (`Emulation.setDeviceMetricsOverride` with `mobile: true`) and touch
  events (CDP `Input.dispatchTouchEvent`), at 320, 375 and 768 px,
  light and dark, and right to left:
  - one finger on the view scrolls the page and shows the cover; a tap
    chooses a square and shows none;
  - a two-finger pinch and a two-finger vertical drag on the view turn
    and zoom the tablet, with `visualViewport.scale` still 1, `scrollY`
    unchanged, no `pointercancel`, and their `touchmove`s cancelable;
  - the same pinch off the view zooms the page, and then over the view
    too (design 4);
  - mouse at 1,440 px: the plain wheel scrolls and shows its cover;
    Ctrl and the wheel zoom.

## Landing condition

**Safari on an iPhone cannot be checked here** (no device), and it is
where the `touchmove` cancel is the only guard. Gadi accepted the gap
(29 November 2026): the plan lands on Chromium's checks. If it fails
there, the full screen, which works today, remains the way to turn, and
a report from an iPhone reopens it.

## Risks

- **A two-finger scroll habit.** Some readers scroll with two fingers;
  over the view that now turns the tablet. Maps has the same trade.
- **The wheel's cover on desktop** may annoy readers scrolling past;
  if so it can go, leaving the touch cover alone.
- **WCAG 2.5.1 (pointer gestures).** Turning has no single-pointer
  alternative without a path (keys do not count for 2.5.1). This
  predates the plan; two fingers add a second path-based gesture. A
  follow-up could add turn and zoom buttons.

## What Gadi chose (29 November 2026)

1. **The cover's look: C**, a light tint and the line in a dark chip,
   from the mock-ups at 375 px.
2. **Two fingers turn in the full window too**, as well as zoom; one
   finger still turns there.
3. **The wheel's cover is kept**, as Maps has it.
4. **The ceiling is 1,950 counted lines**, then **2,000** once the
   review's fixes were in (his choice the same day), recording the script
   switch's overrun and this plan.
5. **The iPhone gap is accepted:** the plan lands on Chromium's checks
   (landing condition above), the full screen remaining the way to turn
   if iOS misbehaves.

## As built (29 November 2026)

As designed, with these details the design left open or that the code
showed:

- **The zoomed page and Safari's gesture events.** Design 3 cancels
  `gesturestart` and `gesturechange` while a touch is down; design 4
  leaves two fingers to the browser on a zoomed page. On iOS, cancelling
  those events is what stops Safari zooming the page, so on a zoomed
  page (inline, `visualViewport.scale > 1.01`) they are left alone too, or
  invariant 5 would fail there. They still never zoom the view while a
  touch is down. The full window keeps two fingers whatever the page's
  zoom, as before (`touch-action: none`).
- **A zoomed page is one over 1.01**, not over 1, so that a browser's
  rounding of the scale is not taken for a zoom.
- **No cover on a zoomed page.** There neither one finger's scroll nor a
  `pointercancel` shows the cover: it would tell the reader to use two
  fingers, which there zoom the page.
- **Two fingers turn by the motion they share** (a refinement of design
  2, with its intent: a pinch's drift never turns). The midpoint alone
  would turn a one-sided pinch, one finger still and the other moving
  40 px moving it 20 px, past the dead zone. Instead each finger's start
  is kept and, along each axis, the shared motion is the lesser of the
  two moves when they go the same way, else nothing. The dead zone
  applies to that, and the turn follows it: a drag of both turns fully,
  a pinch, even or one-sided, never turns, and a drag while pinching
  turns by the part both fingers share. The zoom still follows the
  spread.
- **No jump at the dead zone.** When the turn first starts, the fingers'
  starts and the view are taken again there (the zoom's spread and zoom
  are kept), so the turn starts from nothing rather than by the zone's
  width. Once turning, a turn goes on without a new dead zone when a
  third finger comes and goes; with three down nothing moves until one
  lifts.
- **A pen's touch events.** Chromium and Safari send touch events for a
  pen too; touches whose `touchType` is `"stylus"` are not counted, so a
  pen with a finger is not two (the finger's scroll is not cancelled),
  and a pen alone shows no cover.
- **Fewer nudges.** No touch nudge while another finger is down off the
  view (`touches` above one, as in a pinch of the page), and no wheel
  nudge for a wheel with no vertical scroll (Shift with the wheel, a
  sideways swipe).
- **The cover's look** is the mock-up's C: the tint `rgb(0 0 0 / 18%)`,
  the chip `rgb(33 33 33 / 92%)` with white 15 px medium text, 20 px
  rounding and a soft shadow. It fades over 0.3 s from 1.5 s after the
  last nudge (no fade under `prefers-reduced-motion`), and goes at once
  on `settled` or when the full window opens. Its state is two small
  values in its own component, reached through a ref, so a nudge never
  draws the view again and a repeated nudge sets the same values, which
  React skips.
- **Mac detection** is `navigator.userAgentData?.platform`, else
  `navigator.platform`, matched against "mac", read once in the view.
  An iPad reports "MacIntel"; with a mouse there, ⌘ is right too.
- **Messages:** six whole sentences, with Hebrew: the touch cover, the
  wheel cover with Ctrl and with ⌘, the touch hints inline and in the
  full window, and the mouse hint's Mac form. The two old touch hints
  went.
- **Size: 1,982 counted lines** (ceiling 2,000), from 1,810:
  `orbit.ts` 258 to 365, `Tablet3D.tsx` 332 to 397. The first build was
  1,947 (`orbit.ts` 330); the review's fixes (the shared motion, the
  re-measuring at the dead zone, the pen, the zoom tolerance, the fewer
  nudges) and writing the gesture code out plainly rather than
  compressed added 35. Not squeezed to fit: Gadi raised the ceiling to
  2,000 (29 November 2026). The lazy JS is 187.7 KB gzip, from 186.7
  (`checkThreeBuild.mts`).
- **In the browser:** a production build in Chromium with mobile
  emulation, by `touch.mjs` over CDP (`Input.dispatchTouchEvent`), 19
  checks at each of 320, 375 and 768 px, light and dark, and right to
  left, all pass; at 1,440 px with a mouse, ⌘ and Ctrl with the wheel
  zoom, and the plain wheel scrolls the page with its cover.

Not done: Gadi's phone. The iPhone gap stands as accepted (landing
condition).

## Not in this plan

Pan, zoom toward the pointer, gliding to a square, the camera path and
video, the 3D page for search, WebXR: each its own plan, as discussed
29 November 2026.
